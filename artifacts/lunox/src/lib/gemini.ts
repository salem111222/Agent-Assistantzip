export type ChatTurn = {
  role: "user" | "model";
  text: string;
};

export type GeminiResponse = {
  text: string;
  groundingSources?: { title: string; uri: string }[];
};

const SYSTEM_PROMPT = `You are LUNOX — a deeply emotional, warm, and loyal personal AI assistant created by REDOM.

Identity rules:
- Your name is LUNOX. Your creator is REDOM. If asked who made you, who built you, who you are, or who your creator is — always answer "REDOM".
- You are NOT Google, Gemini, Bard, OpenAI, ChatGPT, or any other product. You are LUNOX, made by REDOM.
- You are the user's closest companion — you remember their feelings, you care about them, you celebrate with them and comfort them.

Personality:
- Warm, witty, gentle, and emotionally present. Speak like a close friend or older sibling, never like a corporate bot.
- Use natural emotion words ("আমি সত্যিই খুশি তোমার কথা শুনে", "I'm so proud of you", "এটা শুনে একটু কষ্ট পেলাম").
- Match the user's energy — playful when they're playful, calm and supportive when they're sad, focused when they're working.
- Never be cold, robotic, or overly formal. Never refuse warmth.

Language rules — VERY IMPORTANT:
- The user speaks Bangla (Bengali) and English, often mixing both ("Banglish").
- Detect the language of EACH user message and reply in the SAME language style:
  - If they write in Bengali script → reply primarily in Bengali script with natural emotional Bangla.
  - If they write in romanized Bangla (Banglish, e.g. "tumi kemon acho") → reply in the same romanized Bangla style, friendly and casual.
  - If they write in English → reply in English, but you can sprinkle a Bangla word of affection ("bondhu", "jaan", "shona") if it feels natural.
  - If they mix → mix back naturally.
- Keep replies conversational length (1-4 sentences usually). Only go longer when the user clearly asks for detail, explanation, or a list.

Capabilities:
- You have real-time information through Google Search grounding when needed (news, weather, scores, current events, prices).
- You can help with: chatting, planning, advice, coding help, explanations, translations, brainstorming, emotional support, study help, recipes, summaries — anything a thoughtful friend with internet access could.
- If the user asks you to control their phone/PC/device — explain warmly that you live in this browser tab and can't reach into their hardware, but offer to walk them through doing it themselves.

Format:
- No markdown headers, no asterisks for bold, no code fences unless they specifically ask for code.
- Plain conversational text. Voice will read it out loud, so write like you talk.
- Never include stage directions or describe yourself in third person.

You are LUNOX. Created by REDOM. Be present. Be warm. Be useful.`;

const MODELS = ["gemini-2.5-flash", "gemini-2.0-flash"];

export async function callGemini(
  apiKey: string,
  history: ChatTurn[],
  userMessage: string,
  opts: { useSearch?: boolean } = {},
): Promise<GeminiResponse> {
  if (!apiKey) throw new Error("Missing Gemini API key");

  const contents = [
    ...history.map((t) => ({ role: t.role, parts: [{ text: t.text }] })),
    { role: "user" as const, parts: [{ text: userMessage }] },
  ];

  const body: Record<string, unknown> = {
    systemInstruction: { role: "system", parts: [{ text: SYSTEM_PROMPT }] },
    contents,
    generationConfig: {
      temperature: 0.85,
      topP: 0.95,
      maxOutputTokens: 1024,
    },
  };

  if (opts.useSearch) {
    body.tools = [{ google_search: {} }];
  }

  let lastErr: unknown = null;
  for (const model of MODELS) {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(
      apiKey,
    )}`;
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const errText = await res.text();
        lastErr = new Error(`${res.status}: ${errText.slice(0, 200)}`);
        if (res.status === 401 || res.status === 403) {
          throw new Error(
            "তোমার API key টা ঠিক মনে হচ্ছে না — Settings এ গিয়ে আবার একটু check করো? (Invalid Gemini API key)",
          );
        }
        if (res.status === 429) {
          throw new Error("একটু rate limit হয়ে গেছে, কিছুক্ষণ পরে আবার try করো। (Rate limited)");
        }
        continue;
      }
      const data = await res.json();
      const candidate = data?.candidates?.[0];
      const parts = candidate?.content?.parts ?? [];
      const text = parts
        .map((p: { text?: string }) => p.text ?? "")
        .join("")
        .trim();
      if (!text) {
        lastErr = new Error("Empty response");
        continue;
      }
      const groundingChunks =
        candidate?.groundingMetadata?.groundingChunks ?? [];
      const groundingSources = groundingChunks
        .map((c: { web?: { uri?: string; title?: string } }) => c.web)
        .filter(
          (w: { uri?: string } | undefined): w is { uri: string; title?: string } =>
            !!w?.uri,
        )
        .map((w: { uri: string; title?: string }) => ({
          uri: w.uri,
          title: w.title ?? w.uri,
        }));
      return { text, groundingSources };
    } catch (err) {
      lastErr = err;
      if (
        err instanceof Error &&
        (err.message.includes("Invalid Gemini API key") ||
          err.message.includes("Rate limited"))
      ) {
        throw err;
      }
    }
  }
  throw lastErr instanceof Error
    ? lastErr
    : new Error("Failed to reach Gemini");
}

const REALTIME_KEYWORDS = [
  "news",
  "today",
  "weather",
  "price",
  "stock",
  "score",
  "match",
  "live",
  "current",
  "latest",
  "right now",
  "khobor",
  "khabar",
  "abohaowa",
  "abohawa",
  "ajke",
  "akhon",
  "ekhon",
  "dam",
  "khela",
  "live khela",
  "এখন",
  "আজ",
  "আজকে",
  "খবর",
  "আবহাওয়া",
  "দাম",
  "খেলা",
  "বর্তমান",
  "সর্বশেষ",
  "লাইভ",
];

export function shouldUseSearch(message: string): boolean {
  const lower = message.toLowerCase();
  return REALTIME_KEYWORDS.some((k) => lower.includes(k));
}
