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

/** Safari and iOS only speak after a user gesture; call this from the first click. */
export function unlockSpeech(): void {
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

/** Splits streamed prose into speakable sentences. A sentence ends only at punctuation followed by
 * whitespace, so a partial chunk like "3." waits for the next chunk instead of splitting "3.14". */
export function takeSentences(buffer: string, final = false): { sentences: string[]; rest: string } {
  const sentences: string[] = [];
  let rest = buffer;
  for (;;) {
    const match = rest.match(/^([\s\S]*?[.?!])(?=\s)/);
    if (!match) break;
    const sentence = match[1].trim();
    if (sentence) sentences.push(sentence);
    rest = rest.slice(match[0].length).replace(/^\s+/, "");
  }
  if (final && rest.trim()) {
    sentences.push(rest.trim());
    rest = "";
  }
  return { sentences, rest };
}

export const listenAvailable = (): boolean =>
  typeof window !== "undefined" &&
  typeof MediaRecorder !== "undefined" &&
  Boolean(navigator.mediaDevices?.getUserMedia);

const SILENCE_MS = 1800;
const NO_SPEECH_MS = 8000;
const MAX_TURN_MS = 30000;
const SPEECH_RMS = 0.02;

export type ListenHandle = { stop: () => void };

/** Records one spoken turn from the microphone, stopping after a pause, and hands back the audio blob. */
export function listen(
  onAudio: (audio: Blob) => void,
  onEnd: () => void,
  onError: (message: string) => void,
): ListenHandle {
  if (!listenAvailable()) {
    onError("Voice input is not supported in this browser");
    return { stop: () => {} };
  }
  let stopped = false;
  let finished = false;
  let stream: MediaStream | null = null;
  let context: AudioContext | null = null;
  let recorder: MediaRecorder | null = null;
  let timer: number | null = null;
  const chunks: Blob[] = [];

  const cleanup = () => {
    if (timer !== null) window.clearInterval(timer);
    timer = null;
    stream?.getTracks().forEach((track) => track.stop());
    stream = null;
    void context?.close().catch(() => {});
    context = null;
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
      const mime = rec.mimeType || "audio/webm";
      const blob = withAudio && chunks.length > 0 ? new Blob(chunks, { type: mime }) : null;
      cleanup();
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
      const audioContext = new AudioContext();
      context = audioContext;
      void audioContext.resume().catch(() => {});
      const analyser = audioContext.createAnalyser();
      analyser.fftSize = 1024;
      audioContext.createMediaStreamSource(media).connect(analyser);
      const samples = new Float32Array(analyser.fftSize);
      const rec = new MediaRecorder(media);
      recorder = rec;
      rec.ondataavailable = (event) => {
        if (event.data.size > 0) chunks.push(event.data);
      };
      rec.start(250);
      const startedAt = performance.now();
      let speechAt: number | null = null;
      let lastVoiceAt = startedAt;
      timer = window.setInterval(() => {
        if (finished || stopped) return;
        analyser.getFloatTimeDomainData(samples);
        let sum = 0;
        for (const sample of samples) sum += sample * sample;
        const rms = Math.sqrt(sum / samples.length);
        const now = performance.now();
        if (rms > SPEECH_RMS) {
          speechAt ??= now;
          lastVoiceAt = now;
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
      if (stopped || finished) return;
      stopped = true;
      finished = true;
      cleanup();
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
