/* Web Speech API helpers — recognition + synthesis (female voice preferred) */

type SpeechRecognitionResultLike = {
  isFinal: boolean;
  0: { transcript: string };
};

type SpeechRecognitionEventLike = {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
};

export type SpeechRecognitionLike = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onresult: ((e: SpeechRecognitionEventLike) => void) | null;
  onerror: ((e: { error?: string }) => void) | null;
  onend: (() => void) | null;
  onstart: (() => void) | null;
};

export function getSpeechRecognition(): SpeechRecognitionLike | null {
  const w = window as unknown as {
    SpeechRecognition?: new () => SpeechRecognitionLike;
    webkitSpeechRecognition?: new () => SpeechRecognitionLike;
  };
  const Ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
  if (!Ctor) return null;
  return new Ctor();
}

export function isSpeechSupported(): boolean {
  return !!getSpeechRecognition();
}

export function isTtsSupported(): boolean {
  return typeof window !== "undefined" && "speechSynthesis" in window;
}

export function detectLangForTts(text: string): string {
  return /[\u0980-\u09FF]/.test(text) ? "bn-BD" : "en-US";
}

let voicesCache: SpeechSynthesisVoice[] = [];

function loadVoices(): Promise<SpeechSynthesisVoice[]> {
  return new Promise((resolve) => {
    if (!isTtsSupported()) return resolve([]);
    const existing = window.speechSynthesis.getVoices();
    if (existing && existing.length) {
      voicesCache = existing;
      return resolve(existing);
    }
    const handler = () => {
      voicesCache = window.speechSynthesis.getVoices();
      window.speechSynthesis.removeEventListener("voiceschanged", handler);
      resolve(voicesCache);
    };
    window.speechSynthesis.addEventListener("voiceschanged", handler);
    setTimeout(() => resolve(window.speechSynthesis.getVoices()), 800);
  });
}

const FEMALE_NAME_HINTS = [
  "female",
  "woman",
  "girl",
  "samantha",
  "victoria",
  "karen",
  "tessa",
  "fiona",
  "moira",
  "veena",
  "rishi", // some male, filtered below
  "zira",
  "hazel",
  "susan",
  "sara",
  "ava",
  "allison",
  "kate",
  "serena",
  "joanna",
  "amy",
  "emma",
  "salli",
  "ivy",
  "kendra",
  "kimberly",
  "nicole",
  "raveena",
  "aditi",
  "shreya",
  "google हिन्दी",
  "google bangla",
  "google বাংলা",
  "google us english",
  "google uk english female",
  "microsoft zira",
  "microsoft hazel",
  "microsoft eva",
  "microsoft heera",
  "microsoft kalpana",
];
const MALE_HINTS = ["male", "man", "boy", "david", "mark", "george", "daniel", "alex", "fred", "ravi", "rishi", "guy", "matthew", "joey"];

function isLikelyFemale(v: SpeechSynthesisVoice): boolean {
  const name = (v.name || "").toLowerCase();
  if (MALE_HINTS.some((h) => name.includes(h)) && !FEMALE_NAME_HINTS.some((h) => name.includes(h))) {
    return false;
  }
  return FEMALE_NAME_HINTS.some((h) => name.includes(h));
}

function pickVoice(lang: string, voices: SpeechSynthesisVoice[]) {
  const langLower = lang.toLowerCase();
  const prefix = langLower.split("-")[0];

  const exactLang = voices.filter((v) => v.lang?.toLowerCase() === langLower);
  const prefixLang = voices.filter((v) =>
    v.lang?.toLowerCase().startsWith(prefix),
  );

  // Prefer female voice in exact lang, then prefix lang, then any female.
  return (
    exactLang.find(isLikelyFemale) ||
    prefixLang.find(isLikelyFemale) ||
    voices.find(isLikelyFemale) ||
    exactLang[0] ||
    prefixLang[0] ||
    voices[0]
  );
}

export async function speak(
  text: string,
  opts: { lang?: string; onEnd?: () => void; onStart?: () => void } = {},
): Promise<void> {
  if (!isTtsSupported() || !text.trim()) {
    opts.onEnd?.();
    return;
  }
  const synth = window.speechSynthesis;
  synth.cancel();
  const voices = voicesCache.length ? voicesCache : await loadVoices();
  const lang = opts.lang ?? detectLangForTts(text);
  const utter = new SpeechSynthesisUtterance(text);
  utter.lang = lang;
  const voice = pickVoice(lang, voices);
  if (voice) utter.voice = voice;
  utter.rate = 1.0;
  utter.pitch = 1.25; // slightly higher → more feminine
  utter.volume = 1.0;
  utter.onstart = () => opts.onStart?.();
  utter.onend = () => opts.onEnd?.();
  utter.onerror = () => opts.onEnd?.();
  synth.speak(utter);
}

export function cancelSpeech() {
  if (isTtsSupported()) window.speechSynthesis.cancel();
}
