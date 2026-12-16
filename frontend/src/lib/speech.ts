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
