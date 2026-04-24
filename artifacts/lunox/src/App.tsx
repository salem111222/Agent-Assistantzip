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
  Heart,
  Smile,
  Cat,
  Frown,
  Flame,
  Zap,
  MoreVertical,
  Plus,
  MessageSquare,
} from "lucide-react";
import {
  callGemini,
  shouldUseSearch,
  type ChatTurn,
  type Mood,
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
  clearMemory,
  createSession,
  deleteSession,
  getApiKey,
  getBnOnly,
  getCurrentSessionId,
  getLanguage,
  getMemory,
  getMood,
  getSession,
  getVoiceOn,
  listSessions,
  maskApiKey,
  saveSessionMessages,
  setApiKey as saveApiKey,
  setBnOnly as saveBnOnly,
  setCurrentSessionId,
  setLanguage as saveLanguage,
  setMood as saveMood,
  setVoiceOn as saveVoiceOn,
  type ChatSession,
  type Language,
} from "@/lib/storage";

type Status = "idle" | "listening" | "thinking" | "speaking";

type Message = ChatTurn & {
  id: string;
  sources?: { title: string; uri: string }[];
};

const langLabel: Record<Language, string> = {
  auto: "Auto detect",
  "bn-BD": "বাংলা (Bangla)",
  "en-US": "English",
};

type MoodMeta = {
  id: Mood;
  label: string;
  tagline: string;
  Icon: typeof Heart;
  hue: string; // tailwind-ish hue for accent ring
  gradient: string; // background gradient class for orb tint
};

const MOODS: MoodMeta[] = [
  {
    id: "friendly",
    label: "Friendly",
    tagline: "best friend energy",
    Icon: Smile,
    hue: "from-sky-400 to-violet-400",
    gradient:
      "radial-gradient(circle at 30% 30%, hsl(195 95% 70% / .9), transparent 45%), radial-gradient(circle at 70% 70%, hsl(268 90% 70% / .85), transparent 50%), radial-gradient(circle at 50% 50%, hsl(220 90% 60%), hsl(245 80% 25%) 80%)",
  },
  {
    id: "girlfriend",
    label: "Girlfriend",
    tagline: "shona, tumi kheyecho?",
    Icon: Heart,
    hue: "from-pink-400 to-rose-500",
    gradient:
      "radial-gradient(circle at 30% 30%, hsl(340 95% 78% / .9), transparent 45%), radial-gradient(circle at 70% 70%, hsl(310 90% 70% / .85), transparent 50%), radial-gradient(circle at 50% 50%, hsl(335 90% 60%), hsl(330 80% 25%) 80%)",
  },
  {
    id: "pookie",
    label: "Pookie",
    tagline: "uwu cutie mode",
    Icon: Cat,
    hue: "from-fuchsia-400 to-pink-300",
    gradient:
      "radial-gradient(circle at 30% 30%, hsl(295 100% 85% / .95), transparent 45%), radial-gradient(circle at 70% 70%, hsl(325 95% 80% / .85), transparent 50%), radial-gradient(circle at 50% 50%, hsl(295 90% 70%), hsl(310 80% 35%) 80%)",
  },
  {
    id: "rude",
    label: "Rude",
    tagline: "ugh, fine",
    Icon: Frown,
    hue: "from-amber-400 to-orange-500",
    gradient:
      "radial-gradient(circle at 30% 30%, hsl(35 95% 65% / .9), transparent 45%), radial-gradient(circle at 70% 70%, hsl(20 90% 55% / .85), transparent 50%), radial-gradient(circle at 50% 50%, hsl(25 90% 50%), hsl(15 60% 22%) 80%)",
  },
  {
    id: "extreme",
    label: "Extreme",
    tagline: "sigma savage roast",
    Icon: Zap,
    hue: "from-red-500 to-yellow-400",
    gradient:
      "radial-gradient(circle at 30% 30%, hsl(50 100% 65% / .95), transparent 45%), radial-gradient(circle at 70% 70%, hsl(0 90% 55% / .9), transparent 50%), radial-gradient(circle at 50% 50%, hsl(15 95% 50%), hsl(0 70% 18%) 80%)",
  },
  {
    id: "horny",
    label: "Horny",
    tagline: "naughty whisper mode",
    Icon: Flame,
    hue: "from-rose-500 to-purple-600",
    gradient:
      "radial-gradient(circle at 30% 30%, hsl(345 95% 70% / .95), transparent 45%), radial-gradient(circle at 70% 70%, hsl(280 90% 60% / .9), transparent 50%), radial-gradient(circle at 50% 50%, hsl(320 90% 50%), hsl(290 70% 18%) 80%)",
  },
];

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
    if (re.test(t)) return t;
  }
  return null;
}

export default function App() {
  const [apiKey, setApiKeyState] = useState<string>(() => getApiKey());
  const [language, setLanguageState] = useState<Language>(() => getLanguage());
  const [voiceOn, setVoiceOnState] = useState<boolean>(() => getVoiceOn());
  const [bnOnly, setBnOnlyState] = useState<boolean>(() => getBnOnly());
  const [mood, setMoodState] = useState<Mood>(() => getMood());

  const [sessionId, setSessionId] = useState<string>(() => {
    const id = getCurrentSessionId();
    if (id) return id;
    return createSession().id;
  });
  const [sessions, setSessions] = useState<ChatSession[]>(() => listSessions());
  const [messages, setMessages] = useState<Message[]>(() => {
    const id = getCurrentSessionId();
    const s = id ? getSession(id) : null;
    return (s?.messages ?? []).map((t) => ({ ...t, id: uid() }));
  });

  const [status, setStatus] = useState<Status>("idle");
  const [interim, setInterim] = useState("");
  const [input, setInput] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState<boolean>(() => !getApiKey());
  const [tempKey, setTempKey] = useState("");
  const [showKeyInput, setShowKeyInput] = useState<boolean>(() => !getApiKey());
  const [moodPickerOpen, setMoodPickerOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const listenSessionRef = useRef<{
    finalText: string;
    stopped: boolean;
  }>({ finalText: "", stopped: false });
  const scrollRef = useRef<HTMLDivElement | null>(null);

  const sttSupported = useMemo(() => isSpeechSupported(), []);
  const ttsSupported = useMemo(() => isTtsSupported(), []);
  const moodMeta = useMemo(
    () => MOODS.find((m) => m.id === mood) ?? MOODS[0],
    [mood],
  );

  useEffect(() => {
    saveSessionMessages(
      sessionId,
      messages.map(({ role, text }) => ({ role, text })),
    );
    setSessions(listSessions());
  }, [messages, sessionId]);

  useEffect(() => {
    scrollRef.current?.scrollTo({
      top: scrollRef.current.scrollHeight,
      behavior: "smooth",
    });
  }, [messages, interim, status]);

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
    return "bn-BD";
  }

  function changeMood(next: Mood) {
    setMoodState(next);
    saveMood(next);
    setMoodPickerOpen(false);
    cancelSpeech();
    if (status === "speaking") setStatus("idle");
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
      const res = await callGemini(apiKey, history, text, {
        useSearch,
        mood,
        bnOnly,
      });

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
    setError(null);
    setStatus("idle");
    cancelSpeech();
  }

  function handleNewChat() {
    cancelSpeech();
    setStatus("idle");
    setError(null);
    setInput("");
    setInterim("");
    const fresh = createSession();
    setSessionId(fresh.id);
    setMessages([]);
    setSessions(listSessions());
    setHistoryOpen(false);
  }

  function handleOpenSession(id: string) {
    if (id === sessionId) {
      setHistoryOpen(false);
      return;
    }
    cancelSpeech();
    setStatus("idle");
    setError(null);
    setInput("");
    setInterim("");
    const s = getSession(id);
    if (!s) return;
    setSessionId(id);
    setCurrentSessionId(id);
    setMessages(s.messages.map((t) => ({ ...t, id: uid() })));
    setHistoryOpen(false);
  }

  function handleDeleteSession(id: string) {
    deleteSession(id);
    const remaining = listSessions();
    if (id === sessionId) {
      if (remaining.length > 0) {
        const next = remaining[0];
        setSessionId(next.id);
        setCurrentSessionId(next.id);
        setMessages(next.messages.map((t) => ({ ...t, id: uid() })));
      } else {
        const fresh = createSession();
        setSessionId(fresh.id);
        setMessages([]);
      }
    }
    setSessions(listSessions());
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
    setShowKeyInput(false);
    setError(null);
  }

  function openSettings() {
    setTempKey("");
    setShowKeyInput(!apiKey);
    setSettingsOpen(true);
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
    idle: "Tap the orb or type — I'm here",
    listening: "Listening… তোমার কথা শুনছি",
    thinking: "Thinking… একটু ভাবতে দাও",
    speaking: "Speaking… বলছি",
  };

  const MoodIcon = moodMeta.Icon;

  const isExtreme = mood === "extreme";

  return (
    <div
      className={`relative min-h-dvh w-full overflow-hidden ${isExtreme ? "theme-extreme" : ""}`}
    >
      <div className="starfield" aria-hidden />
      {isExtreme ? <div className="extreme-overlay" aria-hidden /> : null}

      {/* Top bar */}
      <header className="relative z-10 flex items-center justify-between gap-2 px-3 sm:px-8 pt-4 sm:pt-5 pb-2">
        <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
          <div className="relative h-9 w-9 sm:h-10 sm:w-10 rounded-full glass glow-primary flex items-center justify-center shrink-0">
            <Sparkles className="h-4.5 w-4.5 sm:h-5 sm:w-5 text-white/90" />
          </div>
          <div className="leading-tight min-w-0">
            <div className="font-display font-bold tracking-wider text-lg sm:text-xl text-gradient">
              LUNOX
            </div>
            <div className="text-[10px] sm:text-[11px] uppercase tracking-[0.18em] text-muted-foreground truncate">
              by REDOM
            </div>
          </div>
        </div>
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <button
            onClick={() => setMoodPickerOpen(true)}
            className={`h-9 sm:h-10 px-2.5 sm:px-3 rounded-full glass hover:bg-white/10 transition flex items-center gap-1 sm:gap-1.5 text-[11px] sm:text-xs font-medium bg-gradient-to-r ${moodMeta.hue} text-white shadow-md`}
            title="Change mood"
          >
            <MoodIcon className="h-3.5 w-3.5" />
            <span className="hidden xs:inline sm:inline">{moodMeta.label}</span>
          </button>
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
            onClick={openSettings}
            className="h-10 w-10 rounded-full glass hover:bg-white/5 transition flex items-center justify-center text-foreground/80"
            title="Settings"
            aria-label="Open settings"
          >
            <Settings className="h-4.5 w-4.5" />
          </button>
          <button
            onClick={() => setHistoryOpen(true)}
            className="h-10 w-10 rounded-full glass hover:bg-white/5 transition flex items-center justify-center text-foreground/80"
            title="Chats"
            aria-label="Open chat history"
          >
            <MoreVertical className="h-4.5 w-4.5" />
          </button>
        </div>
      </header>

      {/* Live HUD: date / time / temperature */}
      <LiveHUD />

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
            style={{ background: moodMeta.gradient }}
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
                <span className="orb-name font-display font-extrabold tracking-[0.22em] text-white text-2xl sm:text-3xl drop-shadow-[0_2px_18px_rgba(255,255,255,0.45)] select-none">
                  LUNOX
                </span>
              )}
            </span>
          </button>
        </div>

        {/* Mood tagline */}
        <div className="mt-4 inline-flex items-center gap-1.5 text-xs px-3 py-1 rounded-full glass text-foreground/80">
          <MoodIcon className="h-3 w-3" />
          <span className="lowercase tracking-wide">{moodMeta.tagline}</span>
        </div>

        {/* Status / interim */}
        <div className="mt-5 min-h-[2.25rem] text-center px-4">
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
          className="mt-6 w-full max-h-[44vh] overflow-y-auto scrollbar-thin space-y-3 pr-1"
        >
          {messages.length === 0 && status === "idle" && !interim ? (
            <EmptyState mood={mood} onSuggest={(t) => void handleUserMessage(t)} />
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
          <div className="mt-2 flex items-center justify-between text-[11px] text-muted-foreground/80 px-1 gap-2">
            <button
              onClick={handleClearChat}
              className="inline-flex items-center gap-1.5 hover:text-foreground transition"
            >
              <Trash2 className="h-3 w-3" /> Clear chat
            </button>
            <button
              onClick={() => setMoodPickerOpen(true)}
              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-gradient-to-r ${moodMeta.hue} text-white font-medium shadow-md hover:brightness-110 transition`}
              title="Change mood"
            >
              <MoodIcon className="h-3 w-3" /> Mood Change
            </button>
            <div className="flex items-center gap-1.5">
              <Brain className="h-3 w-3" />
              <span>{getMemory().facts.length} memories</span>
            </div>
          </div>
        </div>
      </div>

      {/* Chat history panel */}
      {historyOpen ? (
        <div
          className="fixed inset-0 z-30 flex justify-end bg-black/60 backdrop-blur-sm fade-in"
          onClick={() => setHistoryOpen(false)}
        >
          <div
            className="w-full max-w-sm h-full glass rounded-l-2xl p-4 sm:p-5 flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2">
                <MessageSquare className="h-4 w-4 text-primary" />
                <h2 className="font-display text-lg font-semibold">Chats</h2>
              </div>
              <button
                onClick={() => setHistoryOpen(false)}
                className="h-8 w-8 rounded-full hover:bg-white/10 transition flex items-center justify-center text-muted-foreground"
                aria-label="Close history"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <button
              onClick={handleNewChat}
              className="w-full h-10 rounded-xl bg-primary hover:brightness-110 transition text-primary-foreground font-medium inline-flex items-center justify-center gap-2 mb-3"
            >
              <Plus className="h-4 w-4" /> New chat
            </button>

            <div className="flex-1 overflow-y-auto scrollbar-thin -mx-1 px-1">
              {sessions.length === 0 ? (
                <div className="text-center text-xs text-muted-foreground py-8">
                  No saved chats yet.
                </div>
              ) : (
                <ul className="space-y-1.5">
                  {sessions.map((s) => {
                    const active = s.id === sessionId;
                    const dateStr = new Date(s.updatedAt).toLocaleDateString(
                      undefined,
                      { day: "numeric", month: "short" },
                    );
                    return (
                      <li key={s.id}>
                        <div
                          className={`group flex items-center gap-2 rounded-xl px-3 py-2.5 transition border ${
                            active
                              ? "bg-primary/15 border-primary/40"
                              : "bg-white/5 border-white/10 hover:bg-white/10"
                          }`}
                        >
                          <button
                            onClick={() => handleOpenSession(s.id)}
                            className="flex-1 min-w-0 text-left"
                          >
                            <div className="text-sm font-medium text-foreground truncate bangla">
                              {s.title || "New chat"}
                            </div>
                            <div className="text-[11px] text-muted-foreground mt-0.5 flex items-center gap-1.5">
                              <span>{s.messages.length} messages</span>
                              <span className="opacity-50">•</span>
                              <span>{dateStr}</span>
                            </div>
                          </button>
                          <button
                            onClick={() => {
                              if (
                                confirm(
                                  `Delete "${s.title || "this chat"}"? This can't be undone.`,
                                )
                              ) {
                                handleDeleteSession(s.id);
                              }
                            }}
                            className="h-7 w-7 shrink-0 rounded-lg hover:bg-destructive/20 transition flex items-center justify-center text-muted-foreground hover:text-destructive opacity-0 group-hover:opacity-100 focus:opacity-100"
                            aria-label="Delete chat"
                            title="Delete chat"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            <p className="text-[11px] text-muted-foreground mt-3 leading-relaxed">
              Chats stored only in your browser. Up to 50 saved.
            </p>
          </div>
        </div>
      ) : null}

      {/* Mood picker */}
      {moodPickerOpen ? (
        <div
          className="fixed inset-0 z-30 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm fade-in"
          onClick={() => setMoodPickerOpen(false)}
        >
          <div
            className="w-full max-w-lg glass rounded-2xl p-6 relative"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              className="absolute top-3 right-3 h-8 w-8 rounded-full hover:bg-white/10 transition flex items-center justify-center text-muted-foreground"
              onClick={() => setMoodPickerOpen(false)}
              aria-label="Close mood picker"
            >
              <X className="h-4 w-4" />
            </button>
            <h2 className="font-display text-lg font-semibold mb-1">
              Pick LUNOX's mood
            </h2>
            <p className="text-xs text-muted-foreground mb-5">
              I'll change my whole vibe based on what you choose.
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              {MOODS.map((m) => {
                const Icon = m.Icon;
                const active = m.id === mood;
                return (
                  <button
                    key={m.id}
                    onClick={() => changeMood(m.id)}
                    className={`relative text-left rounded-xl p-3 transition border ${
                      active
                        ? "border-white/50 bg-white/10 ring-2 ring-white/30"
                        : "border-white/10 bg-white/5 hover:bg-white/10"
                    }`}
                  >
                    <div
                      className={`h-8 w-8 rounded-full mb-2 bg-gradient-to-br ${m.hue} flex items-center justify-center shadow`}
                    >
                      <Icon className="h-4 w-4 text-white" />
                    </div>
                    <div className="text-sm font-semibold text-foreground">
                      {m.label}
                    </div>
                    <div className="text-[11px] text-muted-foreground mt-0.5">
                      {m.tagline}
                    </div>
                  </button>
                );
              })}
            </div>
            <p className="text-[11px] text-muted-foreground mt-4 leading-relaxed">
              Note: Google's safety filter may still tone down the spiciest stuff
              in <span className="font-semibold">Extreme</span> and{" "}
              <span className="font-semibold">Horny</span> modes — I push as hard
              as I can but some things get blocked at their end.
            </p>
          </div>
        </div>
      ) : null}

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

            <label className="text-xs font-medium text-foreground/80 mb-1.5 flex items-center gap-1.5">
              <KeyRound className="h-3.5 w-3.5" /> Gemini API Key
            </label>

            {apiKey && !showKeyInput ? (
              <div className="flex items-center justify-between gap-2 bg-emerald-500/10 border border-emerald-400/30 rounded-lg px-3 py-2.5">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="h-2 w-2 rounded-full bg-emerald-400 shrink-0" />
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-emerald-200">
                      Saved ✓
                    </div>
                    <div className="text-[11px] text-emerald-200/70 font-mono truncate">
                      {maskApiKey(apiKey)}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowKeyInput(true)}
                  className="text-[11px] px-2.5 py-1 rounded-md bg-white/10 hover:bg-white/15 transition text-foreground/90 shrink-0"
                >
                  Replace
                </button>
              </div>
            ) : (
              <>
                <input
                  type="password"
                  value={tempKey}
                  onChange={(e) => setTempKey(e.target.value)}
                  placeholder={apiKey ? "Paste new key to replace…" : "AIza…"}
                  className="w-full bg-input border border-border rounded-lg px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-primary/50 transition"
                  autoFocus
                />
                {apiKey ? (
                  <button
                    type="button"
                    onClick={() => {
                      setShowKeyInput(false);
                      setTempKey("");
                    }}
                    className="text-[11px] text-muted-foreground mt-1.5 hover:text-foreground transition"
                  >
                    Cancel — keep current key
                  </button>
                ) : null}
              </>
            )}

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
              . Stored only in your browser — won't be asked again.
            </p>

            <label className="text-xs font-medium text-foreground/80 mt-5 mb-1.5 flex items-center gap-1.5">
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
                  {langLabel[l]}
                </button>
              ))}
            </div>

            <label className="mt-5 flex items-center justify-between cursor-pointer">
              <span className="text-xs font-medium text-foreground/80 flex items-center gap-1.5">
                <Volume2 className="h-3.5 w-3.5" /> Speak responses out loud (female voice)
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

            <label className="mt-3 flex items-center justify-between cursor-pointer">
              <span className="text-xs font-medium text-foreground/80 flex flex-col">
                <span className="flex items-center gap-1.5">
                  <Globe className="h-3.5 w-3.5" /> শুধু বাংলায় উত্তর দাও (Bangla only)
                </span>
                <span className="text-[10px] text-muted-foreground mt-0.5 ml-5">
                  English/Banglish লিখলেও বাংলা অক্ষরে reply দেবে
                </span>
              </span>
              <span
                className={`relative inline-flex h-5 w-9 items-center rounded-full transition shrink-0 ${
                  bnOnly ? "bg-primary" : "bg-white/15"
                }`}
                onClick={() => {
                  const next = !bnOnly;
                  setBnOnlyState(next);
                  saveBnOnly(next);
                }}
              >
                <span
                  className={`inline-block h-4 w-4 transform rounded-full bg-white transition ${
                    bnOnly ? "translate-x-4" : "translate-x-0.5"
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

const MOOD_SUGGESTIONS: Record<Mood, string[]> = {
  friendly: [
    "Hi LUNOX, tumi kemon acho?",
    "আজ amake ektu motivate koro",
    "Help me plan my day",
    "Recommend a movie tonight",
  ],
  girlfriend: [
    "Jaan, ami onek tired aaj",
    "Tumi amake miss koro?",
    "Goodnight bolo amake",
    "Ami ki khabo bolo to",
  ],
  pookie: [
    "Heyyy pookie 🥺",
    "Tell me something cute",
    "Aww ami sad ektu",
    "Sing me a happy line",
  ],
  rude: [
    "Bolo to ki kortesi ami life e",
    "Roast my Monday",
    "Why am I like this",
    "Ami kemon manush?",
  ],
  extreme: [
    "Roast me hard",
    "Amar ekta gali dao",
    "I made a stupid decision today",
    "Brutal honesty please",
  ],
  horny: [
    "Tumi ki korcho ekhon",
    "Whisper something",
    "Tease me a little",
    "Tell me I'm cute",
  ],
};

function LiveHUD() {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);

  const dateStr = now.toLocaleDateString(undefined, {
    weekday: "short",
    day: "numeric",
    month: "short",
  });
  const timeStr = now.toLocaleTimeString(undefined, {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: true,
  });
  const seconds = now.getSeconds();

  return (
    <div className="relative z-10 px-3 sm:px-8 -mt-1">
      <div className="mx-auto max-w-3xl flex items-center justify-center sm:justify-end gap-1.5 sm:gap-2 flex-wrap">
        <div className="hud-chip">
          <span className="hud-dot bg-sky-400" />
          <span className="hud-label">DATE</span>
          <span className="hud-value">{dateStr}</span>
        </div>
        <div className="hud-chip">
          <span
            className="hud-dot bg-emerald-400"
            style={{ opacity: seconds % 2 === 0 ? 1 : 0.35 }}
          />
          <span className="hud-label">TIME</span>
          <span className="hud-value font-mono tracking-wider tabular-nums">
            {timeStr}
          </span>
        </div>
      </div>
    </div>
  );
}

function EmptyState({
  mood,
  onSuggest,
}: {
  mood: Mood;
  onSuggest: (t: string) => void;
}) {
  const suggestions = MOOD_SUGGESTIONS[mood];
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
