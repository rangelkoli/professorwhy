import type { Beat } from "./scene";

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";

const cache = new Map<string, string>();
const pending = new Map<string, Promise<string | null>>();

export type TokenGetter = () => Promise<string | null>;

/** Cached blob URL for a beat's narration, or null to fall back to browser speech. */
export async function beatAudioUrl(beat: Beat, getToken: TokenGetter): Promise<string | null> {
  if (beat.audio && typeof beat.audio === "string" && beat.audio.startsWith("/")) {
    try {
      const base = typeof location !== "undefined" ? location.origin : "http://localhost";
      if (new URL(beat.audio, base).origin === base) return beat.audio;
    } catch {
      return null;
    }
  }
  const hit = cache.get(beat.say);
  if (hit) return hit;
  const inflight = pending.get(beat.say);
  if (inflight) return inflight;
  const request = (async () => {
    try {
      const token = await getToken();
      if (!token) return null;
      const res = await fetch(`${API_URL}/api/tts`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ text: beat.say }),
      });
      if (!res.ok) throw new Error(`tts ${res.status}`);
      const url = URL.createObjectURL(await res.blob());
      cache.set(beat.say, url);
      return url;
    } catch {
      return null;
    }
  })();
  pending.set(beat.say, request);
  try {
    return await request;
  } finally {
    pending.delete(beat.say);
  }
}

/** Starts fetching the narration of a scene's opening beats, so the first lines play without a wait. */
export function warmBeats(beats: Beat[], getToken: TokenGetter, count = 2): void {
  for (const beat of beats.slice(0, count)) void beatAudioUrl(beat, getToken);
}

export function audioDurationMs(url: string): Promise<number | null> {
  if (typeof Audio === "undefined") return Promise.resolve(null);
  return new Promise((resolve) => {
    const el = new Audio();
    const done = (ms: number | null) => {
      el.onloadedmetadata = null;
      el.onerror = null;
      resolve(ms);
    };
    el.onloadedmetadata = () =>
      done(Number.isFinite(el.duration) && el.duration > 0 ? Math.round(el.duration * 1000) : null);
    el.onerror = () => done(null);
    el.preload = "metadata";
    el.src = url;
  });
}
