export type WeatherInfo = {
  tempC: number;
  code: number;
  city?: string;
};

const CACHE_KEY = "lunox.weather.v1";
const CACHE_TTL_MS = 15 * 60 * 1000;

type Cached = { at: number; data: WeatherInfo };

function readCache(): WeatherInfo | null {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const c = JSON.parse(raw) as Cached;
    if (Date.now() - c.at < CACHE_TTL_MS) return c.data;
  } catch {
    /* ignore */
  }
  return null;
}

function writeCache(data: WeatherInfo) {
  try {
    localStorage.setItem(
      CACHE_KEY,
      JSON.stringify({ at: Date.now(), data } satisfies Cached),
    );
  } catch {
    /* ignore */
  }
}

function getPosition(): Promise<GeolocationPosition> {
  return new Promise((resolve, reject) => {
    if (!("geolocation" in navigator)) {
      reject(new Error("no-geo"));
      return;
    }
    navigator.geolocation.getCurrentPosition(resolve, reject, {
      maximumAge: 10 * 60 * 1000,
      timeout: 6000,
      enableHighAccuracy: false,
    });
  });
}

export async function fetchWeather(): Promise<WeatherInfo | null> {
  const cached = readCache();
  if (cached) return cached;

  let lat: number;
  let lon: number;
  try {
    const pos = await getPosition();
    lat = pos.coords.latitude;
    lon = pos.coords.longitude;
  } catch {
    // Fallback to IP-based location (no key needed)
    try {
      const ipRes = await fetch("https://ipapi.co/json/");
      if (!ipRes.ok) return null;
      const ipData = await ipRes.json();
      lat = ipData.latitude;
      lon = ipData.longitude;
      if (typeof lat !== "number" || typeof lon !== "number") return null;
    } catch {
      return null;
    }
  }

  try {
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,weather_code`;
    const res = await fetch(url);
    if (!res.ok) return null;
    const data = await res.json();
    const tempC = data?.current?.temperature_2m;
    const code = data?.current?.weather_code;
    if (typeof tempC !== "number") return null;
    const info: WeatherInfo = { tempC, code };
    writeCache(info);
    return info;
  } catch {
    return null;
  }
}

export function weatherEmoji(code: number | undefined): string {
  if (code === undefined) return "🌡️";
  if (code === 0) return "☀️";
  if (code <= 2) return "🌤️";
  if (code === 3) return "☁️";
  if (code >= 45 && code <= 48) return "🌫️";
  if (code >= 51 && code <= 57) return "🌦️";
  if (code >= 61 && code <= 67) return "🌧️";
  if (code >= 71 && code <= 77) return "🌨️";
  if (code >= 80 && code <= 82) return "🌧️";
  if (code >= 85 && code <= 86) return "❄️";
  if (code >= 95) return "⛈️";
  return "🌡️";
}
