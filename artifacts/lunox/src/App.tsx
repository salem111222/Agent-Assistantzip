import { useEffect, useMemo, useRef, useState } from "react";
import {
  Settings,
  Mic,
  MicOff,
  Volume2,
  VolumeX,
  Sparkles,
  Trash2,
  Send,
  X,
  Globe,
  KeyRound,
  Loader2,
  ExternalLink,
  Brain,
  StopCircle,
} from "lucide-react";
import {
  callGemini,
  shouldUseSearch,
  type ChatTurn,
} from "@/lib/gemini";
import {
  cancelSpeech,
  getSpeechRecognition,
  isSpeechSupported,
  isTtsSupported,
  speak,
  type SpeechRecognitionLike,
} from "@/lib/speech";
import {
  addMemoryFact,
  clearHistory,
  clearMemory,
  getApiKey,
  getHistory,
  getLanguage,
  getMemory,
  getVoiceOn,
  setApiKey as saveApiKey,
  setHistory,
  setLanguage as saveLanguage,
  setVoiceOn as saveVoiceOn,
  type Language,
} from "@/lib/storage";

type Status = "idle" | "listening" | "thinking" | "speaking";

type Message = ChatTurn & {
  id: string;
  sources?: { title: string; uri: string }[];
};

const langLabel: Record<Language, { en: string; bn: string }> = {
  auto: { en: "Auto detect", bn: "Auto (যেটা বলবে সেটা)" },
  "bn-BD": { en: "বাংলা (Bangla)", bn: "বাংলা" },
  "en-US": { en: "English", bn: "English" },
};

function uid() {
  return Math.random().toString(36).slice(2, 10);
}

function detectMemoryFact(userText: string): string | null {
  const t = userText.trim();
  if (t.length < 4 || t.length > 160) return null;
  const patterns: RegExp[] = [
    /^my name is\s+(.+)$/i,
    /^i'm\s+(.+)$/i,
    /^i am\s+(.+)$/i,
    /^remember (?:that\s+)?(.+)$/i,
    /^i (?:like|love|hate|prefer)\s+(.+)$/i,
    /^amar nam\s+(.+)$/i,
    /^ami\s+(.+)$/i,
    /^mone rakho\s+(.+)$/i,
    /^আমার নাম\s+(.+)$/,
    /^আমি\s+(.+)$/,
    /^মনে রাখো\s+(.+)$/,
  ];
  for (const re of patterns) {
    const m = t.match(re);
    if (m) return t;
  }
  return null;
}

export default function App() {
  const [apiKey, setApiKeyState] = useState<string>(() => getApiKey());
  const [language, setLanguageState] = useState<Language>(() => getLanguage());
  const [voiceOn, setVoiceOnState] = useState<boolean>(() => getVoiceOn());
  const [messages, setMessages] = useState<Message[]>(() =>
    getHistory().map((t) => ({ ...t, id: uid() })),
  );
  const [status, setStatus] = useState<Status>("idle");
  const [interim, setInterim] = useState("");
  const [input, setInput] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState<boolean>(() => !getApiKey());
  const [tempKey, setTempKey] = useState("");

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const listenSessionRef = useRef<{
    finalText: string;
    stopped: boolean;
  }>({ finalText: "", stopped: false });
  const scrollRef = useRef<HTMLDivElement | null>(null);

  const sttSupported = useMemo(() => isSpeechSupported(), []);
  const ttsSupported = useMemo(() => isTtsSupported(), []);

  // Persist history
  useEffect(() => {
    setHistory(messages.map(({ role, text }) => ({ role, text })));
  }, [messages]);

  // Auto scroll
  useEffect(() => {
    scrollRef.current?.scrollTo({
      top: scrollRef.current.scrollHeight,
      behavior: "smooth",
    });
  }, [messages, interim, status]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      try {
        recognitionRef.current?.abort();
      } catch {
        // ignore
      }
      cancelSpeech();
    };
  }, []);

  function recognitionLang(): string {
    if (language === "bn-BD") return "bn-BD";
    if (language === "en-US") return "en-US";
    // auto: bias to bn-BD for Bangladeshi user; many engines still recognize english
    return "bn-BD";
  }

  async function handleUserMessage(rawText: string) {
    const text = rawText.trim();
    if (!text) return;
    setError(null);

    if (!apiKey) {
      setError("Settings থেকে তোমার Gemini API key টা আগে set করো 💜");
      setSettingsOpen(true);
      return;
    }

    const userMsg: Message = { id: uid(), role: "user", text };
    setMessages((m) => [...m, userMsg]);
    setInput("");
    setStatus("thinking");

    // Lightweight self-training: capture obvious personal facts locally
    const fact = detectMemoryFact(text);
    if (fact) addMemoryFact(fact);

    try {
      const memory = getMemory();
      const memoryPreface: ChatTurn[] = memory.facts.length
        ? [
            {
              role: "user",
              text:
                "(Context for you, LUNOX — things I've shared with you before. Use them naturally, don't list them back unless I ask):\n" +
                memory.facts.map((f) => "- " + f).join("\n"),
            },
            {
              role: "model",
              text: "Got it, I'll keep these in mind.",
            },
          ]
        : [];

      const history: ChatTurn[] = [
        ...memoryPreface,
        ...messages.map(({ role, text }) => ({ role, text })),
      ];

      const useSearch = shouldUseSearch(text);
      const res = await callGemini(apiKey, history, text, { useSearch });

      const modelMsg: Message = {
        id: uid(),
        role: "model",
        text: res.text,
        sources: res.groundingSources,
      };
      setMessages((m) => [...m, modelMsg]);

      if (voiceOn && ttsSupported) {
        setStatus("speaking");
        await speak(res.text, {
          onEnd: () => setStatus("idle"),
        });
      } else {
        setStatus("idle");
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Something went wrong";
      setError(msg);
      setStatus("idle");
    }
  }

  function startListening() {
    if (!sttSupported) {
      setError("তোমার browser এ voice input support নেই — Chrome try করো 💜");
      return;
    }
    if (status === "listening") return;
    cancelSpeech();
    const rec = getSpeechRecognition();
    if (!rec) return;
    recognitionRef.current = rec;
    rec.lang = recognitionLang();
    rec.continuous = false;
    rec.interimResults = true;
    listenSessionRef.current = { finalText: "", stopped: false };
    setInterim("");
    setError(null);

    rec.onstart = () => setStatus("listening");
    rec.onresult = (e) => {
      let interimText = "";
      let finalText = listenSessionRef.current.finalText;
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const result = e.results[i];
        const transcript = result[0].transcript;
        if (result.isFinal) finalText += transcript;
        else interimText += transcript;
      }
      listenSessionRef.current.finalText = finalText;
      setInterim((finalText + " " + interimText).trim());
    };
    rec.onerror = (e) => {
      const code = e?.error;
      if (code === "no-speech") {
        setError("কিছু শুনতে পেলাম না, আবার একটু বলো? 🎙️");
      } else if (code === "not-allowed" || code === "service-not-allowed") {
        setError("Microphone access দাও please — browser এর address bar এ permission check করো।");
      } else if (code) {
        setError(`Mic error: ${code}`);
      }
    };
    rec.onend = () => {
      const finalText = listenSessionRef.current.finalText.trim();
      setInterim("");
      if (status === "listening") setStatus("idle");
      if (finalText && !listenSessionRef.current.stopped) {
        void handleUserMessage(finalText);
      }
    };

    try {
      rec.start();
    } catch {
      // already started — ignore
    }
  }

  function stopListening(submit = true) {
    listenSessionRef.current.stopped = !submit;
    try {
      recognitionRef.current?.stop();
    } catch {
      // ignore
    }
  }

  function handleStopSpeaking() {
    cancelSpeech();
    setStatus("idle");
  }

  function handleClearChat() {
    setMessages([]);
    clearHistory();
    setError(null);
    setStatus("idle");
    cancelSpeech();
  }

  function handleSaveSettings() {
    const k = tempKey.trim();
    if (k) {
      saveApiKey(k);
      setApiKeyState(k);
    }
    saveLanguage(language);
    saveVoiceOn(voiceOn);
    setSettingsOpen(false);
    setTempKey("");
    setError(null);
  }

  const onSubmitText = (e: React.FormEvent) => {
    e.preventDefault();
    void handleUserMessage(input);
  };

  const orbStateClass =
    status === "listening"
      ? "orb-listening"
      : status === "thinking"
        ? "orb-thinking"
        : status === "speaking"
          ? "orb-speaking"
          : "";

  const statusLabel: Record<Status, string> = {
    idle: "Tap the orb or type to talk to me",
    listening: "Listening… তোমার কথা শুনছি",
    thinking: "Thinking… একটু ভাবতে দাও",
    speaking: "Speaking… বলছি",
  };

  return (
    <div className="relative min-h-dvh w-full overflow-hidden">
      <div className="starfield" aria-hidden />

      {/* Top bar */}
      <header className="relative z-10 flex items-center justify-between px-5 sm:px-8 pt-5 pb-2">
        <div className="flex items-center gap-3">
          <div className="relative h-10 w-10 rounded-full glass glow-primary flex items-center justify-center">
            <Sparkles className="h-5 w-5 text-white/90" />
          </div>
          <div className="leading-tight">
            <div className="font-display font-bold tracking-wider text-xl text-gradient">
              LUNOX
            </div>
            <div className="text-[11px] uppercase tracking-[0.18em] text-muted-foreground">
              by REDOM
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => {
              const next = !voiceOn;
              setVoiceOnState(next);
              saveVoiceOn(next);
              if (!next) cancelSpeech();
            }}
            className="h-10 w-10 rounded-full glass hover:bg-white/5 transition flex items-center justify-center text-foreground/80"
            title={voiceOn ? "Mute voice" : "Enable voice"}
            aria-label="Toggle voice output"
          >
            {voiceOn ? <Volume2 className="h-4.5 w-4.5" /> : <VolumeX className="h-4.5 w-4.5" />}
          </button>
          <button
            onClick={() => {
              setTempKey("");
              setSettingsOpen(true);
            }}
            className="h-10 w-10 rounded-full glass hover:bg-white/5 transition flex items-center justify-center text-foreground/80"
            title="Settings"
            aria-label="Open settings"
          >
            <Settings className="h-4.5 w-4.5" />
          </button>
        </div>
      </header>

      {/* Main content */}
      <main className="relative z-10 mx-auto flex w-full max-w-3xl flex-col items-center px-4 sm:px-6 pb-32">
        {/* Orb */}
        <div className={`relative mt-6 sm:mt-10 ${orbStateClass}`}>
          <div className="absolute inset-[-46px] rounded-full orb-ring" />
          <div className="absolute inset-[-22px] rounded-full orb-ring-2" />
          <button
            onClick={() => {
              if (status === "listening") stopListening(true);
              else if (status === "speaking") handleStopSpeaking();
              else startListening();
            }}
            className="orb-core relative h-44 w-44 sm:h-56 sm:w-56 rounded-full glow-primary transition-transform active:scale-95 cursor-pointer focus:outline-none focus:ring-4 focus:ring-primary/40"
            aria-label="Talk to LUNOX"
          >
            <span className="absolute inset-0 flex items-center justify-center">
              {status === "listening" ? (
                <div className="flex items-end gap-0 h-10">
                  {Array.from({ length: 7 }).map((_, i) => (
                    <span
                      key={i}
                      className="wave-bar"
                      style={{ animationDelay: `${i * 0.08}s`, height: "100%" }}
                    />
                  ))}
                </div>
              ) : status === "thinking" ? (
                <Loader2 className="h-9 w-9 text-white animate-spin" />
              ) : status === "speaking" ? (
                <Volume2 className="h-9 w-9 text-white" />
              ) : (
                <Mic className="h-10 w-10 text-white drop-shadow" />
              )}
            </span>
          </button>
        </div>

        {/* Status / interim */}
        <div className="mt-6 min-h-[2.25rem] text-center px-4">
          {status === "listening" && interim ? (
            <p className="text-base sm:text-lg font-medium bangla">
              <span className="text-foreground">{interim}</span>
            </p>
          ) : status === "thinking" ? (
            <p className="text-base shimmer-text">{statusLabel.thinking}</p>
          ) : (
            <p className="text-sm sm:text-base text-muted-foreground">
              {statusLabel[status]}
            </p>
          )}
        </div>

        {/* Conversation */}
        <div
          ref={scrollRef}
          className="mt-8 w-full max-h-[44vh] overflow-y-auto scrollbar-thin space-y-3 pr-1"
        >
          {messages.length === 0 && status === "idle" && !interim ? (
            <EmptyState onSuggest={(t) => void handleUserMessage(t)} />
          ) : null}

          {messages.map((m) => (
            <div
              key={m.id}
              className={`fade-in flex ${m.role === "user" ? "justify-end" : "justify-start"}`}
            >
              <div
                className={`max-w-[85%] rounded-2xl px-4 py-2.5 leading-relaxed text-[15px] bangla ${
                  m.role === "user"
                    ? "bg-primary/85 text-primary-foreground rounded-br-sm"
                    : "glass text-foreground rounded-bl-sm"
                }`}
              >
                <p className="whitespace-pre-wrap break-words">{m.text}</p>
                {m.sources && m.sources.length > 0 ? (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {m.sources.slice(0, 4).map((s, idx) => (
                      <a
                        key={idx}
                        href={s.uri}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-full bg-white/8 hover:bg-white/15 transition text-foreground/80"
                      >
                        <Globe className="h-3 w-3" />
                        <span className="max-w-[140px] truncate">{s.title}</span>
                        <ExternalLink className="h-2.5 w-2.5" />
                      </a>
                    ))}
                  </div>
                ) : null}
              </div>
            </div>
          ))}
        </div>

        {error ? (
          <div className="mt-4 w-full glass rounded-xl px-4 py-3 text-sm text-destructive-foreground/90 border border-destructive/40 bg-destructive/10 fade-in">
            {error}
          </div>
        ) : null}
      </main>

      {/* Bottom bar */}
      <div className="fixed inset-x-0 bottom-0 z-20 px-4 sm:px-6 pb-5 pt-6 bg-gradient-to-t from-background via-background/85 to-transparent">
        <div className="mx-auto max-w-3xl">
          <form onSubmit={onSubmitText} className="glass rounded-2xl flex items-center gap-2 p-2 pr-3">
            <button
              type="button"
              onClick={() => {
                if (status === "listening") stopListening(true);
                else if (status === "speaking") handleStopSpeaking();
                else startListening();
              }}
              className={`h-10 w-10 shrink-0 rounded-xl flex items-center justify-center transition ${
                status === "listening"
                  ? "bg-destructive text-destructive-foreground"
                  : status === "speaking"
                    ? "bg-accent text-accent-foreground"
                    : "bg-primary/85 text-primary-foreground hover:bg-primary"
              }`}
              aria-label="Toggle microphone"
              title={
                status === "listening"
                  ? "Stop listening"
                  : status === "speaking"
                    ? "Stop speaking"
                    : "Start listening"
              }
            >
              {status === "listening" ? (
                <MicOff className="h-5 w-5" />
              ) : status === "speaking" ? (
                <StopCircle className="h-5 w-5" />
              ) : (
                <Mic className="h-5 w-5" />
              )}
            </button>
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={
                language === "bn-BD"
                  ? "তোমার কথাটা লিখো বা mic চাপো…"
                  : "Type a message, or tap the mic…"
              }
              className="flex-1 bg-transparent outline-none text-[15px] placeholder:text-muted-foreground/70 bangla"
            />
            <button
              type="submit"
              disabled={!input.trim() || status === "thinking"}
              className="h-10 w-10 shrink-0 rounded-xl bg-foreground/10 hover:bg-foreground/20 disabled:opacity-40 transition flex items-center justify-center text-foreground"
              aria-label="Send message"
            >
              <Send className="h-4.5 w-4.5" />
            </button>
          </form>
          <div className="mt-2 flex items-center justify-between text-[11px] text-muted-foreground/80 px-1">
            <button
              onClick={handleClearChat}
              className="inline-flex items-center gap-1.5 hover:text-foreground transition"
            >
              <Trash2 className="h-3 w-3" /> Clear chat
            </button>
            <div className="flex items-center gap-1.5">
              <Brain className="h-3 w-3" />
              <span>{getMemory().facts.length} memories</span>
            </div>
          </div>
        </div>
      </div>

      {/* Settings panel */}
      {settingsOpen ? (
        <div
          className="fixed inset-0 z-30 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm fade-in"
          onClick={() => apiKey && setSettingsOpen(false)}
        >
          <div
            className="w-full max-w-md glass rounded-2xl p-6 relative"
            onClick={(e) => e.stopPropagation()}
          >
            {apiKey ? (
              <button
                className="absolute top-3 right-3 h-8 w-8 rounded-full hover:bg-white/10 transition flex items-center justify-center text-muted-foreground"
                onClick={() => setSettingsOpen(false)}
                aria-label="Close settings"
              >
                <X className="h-4 w-4" />
              </button>
            ) : null}

            <div className="flex items-center gap-2 mb-1">
              <Settings className="h-4 w-4 text-primary" />
              <h2 className="font-display text-lg font-semibold">Settings</h2>
            </div>
            <p className="text-xs text-muted-foreground mb-5">
              {apiKey
                ? "Tune LUNOX to your taste."
                : "Welcome 💜 Add your Gemini API key to wake LUNOX."}
            </p>

            <label className="block text-xs font-medium text-foreground/80 mb-1.5 flex items-center gap-1.5">
              <KeyRound className="h-3.5 w-3.5" /> Gemini API Key
            </label>
            <input
              type="password"
              value={tempKey}
              onChange={(e) => setTempKey(e.target.value)}
              placeholder={apiKey ? "•••••••• (saved) — paste new to replace" : "AIza…"}
              className="w-full bg-input border border-border rounded-lg px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-primary/50 transition"
            />
            <p className="text-[11px] text-muted-foreground mt-1.5">
              Get one free at{" "}
              <a
                className="underline hover:text-accent"
                href="https://aistudio.google.com/app/apikey"
                target="_blank"
                rel="noreferrer"
              >
                aistudio.google.com/app/apikey
              </a>
              . Stored only in your browser.
            </p>

            <label className="block text-xs font-medium text-foreground/80 mt-5 mb-1.5 flex items-center gap-1.5">
              <Globe className="h-3.5 w-3.5" /> Voice input language
            </label>
            <div className="grid grid-cols-3 gap-1.5">
              {(["auto", "bn-BD", "en-US"] as Language[]).map((l) => (
                <button
                  key={l}
                  onClick={() => setLanguageState(l)}
                  className={`px-2 py-2 rounded-lg text-xs font-medium transition border ${
                    language === l
                      ? "bg-primary/85 text-primary-foreground border-primary"
                      : "bg-white/5 border-white/10 hover:bg-white/10 text-foreground/80"
                  }`}
                >
                  {langLabel[l].en}
                </button>
              ))}
            </div>

            <label className="mt-5 flex items-center justify-between cursor-pointer">
              <span className="text-xs font-medium text-foreground/80 flex items-center gap-1.5">
                <Volume2 className="h-3.5 w-3.5" /> Speak responses out loud
              </span>
              <span
                className={`relative inline-flex h-5 w-9 items-center rounded-full transition ${
                  voiceOn ? "bg-primary" : "bg-white/15"
                }`}
                onClick={() => setVoiceOnState(!voiceOn)}
              >
                <span
                  className={`inline-block h-4 w-4 transform rounded-full bg-white transition ${
                    voiceOn ? "translate-x-4" : "translate-x-0.5"
                  }`}
                />
              </span>
            </label>

            <div className="mt-5 grid grid-cols-2 gap-2">
              <button
                onClick={() => {
                  clearMemory();
                  setError("Memory cleared 🧠✨");
                }}
                className="text-xs px-3 py-2 rounded-lg bg-white/5 hover:bg-white/10 transition text-foreground/80 inline-flex items-center justify-center gap-1.5"
              >
                <Brain className="h-3.5 w-3.5" /> Clear memory
              </button>
              <button
                onClick={() => {
                  handleClearChat();
                  setError("Chat cleared ✨");
                }}
                className="text-xs px-3 py-2 rounded-lg bg-white/5 hover:bg-white/10 transition text-foreground/80 inline-flex items-center justify-center gap-1.5"
              >
                <Trash2 className="h-3.5 w-3.5" /> Clear chat
              </button>
            </div>

            <button
              onClick={handleSaveSettings}
              disabled={!apiKey && !tempKey.trim()}
              className="mt-6 w-full h-10 rounded-xl bg-primary hover:brightness-110 transition text-primary-foreground font-medium disabled:opacity-50"
            >
              {apiKey ? "Save" : "Save & wake LUNOX"}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function EmptyState({ onSuggest }: { onSuggest: (t: string) => void }) {
  const suggestions = [
    "Hi LUNOX, tumi kemon acho?",
    "আজকের আবহাওয়া কেমন ঢাকায়?",
    "Help me plan my day",
    "এই সপ্তাহের latest tech news বলো",
  ];
  return (
    <div className="text-center py-6 fade-in">
      <p className="text-sm text-muted-foreground mb-4">
        Try saying something like —
      </p>
      <div className="flex flex-wrap justify-center gap-2">
        {suggestions.map((s) => (
          <button
            key={s}
            onClick={() => onSuggest(s)}
            className="text-xs sm:text-sm px-3 py-1.5 rounded-full glass hover:bg-white/8 transition bangla text-foreground/85"
          >
            {s}
          </button>
        ))}
      </div>
    </div>
  );
}
