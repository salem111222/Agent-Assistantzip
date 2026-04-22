import type { ChatTurn, Mood } from "./gemini";

const KEYS = {
  apiKey: "lunox.apiKey",
  language: "lunox.language",
  voiceOn: "lunox.voiceOn",
  history: "lunox.history",
  memory: "lunox.memory",
  mood: "lunox.mood",
};

export type Language = "auto" | "bn-BD" | "en-US";

export function getApiKey(): string {
  return localStorage.getItem(KEYS.apiKey) ?? "";
}
export function setApiKey(key: string) {
  localStorage.setItem(KEYS.apiKey, key.trim());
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
  localStorage.removeItem(KEYS.history);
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
  localStorage.removeItem(KEYS.memory);
}
