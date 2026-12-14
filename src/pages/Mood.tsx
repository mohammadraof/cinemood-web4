
import { useMemo, useState, useEffect, useRef } from "react";
import { Sparkles, RotateCcw, Upload, Image as ImageIcon, X, Camera, Mic, Square } from "lucide-react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import MoodPicker from "../components/MoodPicker";
import MovieCard from "../components/MovieCard";
import { MOODS, type Mood as MoodType, type Movie } from "../types";

type MoodPageProps = {
  movies: Movie[];
  favorites: number[];
  onFavorite: (id: number) => void;
  lastMood: MoodType | null;
  onSaveMood: (m: MoodType | null) => void;
};

export default function MoodPage({
  movies,
  favorites,
  onFavorite,
  lastMood,
  onSaveMood,
}: MoodPageProps) {
  const { t } = useTranslation();

  const [selected, setSelected] = useState<MoodType | null>(lastMood);
  const [show, setShow] = useState(false);
  const [revealCount, setRevealCount] = useState(0);
  const [photo, setPhoto] = useState<File | null>(null);
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [cameraOn, setCameraOn] = useState(false);
  const [cameraError, setCameraError] = useState("");
  const videoRef = useRef<HTMLVideoElement>(null);
  const cameraStream = useRef<MediaStream | null>(null);
  const [audioFile, setAudioFile] = useState<File | null>(null);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const micStreamRef = useRef<MediaStream | null>(null);
  const [analysisState, setAnalysisState] = useState<"idle" | "analyzing" | "result">("idle");
  const [analysisSource, setAnalysisSource] = useState<"face" | "voice" | null>(null);
  const [detectedMood, setDetectedMood] = useState<MoodType | null>(null);
  const [analysisError, setAnalysisError] = useState("");
  const [confirmedMood, setConfirmedMood] = useState<MoodType | null>(null);

  useEffect(() => {
    if (!photo) {
      setPhotoUrl(null);
      return;
    }
    const url = URL.createObjectURL(photo);
    setPhotoUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [photo]);

  useEffect(() => {
    if (cameraOn && videoRef.current && cameraStream.current) videoRef.current.srcObject = cameraStream.current;
  }, [cameraOn]);

  useEffect(() => {
    if (!audioFile) { setAudioUrl(null); return; }
    const url = URL.createObjectURL(audioFile); setAudioUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [audioFile]);

  useEffect(() => () => {
    cameraStream.current?.getTracks().forEach((track) => track.stop());
    micStreamRef.current?.getTracks().forEach((track) => track.stop());
  }, []);

  async function toggleCamera() {
    setCameraError("");
    if (cameraOn) {
      cameraStream.current?.getTracks().forEach((track) => track.stop());
      cameraStream.current = null; setCameraOn(false); return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      cameraStream.current = stream; setCameraOn(true);
      if (videoRef.current) videoRef.current.srcObject = stream;
    } catch { setCameraError(t("moodPage.cameraDenied")); }
  }

  function capturePhoto() {
    const video = videoRef.current;
    if (!video || !video.videoWidth) return;
    const canvas = document.createElement("canvas"); canvas.width = video.videoWidth; canvas.height = video.videoHeight;
    canvas.getContext("2d")?.drawImage(video, 0, 0);
    canvas.toBlob((blob) => { if (blob) setPhoto(new File([blob], `cinemood-${Date.now()}.jpg`, { type: "image/jpeg" })); }, "image/jpeg", 0.92);
  }

  async function startRecording() {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      micStreamRef.current = stream; chunksRef.current = [];
      const recorder = new MediaRecorder(stream); recorderRef.current = recorder;
      recorder.ondataavailable = (event) => { if (event.data.size) chunksRef.current.push(event.data); };
      recorder.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || "audio/webm" });
        setAudioFile(new File([blob], "cinemood-voice.webm", { type: blob.type }));
        stream.getTracks().forEach((track) => track.stop()); micStreamRef.current = null;
      };
      recorder.start(); setRecording(true);
    } catch { setCameraError(t("moodPage.micDenied")); }
  }
  function stopRecording() { recorderRef.current?.stop(); setRecording(false); }

  function runAnalysis(source: "face" | "voice") {
    const hasInput = source === "face" ? Boolean(photo || cameraOn) : Boolean(audioFile || recording);
    if (!hasInput) { setAnalysisError(t("moodPage.analysisNoInput")); return; }
    if (recording) stopRecording();
    setAnalysisError(""); setAnalysisSource(source); setAnalysisState("analyzing"); setDetectedMood(null); setConfirmedMood(null);
    // UI integration point: replace this preview result with the backend/model response.
    window.setTimeout(() => {
      const previewMood = selected ?? MOODS[0]?.key ?? null;
      if (!previewMood) { setAnalysisError(t("moodPage.analysisFailed")); setAnalysisState("idle"); return; }
      setDetectedMood(previewMood); setAnalysisState("result");
    }, 900);
  }

  function acceptDetectedMood() {
    if (!detectedMood) return;
    setSelected(detectedMood); setConfirmedMood(detectedMood); onSaveMood(detectedMood); setShow(false);
  }

  const recommendations = useMemo(
    () =>
      selected
        ? movies
            .filter((m) => m.moods.includes(selected))
            .sort((a, b) => b.rating - a.rating)
        : [],
    [selected, movies],
  );

  const mood = MOODS.find((m) => m.key === selected);

  const moodLabel = mood
    ? t(`moods.${mood.key}`, { defaultValue: mood.label })
    : "";

  function reveal() {
    if (!selected) return;

    onSaveMood(selected);
    setShow(true);
    setRevealCount((c) => c + 1);
  }

  useEffect(() => {
    if (revealCount === 0) return;

    const reduce = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;

    document.getElementById("recommendations")?.scrollIntoView({
      behavior: reduce ? "auto" : "smooth",
      block: "start",
    });
  }, [revealCount]);

  return (
    <main className="page-shell container">
      <div className="breadcrumb">
        <Link to="/">{t("nav.home")}</Link>
        <span>/</span>
        <b>{t("nav.mood")}</b>
      </div>

      <section className="mood-intro">
        <span className="mood-sun" aria-hidden="true">
          <Sparkles size={24} />
        </span>

        <div className="eyebrow">{t("moodPage.eyebrow")}</div>

        <h1>
          {t("moodPage.titleStart")}{" "}
          <span className="gradient-text">
            {t("moodPage.titleHighlight")}
          </span>{" "}
          {t("moodPage.titleEnd")}
        </h1>

        <p>{t("moodPage.description")}</p>
      </section>

      <section className="mood-selector">
        <MoodPicker
          value={selected}
          onChange={(m) => {
            setSelected(m);
            setShow(false);
            onSaveMood(m);
          }}
        />

        <div className="mood-media-tools">
          <section className="mood-camera-panel" aria-labelledby="mood-camera-title">
            <div className="mood-media-heading">
              <div><Camera size={20}/><h3 id="mood-camera-title">{t("moodPage.faceMoodTitle")}</h3></div>
              <p>{t("moodPage.faceMoodDescription")}</p>
            </div>
            <div className={`mood-camera-stage${cameraOn ? " is-live" : ""}`}>
              {cameraOn ? <div className="mood-camera-live"><video ref={videoRef} autoPlay playsInline muted aria-label={t("moodPage.cameraPreview")}/><button type="button" className="btn btn-primary" onClick={capturePhoto}><Camera size={16}/>{t("moodPage.takePhoto")}</button></div> : <div className="mood-camera-placeholder"><span><Camera size={28}/></span><strong>{t("moodPage.cameraStageTitle")}</strong><p>{t("moodPage.cameraStageDescription")}</p></div>}
            </div>
            <div className="mood-camera-actions">
              <label className="btn btn-ghost mood-media-action" htmlFor="mood-photo-input"><Upload size={17}/>{t("moodPage.choosePhoto")}</label>
              <>{cameraOn && <button type="button" className="btn btn-primary mood-media-action" onClick={capturePhoto}><Camera size={17}/>{t("moodPage.takePhoto")}</button>}<button type="button" className={`btn ${cameraOn ? "btn-ghost" : "btn-primary"} mood-media-action`} onClick={toggleCamera}><Camera size={17}/>{cameraOn ? t("moodPage.closeCamera") : t("moodPage.openCamera")}</button></>
            </div>
            <div className={`mood-photo-upload${photo ? " has-photo" : ""}`}>
              <input id="mood-photo-input" className="mood-photo-input" type="file" accept="image/*" aria-label={t("moodPage.uploadPhoto")} onChange={(event)=>{const file=event.currentTarget.files?.[0];if(file&&file.type.startsWith("image/")){if(file.size>15*1024*1024)setCameraError(t("moodPage.imageTooLarge"));else{setPhoto(file);setCameraError("");}}else if(file)setCameraError(t("moodPage.invalidImage"));event.currentTarget.value="";}} />
              {photo && photoUrl && <div className="mood-photo-preview"><img src={photoUrl} alt={t("moodPage.photoPreview")}/><div className="mood-photo-details"><ImageIcon size={18}/><span title={photo.name}>{photo.name}</span><small>{t("moodPage.photoSelected")}</small></div><button type="button" className="mood-photo-remove" aria-label={t("moodPage.removePhoto")} onClick={()=>setPhoto(null)}><X size={17}/></button><label className="btn btn-ghost mood-photo-change" htmlFor="mood-photo-input"><Upload size={15}/>{t("moodPage.changePhoto")}</label></div>}
            </div>
          </section>
          <section className="mood-audio-panel" aria-labelledby="mood-audio-title">
            <div className="mood-media-heading mood-audio-title"><div><Mic size={20}/><h3 id="mood-audio-title">{t("moodPage.voiceInput")}</h3></div><p>{t("moodPage.voiceDescription")}</p></div>
            <div className={`mood-audio-stage${recording ? " is-recording" : audioUrl ? " has-audio" : ""}`} aria-live="polite">
              <div className="mood-audio-orb"><Mic size={30}/></div>
              <strong>{recording ? t("moodPage.recordingNow") : audioUrl ? t("moodPage.audioReady") : t("moodPage.audioStageTitle")}</strong>
              <p>{recording ? t("moodPage.recordingHint") : audioUrl ? t("moodPage.audioReadyHint") : t("moodPage.audioStageDescription")}</p>
              {recording && <span className="mood-recording-pulse" aria-hidden="true"><i/><i/><i/><i/><i/><i/><i/></span>}
            </div>
            <div className="mood-audio-actions"><label className="btn btn-ghost mood-media-action" htmlFor="mood-audio-input"><Upload size={16}/>{t("moodPage.uploadAudio")}</label><input id="mood-audio-input" className="mood-photo-input" type="file" accept="audio/*" onChange={(e)=>{const f=e.currentTarget.files?.[0];if(f){if(!f.type.startsWith("audio/"))setCameraError(t("moodPage.invalidAudio"));else if(f.size>30*1024*1024)setCameraError(t("moodPage.audioTooLarge"));else{setAudioFile(f);setCameraError("");}}e.currentTarget.value="";}}/>{!recording?<button type="button" className="btn btn-primary mood-media-action" onClick={startRecording}><Mic size={16}/>{t("moodPage.recordVoice")}</button>:<button type="button" className="btn btn-primary mood-media-action" onClick={stopRecording}><Square size={15}/>{t("moodPage.stopRecording")}</button>}</div>
            {audioUrl && <div className="mood-audio-preview"><audio controls src={audioUrl}/><span title={audioFile?.name}>{audioFile?.name}</span><button type="button" className="mood-photo-remove" aria-label={t("moodPage.removeAudio")} onClick={()=>setAudioFile(null)}><X size={16}/></button></div>}
          </section>
          {cameraError && <p className="mood-media-error" role="status">{cameraError}</p>}
        </div>
        <section className="mood-ai-feedback" aria-labelledby="mood-ai-title">
          <div className="mood-ai-heading"><Sparkles size={19}/><div><h3 id="mood-ai-title">تحلیل هوشمند احساس</h3><p>پس از اتصال سرویس هوش مصنوعی، نتیجه تحلیل تصویر یا صوت در این بخش نمایش داده می‌شود.</p></div></div>
          <div className="mood-ai-actions">
            <button type="button" className="btn btn-primary" disabled={analysisState === "analyzing" || !(photo || cameraOn)} onClick={() => runAnalysis("face")}>{analysisState === "analyzing" && analysisSource === "face" ? "در حال تحلیل چهره…" : "تحلیل تصویر / چهره"}</button>
            <button type="button" className="btn btn-ghost" disabled={analysisState === "analyzing" || !(audioFile || recording)} onClick={() => runAnalysis("voice")}>{analysisState === "analyzing" && analysisSource === "voice" ? "در حال تحلیل صدا…" : "تحلیل صوت"}</button>
          </div>
          {analysisState === "analyzing" && <div className="mood-ai-status" role="status" aria-live="polite"><span className="mood-ai-spinner"/> {analysisSource === "voice" ? "در حال تحلیل صوت…" : "در حال تحلیل تصویر…"}</div>}
          {analysisState === "result" && detectedMood && <div className="mood-ai-result"><strong>احساس تشخیص‌داده‌شده <span className="mood-ai-preview-tag">پیش‌نمایش رابط · مدل متصل نیست</span></strong><p>نتیجه نمونه برای نمایش جریان تأیید/اصلاح است؛ تشخیص واقعی پس از اتصال API ارائه می‌شود.</p><div className="mood-ai-mood-options">{MOODS.map((item) => <button key={item.key} type="button" className={`mood-ai-mood${detectedMood === item.key ? " active" : ""}`} onClick={() => {setDetectedMood(item.key);setConfirmedMood(null);}}>{t(`moods.${item.key}`, { defaultValue: item.label })}</button>)}</div><div className="mood-ai-result-actions"><button type="button" className="btn btn-primary" onClick={acceptDetectedMood}>تأیید احساس</button><span>{confirmedMood ? "احساس تأیید شد؛ می‌توانید پیشنهاد فیلم‌ها را ببینید." : "اگر نتیجه درست نیست، حس مناسب را انتخاب و تأیید کنید."}</span></div></div>}
          {analysisError && <p className="mood-media-error" role="alert">{analysisError}</p>}
          <details className="mood-privacy"><summary>حریم خصوصی و نگه‌داری داده‌ها</summary><p>در این نسخه، فایل تصویر و صوت فقط در مرورگر برای پیش‌نمایش استفاده می‌شود و به سرور ارسال یا ذخیره دائمی نمی‌شود. اتصال مدل هنوز انجام نشده است. در نسخه نهایی، قبل از ارسال داده به سرویس تحلیل، رضایت صریح گرفته می‌شود و مدت نگه‌داری و امکان حذف داده‌ها شفاف اعلام خواهد شد.</p></details>
        </section>
        <p className="sr-only" role="status" aria-live="polite">
          {mood
            ? t("moodPage.selectedStatus", { mood: moodLabel })
            : t("moodPage.noSelection")}
        </p>

        <button
          type="button"
          className="btn btn-primary btn-large mood-submit"
          disabled={!selected}
          onClick={reveal}
        >
          {t("moodPage.submit")}
          <Sparkles size={18} />
        </button>
      </section>

      {show && mood && (
        <section className="recommendations" id="recommendations">
          <div className="recommendation-heading">
            <div>
              <div className="eyebrow">
                <span
                  className="mood-icon"
                  aria-hidden="true"
                  dangerouslySetInnerHTML={{ __html: mood.svg }}
                />

                {t("moodPage.yourChoice", { mood: moodLabel })}
              </div>

              <h2>
                {t("moodPage.resultsTitleStart")}{" "}
                <span className="gradient-text">
                  {t("moodPage.resultsTitleHighlight")}
                </span>
              </h2>

              <p>{t("moodPage.resultsDescription")}</p>
            </div>

            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => {
                setSelected(null);
                setShow(false);
                onSaveMood(null);
              }}
            >
              <RotateCcw size={16} />
              {t("moodPage.reset")}
            </button>
          </div>

          {recommendations.length ? (
            <div className="movie-grid">
              {recommendations.map((m) => (
                <MovieCard
                  key={m.id}
                  movie={m}
                  favorite={favorites.includes(m.id)}
                  onFavorite={onFavorite}
                />
              ))}
            </div>
          ) : (
            <div className="empty-state">
              {t("moodPage.noResults")}
            </div>
          )}
        </section>
      )}

      <div className="mood-footnote">
        <span>✦</span>
        {t("moodPage.footnote")}
      </div>
    </main>
  );
}
