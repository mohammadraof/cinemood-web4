import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { MessageCircle, X, Send, Sparkles, Film, Heart, Clapperboard } from "lucide-react";
import { useTranslation } from "react-i18next";

type Message = { role: "bot" | "user"; text: string };

const starterKeys = [
  { key: "tonight", icon: Film },
  { key: "mood", icon: Heart },
  { key: "emotional", icon: Sparkles },
  { key: "similar", icon: Clapperboard },
] as const;

export default function ChatWidget() {
  const { t, i18n } = useTranslation();
  const en = i18n.resolvedLanguage === "en";
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const [messages, setMessages] = useState<Message[]>([]);
  const [showWelcome, setShowWelcome] = useState(true);
  const inputRef = useRef<HTMLInputElement>(null);
  const messagesRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    inputRef.current?.focus();
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open]);

  useEffect(() => {
    messagesRef.current?.scrollTo({ top: messagesRef.current.scrollHeight, behavior: "smooth" });
  }, [messages]);

  function send(value = draft) {
    const text = value.trim();
    if (!text) return;
    setShowWelcome(false);
    setMessages((prev) => [
      ...prev,
      { role: "user", text },
      { role: "bot", text: t("chat.demoReply") },
    ]);
    setDraft("");
  }

  function closeChat() {
    setOpen(false);
  }

  return (
    <div className={`cinemood-chat${open ? " is-open" : ""}`}>
      {open && (
        <section
          className="cinemood-chat-panel"
          role="dialog"
          aria-label={t("chat.dialogLabel")}
          aria-modal="false"
          dir={en ? "ltr" : "rtl"}
        >
          <header className="cinemood-chat-header">
            <span className="cinemood-chat-avatar"><Sparkles size={19} /></span>
            <div className="cinemood-chat-heading">
              <strong>{t("chat.title")}</strong>
              <small><span className="cinemood-chat-status-dot" />{t("chat.status")}</small>
            </div>
            <button
              type="button"
              className="cinemood-chat-close"
              onClick={closeChat}
              aria-label={t("chat.close")}
              title={t("chat.close")}
            >
              <X size={19} />
            </button>
          </header>

          {showWelcome && messages.length === 0 ? (
            <div className="cinemood-chat-welcome">
              <div className="cinemood-chat-welcome-art"><Film size={26} /><Sparkles size={16} /></div>
              <p className="cinemood-chat-eyebrow">{t("chat.eyebrow")}</p>
              <h3>{t("chat.welcomeTitle")}</h3>
              <p className="cinemood-chat-intro">{t("chat.welcomeDescription")}</p>
              <div className="cinemood-chat-starters-label">{t("chat.startersLabel")}</div>
              <div className="cinemood-chat-starters">
                {starterKeys.map(({ key, icon: Icon }) => (
                  <button key={key} type="button" onClick={() => send(t(`chat.starters.${key}`))}>
                    <Icon size={16} />
                    <span>{t(`chat.starters.${key}`)}</span>
                  </button>
                ))}
              </div>
              <p className="cinemood-chat-demo-note">{t("chat.demoNote")}</p>
            </div>
          ) : (
            <div className="cinemood-chat-messages" ref={messagesRef} aria-live="polite">
              {messages.map((msg, i) => (
                <div key={`${i}-${msg.role}`} className={`cinemood-chat-message ${msg.role}`}>
                  {msg.text}
                </div>
              ))}
            </div>
          )}

          <div className="cinemood-chat-footer">
            <form onSubmit={(e) => { e.preventDefault(); send(); }}>
              <input
                ref={inputRef}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder={t("chat.inputPlaceholder")}
                aria-label={t("chat.inputLabel")}
                autoComplete="off"
              />
              <button type="submit" disabled={!draft.trim()} aria-label={t("chat.send")} title={t("chat.send")}>
                <Send size={17} />
              </button>
            </form>
            <div className="cinemood-chat-footer-meta">
              <span>{t("chat.demoNote")}</span>
              <Link to="/mood" onClick={closeChat}>{t("chat.moodLink")}</Link>
            </div>
          </div>
        </section>
      )}
      {!open && (
        <button
          type="button"
          className="cinemood-chat-toggle"
          onClick={() => setOpen(true)}
          aria-label={t("chat.open")}
          title={t("chat.open")}
        >
          <MessageCircle size={24} />
          <span className="cinemood-chat-toggle-label">{t("chat.launcherLabel")}</span>
        </button>
      )}
    </div>
  );
}
