import { freeRegions, type Rect } from "./layout.ts";
import { speakable, takeSentences } from "./speech.ts";

export type LiveState = "idle" | "listening" | "transcribing" | "thinking" | "speaking";

export type LiveEvent =
  | "start" // the learner turned the mic on
  | "stop" // the learner ended the session
  | "voice" // the VAD heard speech begin (barge-in from transcribing, thinking or speaking)
  | "utterance" // the VAD heard an utterance end
  | "submit" // a typed message
  | "transcribed"
  | "audio" // the first tutor sentence started playing
  | "drained" // the turn streamed to the end and every sentence finished playing
  | "fail";

// "rest" is where a turn settles: listening with a mic, idle without one.
const MACHINE: Record<LiveState, Partial<Record<LiveEvent, LiveState | "rest">>> = {
  idle: { start: "listening", submit: "thinking" },
  listening: { stop: "idle", utterance: "transcribing", submit: "thinking" },
  transcribing: { stop: "idle", voice: "listening", transcribed: "thinking", submit: "thinking", fail: "rest" },
  thinking: { stop: "idle", voice: "listening", submit: "thinking", audio: "speaking", drained: "rest", fail: "rest" },
  speaking: { stop: "idle", voice: "listening", submit: "thinking", drained: "rest", fail: "rest" },
};

/** The next state, or null when the event does not apply in `state`. */
export function transition(state: LiveState, event: LiveEvent, micOn: boolean): LiveState | null {
  const next = MACHINE[state][event];
  if (next === undefined) return null;
  return next === "rest" ? (micOn ? "listening" : "idle") : next;
}

export type ChatMessage = {
  role: "user" | "assistant" | "tool";
  content: string;
  tool_calls?: unknown[];
  tool_call_id?: string;
};

export type TurnEvent =
  | { type: "text"; delta: string }
  | { type: "tool_call"; id: string; name: string; args: Record<string, unknown> }
  | { type: "done"; messages: ChatMessage[]; model: string; first_token_ms: number; total_ms: number }
  | { type: "error"; message: string };

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function parseTurnEvent(data: string): TurnEvent | null {
  let raw: unknown;
  try {
    raw = JSON.parse(data);
  } catch {
    return null;
  }
  if (!isRecord(raw)) return null;
  switch (raw.type) {
    case "text":
      return typeof raw.delta === "string" ? { type: "text", delta: raw.delta } : null;
    case "tool_call":
      return typeof raw.name === "string" && isRecord(raw.args)
        ? { type: "tool_call", id: String(raw.id ?? ""), name: raw.name, args: raw.args }
        : null;
    case "done":
      return {
        type: "done",
        messages: Array.isArray(raw.messages) ? (raw.messages.filter(isRecord) as ChatMessage[]) : [],
        model: String(raw.model ?? ""),
        first_token_ms: Number(raw.first_token_ms) || 0,
        total_ms: Number(raw.total_ms) || 0,
      };
    case "error":
      return { type: "error", message: String(raw.message ?? "The tutor failed") };
    default:
      return null;
  }
}

/** Returns a feeder that turns arbitrary text/event-stream chunks into complete turn events. */
export function sseParser(): (chunk: string) => TurnEvent[] {
  let buffer = "";
  return (chunk) => {
    buffer += chunk;
    const events: TurnEvent[] = [];
    for (let match = /\r?\n\r?\n/.exec(buffer); match; match = /\r?\n\r?\n/.exec(buffer)) {
      const block = buffer.slice(0, match.index);
      buffer = buffer.slice(match.index + match[0].length);
      const data = block
        .split(/\r?\n/)
        .filter((line) => line.startsWith("data:"))
        .map((line) => line.slice(5).replace(/^ /, ""))
        .join("\n");
      const event = data ? parseTurnEvent(data) : null;
      if (event) events.push(event);
    }
    return events;
  };
}

/** Cuts streamed narration into speakable sentences; `rest` waits for more text. */
export function takeSpeech(buffer: string, final = false): { sentences: string[]; rest: string } {
  const { sentences, rest } = takeSentences(buffer, final);
  return { sentences: sentences.map(speakable).filter(Boolean), rest };
}

/**
 * One unit of a tutor turn, in arrival order: a sentence to speak or a board action to run. `step` is
 * the model step it came from; a step streams its sentences first and its tool calls after.
 */
export type Beat = { step: number } & ({ kind: "say"; text: string } | { kind: "do"; name: string; args: Record<string, unknown> });

/**
 * Turns streamed narration and tool calls into beats. A tool call lands ahead of the sentence still
 * streaming when it arrived, so the drawing is on the board while that sentence is spoken. A sentence
 * belongs to the step its first word streamed in.
 */
export function narration() {
  let rest = "";
  let restStep = 0;
  let step = 0;
  let afterAction = false;
  const self = {
    text: "",
    feed(event: Extract<TurnEvent, { type: "text" | "tool_call" }>): Beat[] {
      if (event.type === "tool_call") {
        afterAction = true;
        return [{ kind: "do", name: event.name, args: event.args, step }];
      }
      // A new model step starts after tool calls; its text must not glue onto the last sentence.
      const gap = afterAction && self.text && !/\s$/.test(self.text) && !/^\s/.test(event.delta) ? " " : "";
      if (afterAction) step++;
      afterAction = false;
      self.text += gap + event.delta;
      return self.take(gap + event.delta, false);
    },
    end: (): Beat[] => self.take("", true),
    take(delta: string, final: boolean): Beat[] {
      const first = rest ? restStep : step;
      const { sentences, rest: tail } = takeSpeech(rest + delta, final);
      if (!rest || sentences.length) restStep = step;
      rest = tail;
      return sentences.map((text, i) => ({ kind: "say", text, step: i ? step : first }));
    },
  };
  return self;
}

/** How long a sentence stays on screen when it cannot be spoken. */
export const readingMs = (text: string) => Math.min(8000, Math.max(1200, text.length * 60));

export type Stage = {
  act(name: string, args: Record<string, unknown>): void;
  /** Starts speaking; `done(false)` means the audio failed and the caption should be read instead. */
  say(text: string, done: (spoken: boolean) => void): { stop(): void };
  drained(): void;
};

/**
 * Plays beats in order, one sentence at a time, except that an action jumps ahead of its own step's
 * sentences that have not started, so the board shows what the step is about to say. Actions run as
 * soon as every sentence before them has finished.
 */
export function beatPlayer(stage: Stage) {
  const queue: Beat[] = [];
  let current: { stop(): void } | null = null;
  let finished = false;
  let stopped = false;

  const pump = () => {
    while (!stopped && !current) {
      const beat = queue.shift();
      if (!beat) {
        if (finished) {
          stopped = true;
          stage.drained();
        }
        return;
      }
      if (beat.kind === "do") {
        stage.act(beat.name, beat.args);
        continue;
      }
      let timer: ReturnType<typeof setTimeout> | undefined;
      let speech: { stop(): void } | null = null;
      const playing = {
        stop() {
          speech?.stop();
          clearTimeout(timer);
        },
      };
      const next = () => {
        if (current !== playing) return;
        current = null;
        pump();
      };
      current = playing;
      speech = stage.say(beat.text, (spoken) => {
        if (spoken) next();
        else timer = setTimeout(next, readingMs(beat.text));
      });
      return;
    }
  };

  return {
    push(beats: Beat[]) {
      if (stopped) return;
      for (const beat of beats) {
        const lead = beat.kind === "do" ? queue.findIndex((b) => b.kind === "say" && b.step === beat.step) : -1;
        if (lead < 0) queue.push(beat);
        else queue.splice(lead, 0, beat);
      }
      pump();
    },
    finish() {
      finished = true;
      pump();
    },
    stop() {
      stopped = true;
      queue.length = 0;
      const playing = current;
      current = null;
      playing?.stop();
    },
  };
}

export type Vad = { voicedMs: number; silentMs: number; speaking: boolean };
export const VAD_ONSET_MS = 200;
export const VAD_SILENCE_MS = 700;

/** One energy-VAD tick. Onset needs sustained voice so a click or cough does not barge in. */
export function vadStep(vad: Vad, rms: number, dtMs: number, threshold: number) {
  const loud = rms > threshold;
  const voicedMs = loud ? vad.voicedMs + dtMs : 0;
  const silentMs = loud ? 0 : vad.silentMs + dtMs;
  const onset = !vad.speaking && voicedMs >= VAD_ONSET_MS;
  const end = vad.speaking && silentMs >= VAD_SILENCE_MS;
  return { vad: { voicedMs, silentMs, speaking: (vad.speaking || onset) && !end }, onset, end };
}

// The board's named colors. The model speaks CSS colors; shapes only take these names.
const PALETTE = {
  black: [29, 29, 29],
  grey: [159, 168, 178],
  "light-violet": [224, 133, 244],
  violet: [174, 62, 201],
  blue: [68, 101, 233],
  "light-blue": [75, 161, 241],
  yellow: [241, 172, 75],
  orange: [225, 105, 25],
  green: [9, 146, 104],
  "light-green": [76, 176, 94],
  red: [224, 49, 49],
  "light-red": [248, 119, 119],
  white: [255, 255, 255],
} as const;
export type BoardColor = keyof typeof PALETTE;

export function nearestColor(css: unknown, fallback: BoardColor = "blue"): BoardColor {
  if (typeof css !== "string") return fallback;
  const name = css.trim().toLowerCase();
  if (name in PALETTE) return name as BoardColor;
  const hex = name.match(/^#([\da-f]{3}|[\da-f]{6})(?:[\da-f]{2})?$/)?.[1];
  if (!hex) return fallback;
  const full = hex.length === 3 ? [...hex].map((c) => c + c).join("") : hex;
  const rgb = [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16));
  let best: BoardColor = fallback;
  let bestDistance = Infinity;
  for (const [key, value] of Object.entries(PALETTE) as [BoardColor, readonly number[]][]) {
    const distance = value.reduce((sum, v, i) => sum + (v - rgb[i]) ** 2, 0);
    if (distance < bestDistance) [best, bestDistance] = [key, distance];
  }
  return best;
}

export type BoardItem = { id: string; kind: string; label: string; x: number; y: number; w: number; h: number };

const box = ({ x, y, w, h }: Rect) => `at ${Math.round(x)},${Math.round(y)} size ${Math.round(w)}x${Math.round(h)}`;

/** The board as the model sees it: one line per element, then the empty space left, capped to the request limit. */
export function summarizeBoard(items: BoardItem[], limit = 19_000): string {
  const directions = ["left", "right", "above", "below"];
  const free = freeRegions(items).map((region, index) => `${directions[index]} ${box(region)}`).join("; ");
  let out = "";
  for (const item of items) {
    const text = item.label ? ` "${item.label.replace(/\s+/g, " ").slice(0, 80)}"` : "";
    const line = `${item.id} ${item.kind}${text} ${box(item)}\n`;
    if (out.length + line.length > limit) break;
    out += line;
  }
  return items.length ? `${out}Free space: ${free || "none, reuse or move existing shapes"}`.trim() : "";
}
