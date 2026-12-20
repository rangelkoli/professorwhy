import type { Beat } from "./scene";

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";

const cache = new Map<string, string>();
const CACHE_LIMIT = 200;

function remember(text: string, url: string): void {
  cache.set(text, url);
  while (cache.size > CACHE_LIMIT) {
    const oldest = cache.keys().next().value;
    if (oldest === undefined) break;
    const stale = cache.get(oldest);
    cache.delete(oldest);
    if (stale) URL.revokeObjectURL(stale);
  }
}
const pending = new Map<string, Promise<string | null>>();

export type TokenGetter = (refresh?: boolean) => Promise<string | null>;

const ATTEMPTS = 2;
const RETRY_MS = 400;

/** Cached blob URL for `text` from the server voice, or null to fall back to browser speech. */
export async function textAudioUrl(text: string, getToken: TokenGetter): Promise<string | null> {
  const hit = cache.get(text);
  if (hit) return hit;
  const inflight = pending.get(text);
  if (inflight) return inflight;
  const request = (async () => {
    for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
      try {
        const token = await getToken(attempt > 0);
        if (!token) return null;
        const res = await fetch(`${API_URL}/api/tts`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
          body: JSON.stringify({ text }),
        });
        if (!res.ok) {
          if (res.status >= 400 && res.status < 500) return null;
          throw new Error(`tts ${res.status}`);
        }
        const url = URL.createObjectURL(await res.blob());
        remember(text, url);
        return url;
      } catch {
        if (attempt === ATTEMPTS - 1) return null;
        await new Promise((resolve) => setTimeout(resolve, RETRY_MS));
      }
    }
    return null;
  })();
  pending.set(text, request);
  try {
    return await request;
  } finally {
    pending.delete(text);
  }
}

type BeatAudio = Pick<Beat, "say" | "audio">;

/** Cached blob URL for a beat's narration, or null to fall back to browser speech. */
export async function beatAudioUrl(beat: BeatAudio, getToken: TokenGetter): Promise<string | null> {
  if (beat.audio && typeof beat.audio === "string" && beat.audio.startsWith("/")) {
    try {
      const base = typeof location !== "undefined" ? location.origin : "http://localhost";
      if (new URL(beat.audio, base).origin === base) return beat.audio;
    } catch {
      return null;
    }
  }
  return textAudioUrl(beat.say, getToken);
}

/** Starts fetching the narration of a scene's beats, so lines play without a wait. */
export function warmBeats(beats: BeatAudio[], getToken: TokenGetter, count = beats.length): void {
  for (const beat of beats.slice(0, count)) void beatAudioUrl(beat, getToken);
}

const durations = new Map<string, number | null>();

export function audioDurationMs(url: string): Promise<number | null> {
  if (durations.has(url)) return Promise.resolve(durations.get(url) ?? null);
  if (typeof Audio === "undefined") return Promise.resolve(null);
  return new Promise((resolve) => {
    const el = new Audio();
    const done = (ms: number | null) => {
      el.onloadedmetadata = null;
      el.onerror = null;
      if (durations.size > 500) durations.clear();
      durations.set(url, ms);
      resolve(ms);
    };
    el.onloadedmetadata = () =>
      done(Number.isFinite(el.duration) && el.duration > 0 ? Math.round(el.duration * 1000) : null);
    el.onerror = () => done(null);
    el.preload = "metadata";
    el.src = url;
  });
}
