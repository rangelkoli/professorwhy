/**
 * One wrapper around speechSynthesis so the rest of the app never touches the
 * browser API directly and a cloud TTS can replace it later.
 */

let current: SpeechSynthesisUtterance | null = null;
let unlocked = false;

export const speechAvailable = (): boolean =>
  typeof window !== "undefined" &&
  "speechSynthesis" in window &&
  typeof SpeechSynthesisUtterance !== "undefined";

function detach(utter: SpeechSynthesisUtterance | null): void {
  if (!utter) return;
  utter.onend = null;
  utter.onerror = null;
}

type LevelListener = (level: number) => void;
const levelListeners = new Set<LevelListener>();
let levelContext: AudioContext | null = null;

/** Subscribes to the live voice level (0 to 1) of the mic or the tutor's reply audio. */
export function onVoiceLevel(listener: LevelListener): () => void {
  levelListeners.add(listener);
  return () => {
    levelListeners.delete(listener);
  };
}

function emitLevel(level: number): void {
  for (const listener of levelListeners) listener(level);
}

const rmsToLevel = (rms: number) => Math.min(1, Math.sqrt(rms) * 2);

/** Reports the playback level of `el` until it pauses, ends, or errors. */
export function trackAudioLevel(el: HTMLAudioElement): void {
  // A media element routed into a suspended context plays silence, so measure only once it runs.
  if (!levelContext || levelContext.state !== "running") return;
  const context = levelContext;
  const analyser = context.createAnalyser();
  analyser.fftSize = 1024;
  const source = context.createMediaElementSource(el);
  source.connect(analyser);
  analyser.connect(context.destination);
  const samples = new Float32Array(analyser.fftSize);
  let frame = requestAnimationFrame(function tick() {
    analyser.getFloatTimeDomainData(samples);
    let sum = 0;
    for (const sample of samples) sum += sample * sample;
    emitLevel(rmsToLevel(Math.sqrt(sum / samples.length)));
    frame = requestAnimationFrame(tick);
  });
  const stop = () => {
    cancelAnimationFrame(frame);
    el.removeEventListener("pause", stop);
    el.removeEventListener("ended", stop);
    el.removeEventListener("error", stop);
    emitLevel(0);
  };
  el.addEventListener("pause", stop);
  el.addEventListener("ended", stop);
  el.addEventListener("error", stop);
}

/** The shared AudioContext used for voice playback and level metering. */
export function getAudioContext(): AudioContext | null {
  if (typeof AudioContext === "undefined") return null;
  levelContext ??= new AudioContext();
  void levelContext.resume().catch(() => {});
  return levelContext;
}

/** Routes `node` through an analyser to the speakers and reports its level until cleaned up. */
export function trackNodeLevel(context: AudioContext, node: AudioNode): () => void {
  const analyser = context.createAnalyser();
  analyser.fftSize = 1024;
  node.connect(analyser);
  analyser.connect(context.destination);
  const samples = new Float32Array(analyser.fftSize);
  let frame = requestAnimationFrame(function tick() {
    analyser.getFloatTimeDomainData(samples);
    let sum = 0;
    for (const sample of samples) sum += sample * sample;
    emitLevel(rmsToLevel(Math.sqrt(sum / samples.length)));
    frame = requestAnimationFrame(tick);
  });
  return () => {
    cancelAnimationFrame(frame);
    node.disconnect(analyser);
    analyser.disconnect();
    emitLevel(0);
  };
}

/** Safari and iOS only speak after a user gesture; call this from the first click. */
export function unlockSpeech(): void {
  getAudioContext();
  if (unlocked || !speechAvailable()) return;
  const probe = new SpeechSynthesisUtterance(" ");
  probe.volume = 0;
  window.speechSynthesis.speak(probe);
  unlocked = true;
}

export function pauseSpeech(): void {
  if (speechAvailable()) window.speechSynthesis.pause();
}

export function resumeSpeech(): void {
  if (speechAvailable()) window.speechSynthesis.resume();
}

export function cancelSpeech(): void {
  detach(current);
  current = null;
  if (speechAvailable()) window.speechSynthesis.cancel();
}

/** Strips markdown and math markup that a TTS voice would read out literally. */
export function speakable(text: string): string {
  return text
    .replace(/\$\$?/g, " ")
    .replace(/\\[a-zA-Z]+/g, " ")
    .replace(/[*_`#>|{}]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const ABBREVIATION = /\b(?:e\.g|i\.e|vs|mr|mrs|ms|dr|prof|st)\.$/i;

/** Index just past the next sentence break, skipping decimals and common abbreviations. */
function sentenceEnd(text: string): number {
  for (let i = 0; i < text.length; i++) {
    if (!/[.?!]/.test(text[i]) || !/\s/.test(text[i + 1] ?? "")) continue;
    if (ABBREVIATION.test(text.slice(0, i + 1))) continue;
    return i + 1;
  }
  return -1;
}

/** Splits streamed prose into speakable sentences. A sentence ends only at punctuation followed by
 * whitespace, so a partial chunk like "3." waits for the next chunk instead of splitting "3.14".
 * Blank lines and list items also end a chunk, since they may carry no punctuation. */
export function takeSentences(buffer: string, final = false): { sentences: string[]; rest: string } {
  const sentences: string[] = [];
  let rest = buffer;
  for (;;) {
    const end = sentenceEnd(rest);
    const para = rest.match(/\n\s*\n|\n(?=\s*(?:[-*•]|\d+[.)])\s)/);
    const paraEnd = para?.index ?? -1;
    const cut = end === -1 ? paraEnd : paraEnd === -1 ? end : Math.min(end, paraEnd);
    if (cut <= 0) break;
    const sentence = rest.slice(0, cut).trim();
    if (sentence) sentences.push(sentence);
    rest = rest.slice(cut).replace(/^\s+/, "");
  }
  if (final && rest.trim()) {
    sentences.push(rest.trim());
    rest = "";
  }
  return { sentences, rest };
}

export function takeParagraphs(buffer: string, final = false): { paragraphs: string[]; rest: string } {
  const paragraphs: string[] = [];
  let rest = buffer;
  for (;;) {
    const match = rest.match(/\n\s*\n/);
    if (!match || match.index === undefined) break;
    const paragraph = rest.slice(0, match.index).trim();
    if (paragraph) paragraphs.push(paragraph);
    rest = rest.slice(match.index + match[0].length);
  }
  if (final && rest.trim()) {
    paragraphs.push(rest.trim());
    rest = "";
  }
  return { paragraphs, rest };
}

export const listenAvailable = (): boolean =>
  typeof window !== "undefined" &&
  typeof MediaRecorder !== "undefined" &&
  Boolean(navigator.mediaDevices?.getUserMedia);

const SILENCE_MS = 1800;
const NO_SPEECH_MS = 8000;
const MAX_TURN_MS = 30000;
const SPEECH_RMS = 0.02;
const VOICED_MS = 300;
const RECORDER_MIMES = ["audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus", "audio/mp4"];

function recorderMime(): string | undefined {
  if (typeof MediaRecorder === "undefined" || typeof MediaRecorder.isTypeSupported !== "function") return undefined;
  return RECORDER_MIMES.find((type) => MediaRecorder.isTypeSupported(type));
}

export type ListenHandle = {
  stop: () => void;
  /** Ends the turn now and hands back whatever was recorded. */
  finish: () => void;
};

/** Records one spoken turn from the microphone, stopping after a pause, and hands back the audio blob. */
export function listen(
  onAudio: (audio: Blob) => void,
  onEnd: () => void,
  onError: (message: string) => void,
): ListenHandle {
  if (!listenAvailable()) {
    onError("Voice input is not supported in this browser");
    return { stop: () => {}, finish: () => {} };
  }
  let stopped = false;
  let finished = false;
  let stream: MediaStream | null = null;
  let source: MediaStreamAudioSourceNode | null = null;
  let recorder: MediaRecorder | null = null;
  let timer: number | null = null;
  const chunks: Blob[] = [];

  const cleanup = () => {
    emitLevel(0);
    if (timer !== null) window.clearInterval(timer);
    timer = null;
    try {
      source?.disconnect();
    } catch {}
    source = null;
    stream?.getTracks().forEach((track) => track.stop());
    stream = null;
  };

  const finish = (withAudio: boolean) => {
    if (finished) return;
    finished = true;
    if (timer !== null) window.clearInterval(timer);
    timer = null;
    const rec = recorder;
    if (!rec || rec.state === "inactive") {
      cleanup();
      onEnd();
      return;
    }
    rec.onstop = () => {
      cleanup();
      if (stopped) return;
      const mime = rec.mimeType || "audio/webm";
      const blob = withAudio && chunks.length > 0 ? new Blob(chunks, { type: mime }) : null;
      if (blob) onAudio(blob);
      onEnd();
    };
    rec.stop();
  };

  navigator.mediaDevices
    .getUserMedia({ audio: true })
    .then((media) => {
      if (stopped) {
        media.getTracks().forEach((track) => track.stop());
        return;
      }
      stream = media;
      const audioContext = getAudioContext();
      if (!audioContext) {
        finished = true;
        cleanup();
        onError("Audio is not supported in this browser");
        return;
      }
      void audioContext.resume().catch(() => {});
      const analyser = audioContext.createAnalyser();
      analyser.fftSize = 1024;
      source = audioContext.createMediaStreamSource(media);
      source.connect(analyser);
      const samples = new Float32Array(analyser.fftSize);
      const mime = recorderMime();
      const rec = new MediaRecorder(media, mime ? { mimeType: mime } : undefined);
      recorder = rec;
      rec.ondataavailable = (event) => {
        if (event.data.size > 0) chunks.push(event.data);
      };
      rec.start(250);
      const startedAt = performance.now();
      let speechAt: number | null = null;
      let lastVoiceAt = startedAt;
      let voicedMs = 0;
      timer = window.setInterval(() => {
        if (finished || stopped) return;
        analyser.getFloatTimeDomainData(samples);
        let sum = 0;
        for (const sample of samples) sum += sample * sample;
        const rms = Math.sqrt(sum / samples.length);
        emitLevel(rmsToLevel(rms));
        const now = performance.now();
        if (rms > SPEECH_RMS) {
          voicedMs += 100;
          if (voicedMs >= VOICED_MS) {
            speechAt ??= now;
            lastVoiceAt = now;
          }
        }
        if (speechAt !== null && now - lastVoiceAt > SILENCE_MS) finish(true);
        else if (speechAt === null && now - startedAt > NO_SPEECH_MS) finish(false);
        else if (now - startedAt > MAX_TURN_MS) finish(speechAt !== null);
      }, 100);
    })
    .catch((error: unknown) => {
      if (finished || stopped) return;
      finished = true;
      cleanup();
      const name = (error as { name?: string } | null)?.name;
      onError(name === "NotAllowedError" ? "Microphone access was denied" : "Could not start the microphone");
    });

  return {
    stop: () => {
      if (stopped) return;
      stopped = true;
      finished = true;
      cleanup();
    },
    finish: () => {
      if (stopped || finished) return;
      finish(true);
    },
  };
}

export type SpeakHandle = {
  /** True once the utterance finished or errored, so a timer fallback can take over. */
  settled: () => boolean;
  stop: () => void;
};

/** Speaks `text`; `onEnd` fires once when it finishes. Errors leave `onEnd` unfired on purpose:
 * a blocked voice hands playback to the caller's timer instead of cutting the beat short. */
export function speak(text: string, onEnd: () => void): SpeakHandle {
  if (!speechAvailable()) {
    return { settled: () => false, stop: () => {} };
  }
  const synth = window.speechSynthesis;
  detach(current);
  current = null;
  synth.cancel();
  const utter = new SpeechSynthesisUtterance(text);
  let settled = false;
  const release = () => {
    detach(utter);
    if (current === utter) current = null;
  };
  utter.onend = () => {
    if (settled) return;
    settled = true;
    release();
    onEnd();
  };
  utter.onerror = () => {
    settled = true;
    release();
  };
  current = utter;
  synth.speak(utter);
  return {
    settled: () => settled,
    stop: () => {
      if (current !== utter) return;
      settled = true;
      release();
      synth.cancel();
    },
  };
}
