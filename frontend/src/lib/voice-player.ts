import { speechTempo } from "./speech-tempo.ts";
import { getAudioContext, trackNodeLevel } from "./speech.ts";
import type { TokenGetter } from "./tts";

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";
const SAMPLE_RATE = 24000;
const ATTEMPTS = 2;
const RETRY_MS = 400;
const LEAD_SECONDS = 0.16;
const SUSPENDED_TICKS = 20;

export type AudioProgress = { readonly duration: number; readonly currentTime: number };
export type VoicePlayback = AudioProgress & { setRate(rate: number): void; stop(): void };

export type SpeechHandlers = {
  onStart(): void;
  onEnd(): void;
  onError(message?: string): void;
};

export function pcm16ToFloat32(
  bytes: Uint8Array,
  carry: Uint8Array | null,
): { samples: Float32Array<ArrayBuffer>; carry: Uint8Array | null } {
  const merged = new Uint8Array((carry?.length ?? 0) + bytes.length);
  if (carry) merged.set(carry);
  merged.set(bytes, carry?.length ?? 0);
  const even = merged.length - (merged.length % 2);
  const view = new Int16Array(merged.buffer, merged.byteOffset, even / 2);
  const samples = new Float32Array(view.length);
  for (let i = 0; i < view.length; i++) samples[i] = view[i] / 32768;
  return { samples, carry: even < merged.length ? merged.slice(even) : null };
}

export function streamSpeech(
  text: string,
  getToken: TokenGetter,
  handlers: SpeechHandlers,
): VoicePlayback {
  const controller = new AbortController();
  const context = getAudioContext();
  const chunks = new Map<AudioBufferSourceNode, { at: number; end: number; mediaStart: number }>();
  let original = new Float32Array();
  let stopped = false;
  let started = false;
  let finished = false;
  let streamEnded = false;
  let rate = 1;
  let stretch = speechTempo(rate, SAMPLE_RATE);
  let inputFrames = 0;
  let rendered = 0;
  let nextTime = 0;
  let carry: Uint8Array | null = null;
  let master: GainNode | null = null;
  let untrack: (() => void) | null = null;
  let watchdog: ReturnType<typeof setInterval> | null = null;
  let suspendedTicks = 0;

  const stopWatchdog = () => {
    if (watchdog !== null) clearInterval(watchdog);
    watchdog = null;
    suspendedTicks = 0;
  };

  const armWatchdog = () => {
    if (watchdog !== null) return;
    watchdog = setInterval(() => {
      if (finished || stopped || !context) return;
      if (context.state !== "running") {
        void context.resume().catch(() => {});
        if (++suspendedTicks > SUSPENDED_TICKS) end();
        return;
      }
      suspendedTicks = 0;
    }, 250);
  };

  const clearQueue = () => {
    for (const source of chunks.keys()) {
      source.onended = null;
      try {
        source.stop();
      } catch {}
      try {
        source.disconnect();
      } catch {}
    }
    chunks.clear();
  };

  const releaseAudio = () => {
    stopWatchdog();
    clearQueue();
    original = new Float32Array();
    untrack?.();
    untrack = null;
    try {
      master?.disconnect();
    } catch {}
    master = null;
  };

  const end = () => {
    if (finished || stopped) return;
    finished = true;
    controller.abort();
    releaseAudio();
    handlers.onEnd();
  };

  const fail = (message?: string) => {
    if (finished || stopped) return;
    if (started) {
      end();
      return;
    }
    finished = true;
    controller.abort();
    releaseAudio();
    handlers.onError(message);
  };

  const currentTime = () => {
    if (!context) return 0;
    const now = context.currentTime;
    for (const { at, end, mediaStart } of chunks.values()) {
      if (now < end) return mediaStart + Math.max(0, now - at) * rate;
    }
    return Math.min(rendered, inputFrames / SAMPLE_RATE);
  };

  const schedule = (samples: Float32Array<ArrayBuffer>, resumeAt?: number) => {
    if (stopped || finished || !context || !samples.length) return;
    const buffer = context.createBuffer(1, samples.length, SAMPLE_RATE);
    buffer.copyToChannel(samples, 0);
    if (!master) {
      master = context.createGain();
      untrack = trackNodeLevel(context, master);
    }
    armWatchdog();
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.connect(master);
    const now = context.currentTime;
    const at = resumeAt ?? (nextTime > 0 && nextTime >= now ? nextTime : now + LEAD_SECONDS);
    nextTime = at + buffer.duration;
    chunks.set(source, { at, end: nextTime, mediaStart: rendered });
    rendered += buffer.duration * rate;
    source.onended = () => {
      chunks.delete(source);
      source.disconnect();
      if (streamEnded && chunks.size === 0) end();
    };
    source.start(at);
    if (!started) {
      started = true;
      handlers.onStart();
    }
  };

  const setRate = (nextRate: number) => {
    if (!context || stopped || finished || nextRate === rate) return;
    const now = context.currentTime;
    const offset = Math.round(currentTime() * SAMPLE_RATE);
    const pending = Array.from(chunks.values()).find(({ end }) => end > now);
    clearQueue();
    rate = nextRate;
    stretch = speechTempo(rate, SAMPLE_RATE);
    rendered = offset / SAMPLE_RATE;
    nextTime = 0;
    if (offset >= inputFrames) {
      if (streamEnded) end();
      return;
    }

    // Rebuild only unplayed speech from the original PCM to avoid stretching it twice.
    schedule(stretch(original.subarray(offset, inputFrames), streamEnded), pending && Math.max(now, pending.at));
  };

  const run = async () => {
    await Promise.resolve();
    if (stopped || finished) return;
    if (!context) {
      fail("Audio is not supported");
      return;
    }
    const isRunning = () => context?.state === "running";
    if (!isRunning()) {
      try {
        await Promise.race([
          context.resume(),
          new Promise((_, reject) => setTimeout(() => reject(new Error("Audio is blocked")), 1000)),
        ]);
      } catch {}
      if (stopped || finished) return;
      if (!isRunning()) {
        fail("Audio is blocked");
        return;
      }
    }
    for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
      if (stopped || finished) return;
      try {
        const token = await getToken(attempt > 0);
        if (stopped || finished) return;
        if (!token) throw new Error("Sign in to hear the tutor");
        const res = await fetch(`${API_URL}/api/tts/stream`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
          body: JSON.stringify({ text }),
          signal: controller.signal,
        });
        if (!res.ok || !res.body) throw new Error(`tts ${res.status}`);
        const reader = res.body.getReader();
        for (;;) {
          const { done, value } = await reader.read();
          if (stopped || finished) {
            void reader.cancel().catch(() => {});
            return;
          }
          if (done) break;
          const next = pcm16ToFloat32(value, carry);
          carry = next.carry;
          if (inputFrames + next.samples.length > original.length) {
            const grown = new Float32Array(Math.max(original.length * 2, inputFrames + next.samples.length));
            grown.set(original);
            original = grown;
          }
          original.set(next.samples, inputFrames);
          inputFrames += next.samples.length;
          schedule(stretch(next.samples, false));
        }
        schedule(stretch(new Float32Array(), true));
        if (!started) throw new Error("No audio");
        streamEnded = true;
        if (chunks.size === 0) end();
        return;
      } catch (error) {
        if (stopped || finished || controller.signal.aborted) return;
        if (started) {
          end();
          return;
        }
        original = new Float32Array();
        inputFrames = 0;
        carry = null;
        stretch = speechTempo(rate, SAMPLE_RATE);
        if (attempt < ATTEMPTS - 1) {
          await new Promise((resolve) => setTimeout(resolve, RETRY_MS));
          continue;
        }
        fail(error instanceof Error ? error.message : undefined);
        return;
      }
    }
  };
  void run();

  return {
    get duration() {
      return inputFrames / SAMPLE_RATE;
    },
    get currentTime() {
      return currentTime();
    },
    setRate,
    stop() {
      if (stopped) return;
      stopped = true;
      controller.abort();
      releaseAudio();
    },
  };
}
