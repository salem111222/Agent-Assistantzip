import type { ChatTurn, Mood } from "./gemini";

const KEYS = {
  apiKey: "lunox.apiKey",
  language: "lunox.language",
  voiceOn: "lunox.voiceOn",
  history: "lunox.history",
  memory: "lunox.memory",
  mood: "lunox.mood",
  sessions: "lunox.sessions",
  bnOnly: "lunox.bnOnly",
};

export type Language = "auto" | "bn-BD" | "en-US";

function safeGet(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    try {
      return sessionStorage.getItem(key);
    } catch {
      return null;
    }
  }
}
function safeSet(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // ignore
  }
  try {
    sessionStorage.setItem(key, value);
  } catch {
    // ignore
  }
}
function safeRemove(key: string) {
  try {
    localStorage.removeItem(key);
  } catch {
    // ignore
  }
  try {
    sessionStorage.removeItem(key);
  } catch {
    // ignore
  }
}

export function getApiKey(): string {
  // Prefer localStorage, fallback to sessionStorage
  const ls = safeGet(KEYS.apiKey);
  if (ls) return ls;
  try {
    return sessionStorage.getItem(KEYS.apiKey) ?? "";
  } catch {
    return "";
  }
}
export function setApiKey(key: string) {
  safeSet(KEYS.apiKey, key.trim());
}
export function maskApiKey(key: string): string {
  if (!key) return "";
  if (key.length <= 10) return "••••" + key.slice(-3);
  return key.slice(0, 4) + "••••••••" + key.slice(-4);
}

export function getLanguage(): Language {
  return (localStorage.getItem(KEYS.language) as Language) || "auto";
}
export function setLanguage(lang: Language) {
  localStorage.setItem(KEYS.language, lang);
}

export function getVoiceOn(): boolean {
  const v = localStorage.getItem(KEYS.voiceOn);
  return v === null ? true : v === "true";
}
export function setVoiceOn(on: boolean) {
  localStorage.setItem(KEYS.voiceOn, String(on));
}

export function getBnOnly(): boolean {
  const v = localStorage.getItem(KEYS.bnOnly);
  return v === "true";
}
export function setBnOnly(on: boolean) {
  localStorage.setItem(KEYS.bnOnly, String(on));
}

const VALID_MOODS: Mood[] = [
  "friendly",
  "girlfriend",
  "pookie",
  "rude",
  "extreme",
  "horny",
];
export function getMood(): Mood {
  const m = localStorage.getItem(KEYS.mood) as Mood | null;
  return m && VALID_MOODS.includes(m) ? m : "friendly";
}
export function setMood(m: Mood) {
  localStorage.setItem(KEYS.mood, m);
}

export function getHistory(): ChatTurn[] {
  try {
    const raw = localStorage.getItem(KEYS.history);
    if (!raw) return [];
    const arr = JSON.parse(raw);
    if (!Array.isArray(arr)) return [];
    return arr.filter(
      (t): t is ChatTurn =>
        t && (t.role === "user" || t.role === "model") && typeof t.text === "string",
    );
  } catch {
    return [];
  }
}
export function setHistory(history: ChatTurn[]) {
  const trimmed = history.slice(-60);
  localStorage.setItem(KEYS.history, JSON.stringify(trimmed));
}
export function clearHistory() {
  safeRemove(KEYS.history);
}

// ---------- Chat sessions (multi-chat history) ----------

export type ChatSession = {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  messages: ChatTurn[];
};

type SessionsStore = {
  currentId: string | null;
  sessions: ChatSession[];
};

const MAX_SESSIONS = 50;

function newId(): string {
  return (
    Date.now().toString(36) + Math.random().toString(36).slice(2, 8)
  );
}

function readStore(): SessionsStore {
  try {
    const raw = localStorage.getItem(KEYS.sessions);
    if (!raw) return { currentId: null, sessions: [] };
    const parsed = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.sessions)) {
      return { currentId: null, sessions: [] };
    }
    const sessions: ChatSession[] = parsed.sessions
      .filter(
        (s: unknown): s is ChatSession =>
          !!s &&
          typeof (s as ChatSession).id === "string" &&
          Array.isArray((s as ChatSession).messages),
      )
      .map((s: ChatSession) => ({
        id: s.id,
        title: typeof s.title === "string" ? s.title : "New chat",
        createdAt: typeof s.createdAt === "number" ? s.createdAt : Date.now(),
        updatedAt: typeof s.updatedAt === "number" ? s.updatedAt : Date.now(),
        messages: Array.isArray(s.messages)
          ? s.messages.filter(
              (t): t is ChatTurn =>
                !!t &&
                (t.role === "user" || t.role === "model") &&
                typeof t.text === "string",
            )
          : [],
      }));
    return {
      currentId: typeof parsed.currentId === "string" ? parsed.currentId : null,
      sessions,
    };
  } catch {
    return { currentId: null, sessions: [] };
  }
}

function writeStore(store: SessionsStore) {
  try {
    const trimmedSessions = store.sessions
      .slice()
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, MAX_SESSIONS)
      .map((s) => ({ ...s, messages: s.messages.slice(-60) }));
    localStorage.setItem(
      KEYS.sessions,
      JSON.stringify({ currentId: store.currentId, sessions: trimmedSessions }),
    );
  } catch {
    // ignore
  }
}

function ensureMigrated(store: SessionsStore): SessionsStore {
  if (store.sessions.length > 0) return store;
  const legacy = getHistory();
  if (legacy.length === 0) return store;
  const id = newId();
  const session: ChatSession = {
    id,
    title: titleFromMessages(legacy),
    createdAt: Date.now(),
    updatedAt: Date.now(),
    messages: legacy,
  };
  const next: SessionsStore = { currentId: id, sessions: [session] };
  writeStore(next);
  return next;
}

function titleFromMessages(messages: ChatTurn[]): string {
  const firstUser = messages.find((m) => m.role === "user");
  if (!firstUser) return "New chat";
  const t = firstUser.text.trim().replace(/\s+/g, " ");
  return t.length > 48 ? t.slice(0, 48) + "…" : t || "New chat";
}

export function listSessions(): ChatSession[] {
  const store = ensureMigrated(readStore());
  return store.sessions
    .slice()
    .sort((a, b) => b.updatedAt - a.updatedAt);
}

export function getCurrentSessionId(): string | null {
  const store = ensureMigrated(readStore());
  if (store.currentId && store.sessions.some((s) => s.id === store.currentId)) {
    return store.currentId;
  }
  return store.sessions[0]?.id ?? null;
}

export function setCurrentSessionId(id: string | null) {
  const store = readStore();
  store.currentId = id;
  writeStore(store);
}

export function getSession(id: string): ChatSession | null {
  const store = readStore();
  return store.sessions.find((s) => s.id === id) ?? null;
}

export function createSession(): ChatSession {
  const store = readStore();
  const session: ChatSession = {
    id: newId(),
    title: "New chat",
    createdAt: Date.now(),
    updatedAt: Date.now(),
    messages: [],
  };
  store.sessions.unshift(session);
  store.currentId = session.id;
  writeStore(store);
  return session;
}

export function saveSessionMessages(id: string, messages: ChatTurn[]) {
  const store = readStore();
  let session = store.sessions.find((s) => s.id === id);
  if (!session) {
    session = {
      id,
      title: titleFromMessages(messages),
      createdAt: Date.now(),
      updatedAt: Date.now(),
      messages,
    };
    store.sessions.unshift(session);
  } else {
    session.messages = messages;
    session.updatedAt = Date.now();
    if (
      (session.title === "New chat" || !session.title) &&
      messages.some((m) => m.role === "user")
    ) {
      session.title = titleFromMessages(messages);
    }
  }
  store.currentId = id;
  writeStore(store);
}

export function renameSession(id: string, title: string) {
  const store = readStore();
  const session = store.sessions.find((s) => s.id === id);
  if (!session) return;
  session.title = title.trim() || "New chat";
  writeStore(store);
}

export function deleteSession(id: string) {
  const store = readStore();
  store.sessions = store.sessions.filter((s) => s.id !== id);
  if (store.currentId === id) {
    store.currentId = store.sessions[0]?.id ?? null;
  }
  writeStore(store);
}

export function clearAllSessions() {
  writeStore({ currentId: null, sessions: [] });
}

export type Memory = {
  facts: string[];
};
export function getMemory(): Memory {
  try {
    const raw = localStorage.getItem(KEYS.memory);
    if (!raw) return { facts: [] };
    const m = JSON.parse(raw);
    return { facts: Array.isArray(m?.facts) ? m.facts.slice(0, 30) : [] };
  } catch {
    return { facts: [] };
  }
}
export function setMemory(memory: Memory) {
  localStorage.setItem(KEYS.memory, JSON.stringify(memory));
}
export function addMemoryFact(fact: string) {
  const m = getMemory();
  if (!m.facts.includes(fact)) {
    m.facts.unshift(fact);
    if (m.facts.length > 30) m.facts.length = 30;
    setMemory(m);
  }
}
export function clearMemory() {
  safeRemove(KEYS.memory);
}
