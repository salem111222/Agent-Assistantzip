/* Web Speech API helpers — recognition + synthesis */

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
  // If any Bengali script char present → bn-BD, else en-US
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

function pickVoice(lang: string, voices: SpeechSynthesisVoice[]) {
  const exact = voices.find((v) => v.lang?.toLowerCase() === lang.toLowerCase());
  if (exact) return exact;
  const prefix = lang.split("-")[0];
  const partial = voices.find((v) => v.lang?.toLowerCase().startsWith(prefix.toLowerCase()));
  if (partial) return partial;
  return voices[0];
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
  utter.pitch = 1.05;
  utter.volume = 1.0;
  utter.onstart = () => opts.onStart?.();
  utter.onend = () => opts.onEnd?.();
  utter.onerror = () => opts.onEnd?.();
  synth.speak(utter);
}

export function cancelSpeech() {
  if (isTtsSupported()) window.speechSynthesis.cancel();
}
