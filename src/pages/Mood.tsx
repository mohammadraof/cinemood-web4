import React, { useMemo, useState, useEffect, useRef } from "react";
import {
  Sparkles,
  RotateCcw,
  Upload,
  Image as ImageIcon,
  X,
  Camera,
  Mic,
  Square,
} from "lucide-react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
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

  const analysisControllerRef = useRef<AbortController | null>(null);

  const [analysisState, setAnalysisState] = useState<
    "idle" | "analyzing" | "result"
  >("idle");

  const [analysisSource, setAnalysisSource] = useState<"face" | "voice" | null>(
    null,
  );

  const [detectedMood, setDetectedMood] = useState<MoodType | null>(null);

  const [emotionScores, setEmotionScores] = useState<
    { label: MoodType; probability: number }[]
  >([]);

  const [analysisError, setAnalysisError] = useState("");
  const [confirmedMood, setConfirmedMood] = useState<MoodType | null>(null);

  const [backendMovieIds, setBackendMovieIds] = useState<number[]>([]);
  const [backendRecommendationMood, setBackendRecommendationMood] =
    useState<MoodType | null>(null);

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
    if (cameraOn && videoRef.current && cameraStream.current) {
      videoRef.current.srcObject = cameraStream.current;
    }
  }, [cameraOn]);

  useEffect(() => {
    if (!audioFile) {
      setAudioUrl(null);
      return;
    }

    const url = URL.createObjectURL(audioFile);
    setAudioUrl(url);

    return () => URL.revokeObjectURL(url);
  }, [audioFile]);

  useEffect(
    () => () => {
      cameraStream.current?.getTracks().forEach((track) => track.stop());
      micStreamRef.current?.getTracks().forEach((track) => track.stop());
    },
    [],
  );

  async function toggleCamera() {
    setCameraError("");

    if (cameraOn) {
      cameraStream.current?.getTracks().forEach((track) => track.stop());
      cameraStream.current = null;
      setCameraOn(false);
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: true,
        audio: false,
      });

      cameraStream.current = stream;
      setCameraOn(true);

      if (videoRef.current) {
        videoRef.current.srcObject = stream;
      }
    } catch {
      setCameraError(t("moodPage.cameraDenied"));
    }
  }

  function capturePhoto() {
    const video = videoRef.current;

    if (!video || !video.videoWidth) return;

    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;

    canvas.getContext("2d")?.drawImage(video, 0, 0);

    canvas.toBlob(
      (blob) => {
        if (blob) {
          setPhoto(
            new File([blob], `cinemood-${Date.now()}.jpg`, {
              type: "image/jpeg",
            }),
          );
        }
      },
      "image/jpeg",
      0.92,
    );
  }

  async function startRecording() {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: true,
      });

      micStreamRef.current = stream;
      chunksRef.current = [];

      const recorder = new MediaRecorder(stream);
      recorderRef.current = recorder;

      recorder.ondataavailable = (event) => {
        if (event.data.size) {
          chunksRef.current.push(event.data);
        }
      };

      recorder.onstop = () => {
        const blob = new Blob(chunksRef.current, {
          type: recorder.mimeType || "audio/webm",
        });

        setAudioFile(
          new File([blob], "cinemood-voice.webm", {
            type: blob.type,
          }),
        );

        stream.getTracks().forEach((track) => track.stop());
        micStreamRef.current = null;
      };

      recorder.start();
      setRecording(true);
    } catch {
      setCameraError(t("moodPage.micDenied"));
    }
  }

  function stopRecording() {
    recorderRef.current?.stop();
    setRecording(false);
  }

  async function runAnalysis(source: "face" | "voice") {
    if (analysisControllerRef.current) return;

    const controller = new AbortController();
    analysisControllerRef.current = controller;

    const file = source === "face" ? photo : audioFile;

    if (!file) {
      analysisControllerRef.current = null;
      setAnalysisError(t("moodPage.analysisNoInput"));
      return;
    }

    const configuredBase =
      import.meta.env.VITE_EMOTION_API_BASE_URL?.trim().replace(/\/+$/, "");

    const apiBase =
      configuredBase || (import.meta.env.DEV ? "http://127.0.0.1:5000" : "");

    if (!apiBase) {
      analysisControllerRef.current = null;
      setAnalysisError(t("moodPage.modelUnavailable"));
      return;
    }

    setAnalysisError("");
    setAnalysisSource(source);
    setAnalysisState("analyzing");
    setDetectedMood(null);
    setEmotionScores([]);
    setConfirmedMood(null);
    setBackendMovieIds([]);
    setBackendRecommendationMood(null);
    setShow(false);

    let timedOut = false;

    const timeoutId = window.setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, 30_000);

    try {
      const formData = new FormData();
      const endpoint =
        source === "face" ? "/api/predict" : "/api/predict-voice";

      if (source === "face") {
        formData.append("image", file, file.name);
      } else {
        const wavFile = await convertAudioToWav(file);
        formData.append("audio", wavFile, "cinemood-audio.wav");
      }

      const response = await fetch(`${apiBase}${endpoint}`, {
        method: "POST",
        body: formData,
        signal: controller.signal,
      });

      if (controller.signal.aborted) {
        throw new DOMException("Request aborted", "AbortError");
      }

      const payload: unknown = await response.json().catch(() => null);

      if (controller.signal.aborted) {
        throw new DOMException("Request aborted", "AbortError");
      }

      if (!response.ok) {
        const message =
          payload &&
          typeof payload === "object" &&
          "error" in payload &&
          typeof payload.error === "string"
            ? payload.error
            : t("moodPage.analysisFailed");

        throw new Error(message);
      }

      if (
        !payload ||
        typeof payload !== "object" ||
        !("emotions" in payload) ||
        !Array.isArray(payload.emotions)
      ) {
        throw new Error(t("moodPage.invalidModelResponse"));
      }

      const validScores = payload.emotions.flatMap((entry: unknown) => {
        if (
          !entry ||
          typeof entry !== "object" ||
          !("label" in entry) ||
          !("probability" in entry)
        ) {
          return [];
        }

        const label = entry.label;
        const probability = entry.probability;

        if (
          typeof label !== "string" ||
          !MOODS.some((item) => item.key === label) ||
          typeof probability !== "number" ||
          !Number.isFinite(probability)
        ) {
          return [];
        }

        return [
          {
            label: label as MoodType,
            probability: Math.max(0, Math.min(100, probability)),
          },
        ];
      });

      if (!validScores.length) {
        throw new Error(t("moodPage.invalidModelResponse"));
      }

      const orderedScores = MOODS.map((item) =>
        validScores.find((score) => score.label === item.key),
      ).filter((score): score is { label: MoodType; probability: number } =>
        Boolean(score),
      );

      const topScore = [...validScores].sort(
        (a, b) => b.probability - a.probability,
      )[0];

      const backendMovies =
        "movies" in payload && Array.isArray(payload.movies)
          ? payload.movies
          : [];

      const movieIds = backendMovies.flatMap((movie: unknown) => {
        if (
          !movie ||
          typeof movie !== "object" ||
          !("id" in movie) ||
          typeof movie.id !== "number" ||
          !Number.isInteger(movie.id)
        ) {
          return [];
        }

        return [movie.id];
      });

      setBackendMovieIds(movieIds);
      setBackendRecommendationMood(topScore.label);

      setEmotionScores(orderedScores);
      setDetectedMood(topScore.label);
      setAnalysisState("result");
    } catch (error) {
      if (timedOut) {
        setAnalysisError(t("moodPage.analysisTimeout"));
      } else if (error instanceof Error && error.name === "AbortError") {
        setAnalysisError("");
      } else if (
        error instanceof TypeError &&
        error.message.toLowerCase().includes("fetch")
      ) {
        setAnalysisError(t("moodPage.connectionFailed"));
      } else if (error instanceof Error) {
        setAnalysisError(error.message);
      } else {
        setAnalysisError(t("moodPage.analysisFailed"));
      }

      setAnalysisState("idle");
    } finally {
      window.clearTimeout(timeoutId);

      if (analysisControllerRef.current === controller) {
        analysisControllerRef.current = null;
      }
    }
  }

  async function convertAudioToWav(file: File): Promise<File> {
    if (/\.wav$/i.test(file.name)) {
      return file;
    }

    const AudioContextClass =
      window.AudioContext ||
      (
        window as typeof window & {
          webkitAudioContext?: typeof AudioContext;
        }
      ).webkitAudioContext;

    if (!AudioContextClass) {
      throw new Error(t("moodPage.audioConversionFailed"));
    }

    const context = new AudioContextClass();

    try {
      const decoded = await context.decodeAudioData(await file.arrayBuffer());

      const samples = new Float32Array(decoded.length);

      for (let channel = 0; channel < decoded.numberOfChannels; channel++) {
        const data = decoded.getChannelData(channel);

        for (let i = 0; i < data.length; i++) {
          samples[i] += data[i] / decoded.numberOfChannels;
        }
      }

      const pcmBuffer = new ArrayBuffer(44 + samples.length * 2);
      const view = new DataView(pcmBuffer);

      const writeString = (offset: number, value: string) => {
        for (let i = 0; i < value.length; i++) {
          view.setUint8(offset + i, value.charCodeAt(i));
        }
      };

      writeString(0, "RIFF");
      view.setUint32(4, 36 + samples.length * 2, true);
      writeString(8, "WAVE");
      writeString(12, "fmt ");
      view.setUint32(16, 16, true);
      view.setUint16(20, 1, true);
      view.setUint16(22, 1, true);
      view.setUint32(24, decoded.sampleRate, true);
      view.setUint32(28, decoded.sampleRate * 2, true);
      view.setUint16(32, 2, true);
      view.setUint16(34, 16, true);
      writeString(36, "data");
      view.setUint32(40, samples.length * 2, true);

      for (let i = 0; i < samples.length; i++) {
        const sample = Math.max(-1, Math.min(1, samples[i]));

        view.setInt16(
          44 + i * 2,
          sample < 0 ? sample * 0x8000 : sample * 0x7fff,
          true,
        );
      }

      return new File([pcmBuffer], "cinemood-audio.wav", {
        type: "audio/wav",
      });
    } finally {
      await context.close();
    }
  }

  function acceptDetectedMood() {
    if (!detectedMood) return;

    setSelected(detectedMood);
    setConfirmedMood(detectedMood);
    onSaveMood(detectedMood);

    // نتایج تا زمان فشردن دکمه ثبت نمایش داده نمی‌شوند.
    setShow(false);
  }

  const recommendations = useMemo(() => {
    if (!selected) return [];

    if (selected === backendRecommendationMood && backendMovieIds.length > 0) {
      const moviesById = new Map(movies.map((movie) => [movie.id, movie]));

      return backendMovieIds
        .map((id) => moviesById.get(id))
        .filter((movie): movie is Movie => Boolean(movie));
    }

    return movies
      .filter((movie) => movie.moods.includes(selected))
      .sort((a, b) => b.rating - a.rating);
  }, [selected, movies, backendMovieIds, backendRecommendationMood]);

  const mood = MOODS.find((item) => item.key === selected);

  const moodLabel = mood
    ? t(`moods.${mood.key}`, { defaultValue: mood.label })
    : "";

  function reveal() {
    if (!selected) return;

    onSaveMood(selected);
    setShow(true);
    setRevealCount((count) => count + 1);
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
          <span className="gradient-text">{t("moodPage.titleHighlight")}</span>{" "}
          {t("moodPage.titleEnd")}
        </h1>

        <p>{t("moodPage.description")}</p>
      </section>

      <section className="mood-selector">
        {/* انتخاب دستی احساسات حذف شده است. */}

        <div className="mood-media-tools">
          <section
            className="mood-camera-panel"
            aria-labelledby="mood-camera-title"
          >
            <div className="mood-media-heading">
              <div>
                <Camera size={20} />
                <h3 id="mood-camera-title">{t("moodPage.faceMoodTitle")}</h3>
              </div>
              <p>{t("moodPage.faceMoodDescription")}</p>
            </div>

            <div className={`mood-camera-stage${cameraOn ? " is-live" : ""}`}>
              {cameraOn ? (
                <div className="mood-camera-live">
                  <video
                    ref={videoRef}
                    autoPlay
                    playsInline
                    muted
                    aria-label={t("moodPage.cameraPreview")}
                  />
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={capturePhoto}
                  >
                    <Camera size={16} />
                    {t("moodPage.takePhoto")}
                  </button>
                </div>
              ) : (
                <div className="mood-camera-placeholder">
                  <span>
                    <Camera size={28} />
                  </span>
                  <strong>{t("moodPage.cameraStageTitle")}</strong>
                  <p>{t("moodPage.cameraStageDescription")}</p>
                </div>
              )}
            </div>

            <div className="mood-camera-actions">
              <label
                className="btn btn-ghost mood-media-action"
                htmlFor="mood-photo-input"
              >
                <Upload size={17} />
                {t("moodPage.choosePhoto")}
              </label>

              <>
                {cameraOn && (
                  <button
                    type="button"
                    className="btn btn-primary mood-media-action"
                    onClick={capturePhoto}
                  >
                    <Camera size={17} />
                    {t("moodPage.takePhoto")}
                  </button>
                )}

                <button
                  type="button"
                  className={`btn ${
                    cameraOn ? "btn-ghost" : "btn-primary"
                  } mood-media-action`}
                  onClick={toggleCamera}
                >
                  <Camera size={17} />
                  {cameraOn
                    ? t("moodPage.closeCamera")
                    : t("moodPage.openCamera")}
                </button>
              </>
            </div>

            <div className={`mood-photo-upload${photo ? " has-photo" : ""}`}>
              <input
                id="mood-photo-input"
                className="mood-photo-input"
                type="file"
                accept="image/*"
                aria-label={t("moodPage.uploadPhoto")}
                onChange={(event) => {
                  const file = event.currentTarget.files?.[0];

                  if (file && file.type.startsWith("image/")) {
                    if (file.size > 15 * 1024 * 1024) {
                      setCameraError(t("moodPage.imageTooLarge"));
                    } else {
                      setPhoto(file);
                      setCameraError("");
                    }
                  } else if (file) {
                    setCameraError(t("moodPage.invalidImage"));
                  }

                  event.currentTarget.value = "";
                }}
              />

              {photo && photoUrl && (
                <div className="mood-photo-preview">
                  <img src={photoUrl} alt={t("moodPage.photoPreview")} />

                  <div className="mood-photo-details">
                    <ImageIcon size={18} />
                    <span title={photo.name}>{photo.name}</span>
                    <small>{t("moodPage.photoSelected")}</small>
                  </div>

                  <button
                    type="button"
                    className="mood-photo-remove"
                    aria-label={t("moodPage.removePhoto")}
                    onClick={() => setPhoto(null)}
                  >
                    <X size={17} />
                  </button>

                  <label
                    className="btn btn-ghost mood-photo-change"
                    htmlFor="mood-photo-input"
                  >
                    <Upload size={15} />
                    {t("moodPage.changePhoto")}
                  </label>
                </div>
              )}
            </div>
          </section>

          <section
            className="mood-audio-panel"
            aria-labelledby="mood-audio-title"
          >
            <div className="mood-media-heading mood-audio-title">
              <div>
                <Mic size={20} />
                <h3 id="mood-audio-title">{t("moodPage.voiceInput")}</h3>
              </div>
              <p>{t("moodPage.voiceDescription")}</p>
            </div>

            <div
              className={`mood-audio-stage${
                recording ? " is-recording" : audioUrl ? " has-audio" : ""
              }`}
              aria-live="polite"
            >
              <div className="mood-audio-orb">
                <Mic size={30} />
              </div>

              <strong>
                {recording
                  ? t("moodPage.recordingNow")
                  : audioUrl
                    ? t("moodPage.audioReady")
                    : t("moodPage.audioStageTitle")}
              </strong>

              <p>
                {recording
                  ? t("moodPage.recordingHint")
                  : audioUrl
                    ? t("moodPage.audioReadyHint")
                    : t("moodPage.audioStageDescription")}
              </p>

              {recording && (
                <span className="mood-recording-pulse" aria-hidden="true">
                  <i />
                  <i />
                  <i />
                  <i />
                  <i />
                  <i />
                  <i />
                </span>
              )}
            </div>

            <div className="mood-audio-actions">
              <label
                className="btn btn-ghost mood-media-action"
                htmlFor="mood-audio-input"
              >
                <Upload size={16} />
                {t("moodPage.uploadAudio")}
              </label>

              <input
                id="mood-audio-input"
                className="mood-photo-input"
                type="file"
                accept="audio/*"
                onChange={(event) => {
                  const file = event.currentTarget.files?.[0];

                  if (file) {
                    if (!file.type.startsWith("audio/")) {
                      setCameraError(t("moodPage.invalidAudio"));
                    } else if (file.size > 30 * 1024 * 1024) {
                      setCameraError(t("moodPage.audioTooLarge"));
                    } else {
                      setAudioFile(file);
                      setCameraError("");
                    }
                  }

                  event.currentTarget.value = "";
                }}
              />

              {!recording ? (
                <button
                  type="button"
                  className="btn btn-primary mood-media-action"
                  onClick={startRecording}
                >
                  <Mic size={16} />
                  {t("moodPage.recordVoice")}
                </button>
              ) : (
                <button
                  type="button"
                  className="btn btn-primary mood-media-action"
                  onClick={stopRecording}
                >
                  <Square size={15} />
                  {t("moodPage.stopRecording")}
                </button>
              )}
            </div>

            {audioUrl && (
              <div className="mood-audio-preview">
                <audio controls src={audioUrl} />
                <span title={audioFile?.name}>{audioFile?.name}</span>
                <button
                  type="button"
                  className="mood-photo-remove"
                  aria-label={t("moodPage.removeAudio")}
                  onClick={() => setAudioFile(null)}
                >
                  <X size={16} />
                </button>
              </div>
            )}
          </section>

          {cameraError && (
            <p className="mood-media-error" role="status">
              {cameraError}
            </p>
          )}
        </div>

        <section className="mood-ai-feedback" aria-labelledby="mood-ai-title">
          <div className="mood-ai-heading">
            <Sparkles size={19} />
            <div>
              <h3 id="mood-ai-title">{t("moodPage.aiTitle")}</h3>
              <p>{t("moodPage.aiDescription")}</p>
            </div>
          </div>

          <div className="mood-ai-actions">
            <button
              type="button"
              className="btn btn-primary"
              disabled={analysisState === "analyzing" || !photo}
              onClick={() => runAnalysis("face")}
            >
              {analysisState === "analyzing" && analysisSource === "face"
                ? t("moodPage.analyzingFace")
                : t("moodPage.analyzeFace")}
            </button>

            <button
              type="button"
              className="btn btn-ghost"
              disabled={analysisState === "analyzing" || !audioFile}
              onClick={() => runAnalysis("voice")}
            >
              {analysisState === "analyzing" && analysisSource === "voice"
                ? t("moodPage.analyzingVoice")
                : t("moodPage.analyzeVoice")}
            </button>
          </div>

          {analysisState === "analyzing" && (
            <div className="mood-ai-status" role="status" aria-live="polite">
              <span className="mood-ai-spinner" />
              {analysisSource === "voice"
                ? t("moodPage.analyzingVoice")
                : t("moodPage.analyzingFace")}
            </div>
          )}

          {analysisState === "result" && detectedMood && (
            <div className="mood-ai-result">
              <strong>{t("moodPage.detectedEmotion")}</strong>
              <p>{t("moodPage.probabilityExplanation")}</p>

              <div
                className="mood-ai-score-grid"
                aria-label={t("moodPage.emotionProbabilities")}
              >
                {MOODS.map((item) => {
                  const score = emotionScores.find(
                    (entry) => entry.label === item.key,
                  );

                  const probability = score?.probability ?? 0;

                  return (
                    <button
                      key={item.key}
                      type="button"
                      className={`mood-ai-score${
                        detectedMood === item.key ? " active" : ""
                      }`}
                      onClick={() => {
                        setDetectedMood(item.key);
                        setConfirmedMood(null);
                        setSelected(null);
                        setShow(false);
                      }}
                      aria-pressed={detectedMood === item.key}
                      aria-label={`${t(`moods.${item.key}`, {
                        defaultValue: item.label,
                      })}: ${probability.toFixed(1)}%`}
                    >
                      <span
                        className="mood-ai-score-tile"
                        style={
                          {
                            "--score-fill": `${probability}%`,
                            "--score-color": item.color,
                          } as React.CSSProperties
                        }
                      >
                        <span
                          className="mood-ai-score-fill"
                          aria-hidden="true"
                        />
                        <span
                          className="mood-ai-score-face"
                          dangerouslySetInnerHTML={{ __html: item.svg }}
                        />
                      </span>

                      <b>
                        {t(`moods.${item.key}`, {
                          defaultValue: item.label,
                        })}
                      </b>

                      <strong>{probability.toFixed(1)}%</strong>
                    </button>
                  );
                })}
              </div>

              <div className="mood-ai-result-actions">
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={acceptDetectedMood}
                >
                  {t("moodPage.confirmEmotion")}
                </button>

                <span>
                  {confirmedMood
                    ? t("moodPage.confirmedMessage")
                    : t("moodPage.correctionHint")}
                </span>
              </div>
            </div>
          )}

          {analysisError && (
            <p className="mood-media-error" role="alert">
              {analysisError}
            </p>
          )}

          <details className="mood-privacy">
            <summary>{t("moodPage.privacyTitle")}</summary>
            <p>{t("moodPage.privacyDescription")}</p>
          </details>
        </section>

        <p className="sr-only" role="status" aria-live="polite">
          {mood
            ? t("moodPage.selectedStatus", { mood: moodLabel })
            : t("moodPage.noSelection")}
        </p>

        {/* دکمه ثبت حفظ شده است. */}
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
                setConfirmedMood(null);
                onSaveMood(null);
              }}
            >
              <RotateCcw size={16} />
              {t("moodPage.reset")}
            </button>
          </div>

          {recommendations.length ? (
            <div className="movie-grid">
              {recommendations.map((movie) => (
                <MovieCard
                  key={movie.id}
                  movie={movie}
                  favorite={favorites.includes(movie.id)}
                  onFavorite={onFavorite}
                />
              ))}
            </div>
          ) : (
            <div className="empty-state">{t("moodPage.noResults")}</div>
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
