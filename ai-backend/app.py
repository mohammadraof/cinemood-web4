from flask import Flask, request, jsonify, send_from_directory
from flask_cors import CORS
from tensorflow.keras.models import load_model
from werkzeug.exceptions import RequestEntityTooLarge
from io import BytesIO
import numpy as np
import cv2
import os
import json

import matplotlib

matplotlib.use("Agg")  # بدون پنجره‌ی گرافیکی (مناسب سرور)
from matplotlib.figure import Figure
import librosa
import librosa.display
from PIL import Image

BASE_DIR = os.path.dirname(os.path.abspath(__file__))

# ---------- مدل چهره ----------
MODEL_PATH = os.path.join(BASE_DIR, "mood_model.keras")
CLASSES = ["angry", "happy", "neutral", "sad", "surprise"]

# ---------- مدل صدا (CNN روی اسپکتروگرام) ----------
VOICE_MODEL_PATH = os.path.join(BASE_DIR, "voice_model.keras")
# در نوت‌بوک صدا کلاس fear حذف شده (نمونه‌ی کم). خروجی encoder.classes_ :
# angry, happy, neutral, sad, surprise  (ترتیب الفبایی LabelEncoder)
VOICE_CLASSES = ["angry", "happy", "neutral", "sad", "surprise"]
IMG_SIZE = 128

# ---------- دیتاست فیلم‌ها (برای پیشنهاد فیلم) ----------
MOVIES_PATH = os.path.join(BASE_DIR, "movies_sample.json")

LABELS_FA = {
    "angry": "عصبانی",
    "happy": "خوشحال",
    "neutral": "خنثی",
    "sad": "غمگین",
    "surprise": "متعجب",
    "fear": "ترسیده",
}

app = Flask(__name__, static_folder="static", static_url_path="/static")

IS_PRODUCTION = os.getenv("CINEMOOD_ENV", "development").lower() == "production"

app.config["DEBUG"] = not IS_PRODUCTION
app.config["MAX_CONTENT_LENGTH"] = 10 * 1024 * 1024

if IS_PRODUCTION:
    production_origin = os.getenv("CINEMOOD_FRONTEND_ORIGIN")

    if not production_origin:
        raise RuntimeError("CINEMOOD_FRONTEND_ORIGIN must be set in production.")

    allowed_origins = [production_origin.rstrip("/")]
else:
    allowed_origins = [
        "http://localhost:5173",
        "http://127.0.0.1:5173",
    ]

CORS(app, resources={r"/api/*": {"origins": allowed_origins}})

model = None
voice_model = None
movies = None
face_detector = cv2.CascadeClassifier(
    cv2.data.haarcascades + "haarcascade_frontalface_default.xml"
)


class ModelConfigError(Exception):
    """وقتی فایل مدل با تنظیمات app.py هماهنگ نیست."""


def get_model():
    global model

    if model is None:
        if not os.path.exists(MODEL_PATH):
            raise FileNotFoundError("فایل mood_model.keras پیدا نشد.")

        loaded_model = load_model(MODEL_PATH)

        n_out = int(loaded_model.output_shape[-1])

        if n_out != len(CLASSES):
            raise ModelConfigError(
                f"مدل چهره {n_out} خروجی دارد، "
                f"اما CLASSES شامل {len(CLASSES)} کلاس است."
            )

        model = loaded_model

    return model


def get_voice_model():
    global voice_model
    if voice_model is None:
        if not os.path.exists(VOICE_MODEL_PATH):
            raise FileNotFoundError(
                "فایل voice_model.keras پیدا نشد. در نوت‌بوک صدا دستور model_cnn.save('voice_model.keras') را اجرا کنید و فایل را کنار app.py قرار دهید."
            )
        m = load_model(VOICE_MODEL_PATH)
        n_out = int(m.output_shape[-1])
        if n_out != len(VOICE_CLASSES):
            raise ModelConfigError(
                f"مدل صدا {n_out} خروجی دارد ولی VOICE_CLASSES در app.py شامل {len(VOICE_CLASSES)} کلاس است. "
                "ترتیب و تعداد کلاس‌ها را مطابق encoder.classes_ در نوت‌بوک اصلاح کنید."
            )
        if tuple(m.input_shape[1:]) != (IMG_SIZE, IMG_SIZE, 3):
            raise ModelConfigError(
                f"ورودی مدل صدا {m.input_shape[1:]} است ولی سرور تصویر {IMG_SIZE}x{IMG_SIZE}x3 می‌فرستد."
            )
        voice_model = m
    return voice_model


def get_movies():
    """فایل فیلم‌ها فقط یک بار خوانده می‌شود."""
    global movies
    if movies is None:
        if not os.path.exists(MOVIES_PATH):
            raise FileNotFoundError(
                "فایل movies_sample.json پیدا نشد. آن را کنار app.py قرار دهید."
            )
        with open(MOVIES_PATH, "r", encoding="utf-8") as f:
            movies = json.load(f)
    return movies


def recommend_by_mood(mood, n=5):
    """همان منطق نوت‌بوک CineMood: فیلم‌های هم‌حال، مرتب بر اساس امتیاز.
    اگر تعداد کم بود، با بهترین فیلم‌های دیگر کامل می‌شود."""
    all_movies = get_movies()

    # فیلم‌هایی که حالشان با حال کاربر یکی است
    matching = [m for m in all_movies if mood in m["moods"]]
    matching.sort(key=lambda m: m["rating"], reverse=True)
    chosen = matching[:n]

    # اگر کمتر از n فیلم پیدا شد، از بقیه‌ی فیلم‌ها (به ترتیب امتیاز) کم‌بود را پر می‌کنیم
    if len(chosen) < n:
        others = [m for m in all_movies if m not in chosen]
        others.sort(key=lambda m: m["rating"], reverse=True)
        chosen = chosen + others[: n - len(chosen)]
    return chosen


def make_results(probabilities, classes):
    results = [
        {
            "label": name,
            "label_fa": LABELS_FA[name],
            "probability": round(float(probabilities[i]) * 100, 2),
        }
        for i, name in enumerate(classes)
    ]
    results.sort(key=lambda item: item["probability"], reverse=True)
    return results


def voice_to_input(raw_bytes):
    """تبدیل فایل صوتی به تصویر اسپکتروگرام برای مدل CNN."""

    if not raw_bytes:
        raise ValueError("فایل صوتی خالی است.")

    try:
        signal, sr = librosa.load(BytesIO(raw_bytes), sr=None, mono=True)
    except Exception as e:
        raise ValueError("فایل صوتی معتبر یا قابل خواندن نیست.") from e

    if signal.size < 2048:
        raise ValueError("فایل صوتی خیلی کوتاه است.")

    if not np.all(np.isfinite(signal)):
        raise ValueError("محتوای فایل صوتی معتبر نیست.")

    S = librosa.feature.melspectrogram(y=signal, sr=sr)
    S_db = librosa.power_to_db(S, ref=np.max)

    fig = Figure(figsize=(3, 3))

    buf = BytesIO()

    try:
        ax = fig.subplots()
        librosa.display.specshow(S_db, sr=sr, ax=ax)
        ax.axis("off")

        fig.savefig(buf, format="png", bbox_inches="tight", pad_inches=0)
        buf.seek(0)

        with Image.open(buf) as source:
            img = source.convert("RGB").resize((IMG_SIZE, IMG_SIZE))

    finally:
        fig.clear()
        buf.close()

    arr = np.asarray(img, dtype=np.float32) / 255.0

    return np.expand_dims(arr, axis=0)


@app.get("/")
def home():
    return send_from_directory(os.path.join(BASE_DIR, "static"), "index.html")


@app.get("/api/health")
def health():
    return jsonify(
        {
            "ok": True,
            "model_exists": os.path.exists(MODEL_PATH),
            "voice_model_exists": os.path.exists(VOICE_MODEL_PATH),
            "movies_exist": os.path.exists(MOVIES_PATH),
        }
    )


@app.get("/api/recommend")
def recommend():
    """پیشنهاد فیلم بر اساس یک حال، مثلاً /api/recommend?mood=happy"""
    mood = request.args.get("mood", "")
    if mood not in LABELS_FA:
        return jsonify({"error": "حال نامعتبر است."}), 400
    return jsonify({"mood": mood, "movies": recommend_by_mood(mood)})


@app.post("/api/predict")
def predict():
    if "image" not in request.files:
        return jsonify({"error": "لطفاً یک تصویر انتخاب کنید."}), 400
    uploaded = request.files["image"]
    raw = uploaded.read()
    if not raw:
        return jsonify({"error": "فایل تصویر خالی است."}), 400
    arr = np.frombuffer(raw, np.uint8)
    image = cv2.imdecode(arr, cv2.IMREAD_COLOR)
    if image is None:
        return jsonify({"error": "فایل ارسالی تصویر معتبر نیست."}), 400

    height, width = image.shape[:2]

    if width > 6000 or height > 6000:
        return jsonify({"error": "ابعاد تصویر بیش از حد مجاز است."}), 400

    gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
    faces = face_detector.detectMultiScale(gray, 1.1, 5, minSize=(50, 50))
    if len(faces) == 0:
        faces = face_detector.detectMultiScale(gray, 1.05, 3, minSize=(35, 35))

    # اگر چهره پیدا نشد، همین‌جا خطا برمی‌گردد و مدل اجرا نمی‌شود
    if len(faces) == 0:
        return jsonify({"error": "لطفا عکس از چهره خود آپلود کنید"}), 400

    # از اینجا به بعد یعنی چهره پیدا شده
    areas = [w * h for (x, y, w, h) in faces]
    x, y, w, h = faces[int(np.argmax(areas))]
    mx, mb = int(w * 0.1), int(h * 0.15)
    x1, x2 = max(x - mx, 0), min(x + w + mx, gray.shape[1])
    y1, y2 = max(y, 0), min(y + h + mb, gray.shape[0])
    face = gray[y1:y2, x1:x2]

    face = cv2.resize(face, (48, 48), interpolation=cv2.INTER_AREA)
    face = (face.astype("float32") / 255.0).reshape(1, 48, 48, 1)
    probabilities = get_model().predict(face, verbose=0)[0]
    emotions = make_results(probabilities, CLASSES)
    # احساس غالب (اولین مورد لیست مرتب‌شده) وارد برنامه‌ی پیشنهاد فیلم می‌شود
    top_mood = emotions[0]["label"]
    return jsonify(
        {
            "emotions": emotions,
            "movies": recommend_by_mood(top_mood),
            "face_found": True,
            "message": None,
        }
    )


@app.post("/api/predict-voice")
def predict_voice():
    if "audio" not in request.files:
        return jsonify({"error": "لطفاً یک فایل صوتی انتخاب کنید."}), 400
    uploaded = request.files["audio"]
    if not (uploaded.filename or "").lower().endswith(".wav"):
        return jsonify({"error": "فقط فایل صوتی با فرمت wav پذیرفته می‌شود."}), 400
    raw = uploaded.read()
    if not raw:
        return jsonify({"error": "فایل صوتی خالی است."}), 400

    try:
        x = voice_to_input(raw)
    except ValueError as e:
        return jsonify({"error": str(e)}), 400
    except Exception:
        return jsonify(
            {"error": "فایل صوتی قابل خواندن نیست. مطمئن شوید یک فایل wav معتبر است."}
        ), 400

    probabilities = get_voice_model().predict(x, verbose=0)[0]
    emotions = make_results(probabilities, VOICE_CLASSES)
    # احساس غالب صدا وارد برنامه‌ی پیشنهاد فیلم می‌شود
    top_mood = emotions[0]["label"]
    return jsonify({"emotions": emotions, "movies": recommend_by_mood(top_mood)})


@app.errorhandler(RequestEntityTooLarge)
def handle_file_too_large(e):
    return jsonify(
        {"error": "حجم فایل بیش از حد مجاز است. حداکثر حجم مجاز ۱۰ مگابایت است."}
    ), 413


@app.errorhandler(FileNotFoundError)
def missing_model(e):
    app.logger.exception("Required model file was not found.")
    return jsonify(
        {
            "error": "فایل‌های موردنیاز هوش مصنوعی پیدا نشدند. لطفاً با پشتیبانی تماس بگیرید."
        }
    ), 500


@app.errorhandler(ModelConfigError)
def bad_model_config(e):
    app.logger.exception("Model configuration error.")
    return jsonify(
        {"error": "تنظیمات مدل هوش مصنوعی معتبر نیست. لطفاً با پشتیبانی تماس بگیرید."}
    ), 500


@app.errorhandler(500)
def handle_internal_error(e):
    app.logger.error("Internal server error: %s", e, exc_info=True)

    return jsonify({"error": "خطای داخلی سرور رخ داد. لطفاً دوباره تلاش کنید."}), 500


if __name__ == "__main__":
    app.run(host="127.0.0.1", port=5000, debug=not IS_PRODUCTION)
