import { transcribe } from "@/lib/lessons";
import {
  beatPlayer,
  narration,
  sseParser,
  transition,
  vadStep,
  type ChatMessage,
  type LiveEvent,
  type LiveState,
  type Vad,
} from "@/lib/live";
import { getAudioContext } from "@/lib/speech";
import type { TokenGetter } from "@/lib/tts";
import { streamSpeech, type AudioProgress, type VoicePlayback } from "@/lib/voice-player";

import type { Board } from "./board";
import { describeBoard, executeTool } from "./tools";

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";
const TICK_MS = 50;
const SPEECH_RMS = 0.02;
// The tutor's own voice leaks into the mic despite echo cancellation, so barge-in needs a louder voice.
const BARGE_IN_RMS = 0.05;
// A recording that has heard nothing for this long restarts, so each utterance blob stays small.
const IDLE_RECORDING_MS = 8000;
const MUTED_KEY = "live-whiteboard-muted";
export type Latency = { model: string; firstTokenMs: number; totalMs: number };
export type LiveTurnAction = "start" | "ask" | "reteach";

/** Per-session overrides; /dashboard/live needs none of them. */
export type LiveSessionOptions = {
  /** Turn endpoint. Defaults to `${API_URL}/api/live/turn`. */
  turnUrl?: string;
  /** Turn request body. Defaults to `{ messages, board }`. */
  turnBody?: (input: { history: ChatMessage[]; board: string; action: LiveTurnAction; message: string }) => unknown;
  /** Conversation to start with. */
  history?: ChatMessage[];
  /** Called after a turn has streamed and finished playing. */
  onDrained?: (action: LiveTurnAction) => void;
  /** Called when the turn endpoint answers 409 (stale lesson revision). */
  onConflict?: () => void;
  /** Intercepts a tool call before it runs on the board; true means handled, so the board skips it. */
  onTool?: (name: string, args: Record<string, unknown>) => boolean;
};
export type LiveView = {
  state: LiveState;
  micOn: boolean;
  /** The sentence the tutor is speaking now; `audio` is its playback, for word-synced captions. */
  caption: string;
  audio: AudioProgress | null;
  latency: Latency | null;
  error: string;
  /** Captions only: sentences are shown for their reading time instead of spoken. */
  muted: boolean;
  /** What the learner could ask next, fetched after each turn and cleared by the next one. */
  followups: string[];
};

type Turn = {
  controller: AbortController;
  narration: ReturnType<typeof narration>;
  player: ReturnType<typeof beatPlayer>;
  done: boolean;
  /** The sentence being spoken, so muting can cut it to a caption. */
  speech: { playback: VoicePlayback; done: (spoken: boolean) => void } | null;
};

type Recording = {
  recorder: MediaRecorder;
  chunks: Blob[];
  stopped: Promise<void>;
  startedAt: number;
};

type Mic = {
  stream: MediaStream;
  source: MediaStreamAudioSourceNode;
  analyser: AnalyserNode;
  recording: Recording;
  vad: Vad;
  timer: ReturnType<typeof setInterval> | null;
};

type Capture = { mode: "continuous" | "hold"; mic: Mic | null };

const initialVad = (): Vad => ({ voicedMs: 0, silentMs: 0, speaking: false });

export const initialLiveView = (): LiveView => ({
  state: "idle",
  micOn: false,
  caption: "",
  audio: null,
  latency: null,
  error: "",
  muted: false,
  followups: [],
});

/**
 * One voice conversation with the Fireworks whiteboard tutor. Every state change goes through
 * `transition` from lib/live. Capture identity owns mic permission; turn generations reject stale
 * transcription and replies without closing the continuous mic.
 */
export class LiveSession {
  private view: LiveView = {
    state: "idle",
    micOn: false,
    caption: "",
    audio: null,
    latency: null,
    error: "",
    muted: typeof localStorage !== "undefined" && localStorage.getItem(MUTED_KEY) === "1",
    followups: [],
  };
  private history: ChatMessage[] = [];
  private rate = 1;
  private generation = 0;
  private turn: Turn | null = null;
  private capture: Capture | null = null;
  private followups: AbortController | null = null;
  private board: Board;
  private getToken: TokenGetter;
  private onChange: (view: LiveView) => void;
  private options: LiveSessionOptions;

  constructor(board: Board, getToken: TokenGetter, onChange: (view: LiveView) => void, options: LiveSessionOptions = {}) {
    this.board = board;
    this.getToken = getToken;
    this.onChange = onChange;
    this.options = options;
    if (options.history) this.history = [...options.history];
    onChange(this.view);
  }

  /** Replaces the conversation, e.g. after restoring it from the server. */
  restore(messages: ChatMessage[]) {
    this.history = [...messages];
  }

  setRate(rate: number) {
    this.rate = rate;
    this.turn?.speech?.playback.setRate(rate);
  }

  private set(patch: Partial<LiveView>) {
    this.view = { ...this.view, ...patch };
    this.onChange(this.view);
  }

  private dispatch(event: LiveEvent): boolean {
    const next = transition(this.view.state, event, this.view.micOn);
    if (next === null && !(event === "voice" && this.view.state === "listening")) return false;
    const replacesInput = event === "voice" || event === "stop" || event === "submit";
    if (replacesInput) this.cancel();
    if (event === "submit") this.resetCapture();
    this.set({
      state: next ?? this.view.state,
      ...(event === "submit" || event === "stop" ? { micOn: !!this.capture?.mic } : {}),
      ...(event === "submit" || event === "transcribed" ? { latency: null } : {}),
      ...(replacesInput ? { caption: "", audio: null, followups: [] } : {}),
      ...(event === "fail" ? {} : { error: "" }),
    });
    return true;
  }

  /** Drops whatever is in flight: transcription, turn request and queued or playing speech. */
  private cancel() {
    this.generation++;
    this.followups?.abort();
    this.followups = null;
    const turn = this.turn;
    if (!turn) return;
    this.turn = null;
    turn.controller.abort();
    turn.player.stop();
    const text = turn.narration.text.trim();
    if (!turn.done && text) this.history.push({ role: "assistant", content: text });
  }

  start() {
    return this.openMic("continuous");
  }

  stop() {
    this.closeMic();
    if (!this.dispatch("stop")) {
      this.cancel();
      this.set({ micOn: false, caption: "", audio: null, followups: [] });
    }
  }

  /** Returns whether the message was accepted. */
  send(text: string): boolean {
    const content = text.trim();
    if (!content) return false;
    getAudioContext();
    if (!this.dispatch("submit")) return false;
    void this.runTurn(content, "ask");
    return true;
  }

  /** Runs a server-driven turn (lesson `start` / `reteach`) with no learner message. */
  drive(action: "start" | "reteach"): boolean {
    getAudioContext();
    if (!this.dispatch("submit")) return false;
    void this.runTurn("", action);
    return true;
  }

  toggleMute() {
    const muted = !this.view.muted;
    localStorage.setItem(MUTED_KEY, muted ? "1" : "0");
    this.set({ muted });
    const speech = this.turn?.speech;
    if (muted && speech) {
      speech.playback.stop();
      this.set({ audio: null });
      speech.done(false);
    }
  }

  /** Push to talk: opens the mic for one utterance, cutting the tutor off if it is talking. */
  holdStart() {
    void this.openMic("hold");
  }

  /** Ends the held utterance: sends what was recorded and closes the mic. */
  async holdEnd() {
    const capture = this.capture;
    if (capture?.mode !== "hold") return;
    const recording = capture.mic?.recording;
    this.closeMic(false);
    if (!recording) return;
    this.set({ micOn: false });
    await this.finishUtterance(recording);
  }

  /** Cuts the tutor off: back to listening with the mic on, otherwise to idle. */
  interrupt() {
    this.dispatch(this.view.micOn ? "voice" : "stop");
  }

  private async openMic(mode: Capture["mode"]) {
    if (this.capture) return;
    const capture: Capture = { mode, mic: null };
    this.capture = capture;
    let stream: MediaStream | undefined;
    let source: MediaStreamAudioSourceNode | undefined;
    try {
      const context = getAudioContext();
      if (!context || typeof MediaRecorder === "undefined") throw new Error("unsupported");
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      if (this.capture !== capture) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      source = context.createMediaStreamSource(stream);
      const analyser = context.createAnalyser();
      analyser.fftSize = 1024;
      source.connect(analyser);
      const recording = this.record(stream);
      const mic: Mic = { stream, source, analyser, recording, vad: initialVad(), timer: null };
      capture.mic = mic;
      if (mode === "continuous") mic.timer = setInterval(() => this.listenTick(mic), TICK_MS);
    } catch (error) {
      source?.disconnect();
      stream?.getTracks().forEach((track) => track.stop());
      if (this.capture !== capture) return;
      this.capture = null;
      const name = (error as { name?: string } | null)?.name;
      this.set({ error: name === "NotAllowedError" ? "Microphone access was denied" : "Could not start the microphone" });
      return;
    }
    this.set({ micOn: true });
    if (this.capture !== capture) return;
    this.dispatch("start");
    if (mode === "hold") this.dispatch("voice");
  }

  private record(stream: MediaStream): Recording {
    const mime = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"].find((type) => MediaRecorder.isTypeSupported(type));
    const recorder = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
    const chunks: Blob[] = [];
    recorder.ondataavailable = (event) => {
      if (event.data.size) chunks.push(event.data);
    };
    const stopped = new Promise<void>((resolve) => { recorder.onstop = () => resolve(); });
    recorder.start(250);
    return { recorder, chunks, stopped, startedAt: performance.now() };
  }

  private stopRecording({ recorder }: Recording, discard: boolean) {
    if (discard) recorder.ondataavailable = null;
    if (recorder.state !== "inactive") recorder.stop();
  }

  private resetCapture() {
    const capture = this.capture;
    if (!capture?.mic || capture.mode === "hold") {
      this.closeMic();
      return;
    }
    try {
      this.rotateRecording(capture.mic, true);
    } catch {
      this.closeMic();
    }
  }

  private rotateRecording(mic: Mic, discard: boolean) {
    const old = mic.recording;
    mic.recording = this.record(mic.stream);
    mic.vad = initialVad();
    this.stopRecording(old, discard);
    return old;
  }

  private listenTick(mic: Mic) {
    if (this.capture?.mic !== mic) return;
    const samples = new Float32Array(mic.analyser.fftSize);
    mic.analyser.getFloatTimeDomainData(samples);
    let sum = 0;
    for (const sample of samples) sum += sample * sample;
    const rms = Math.sqrt(sum / samples.length);
    const busy = this.view.state === "thinking" || this.view.state === "speaking";
    const step = vadStep(mic.vad, rms, TICK_MS, busy ? BARGE_IN_RMS : SPEECH_RMS);
    mic.vad = step.vad;
    if (step.onset) this.dispatch("voice");
    const idle = !mic.vad.speaking && mic.vad.voicedMs === 0 && performance.now() - mic.recording.startedAt > IDLE_RECORDING_MS;
    if (step.end || idle) {
      try {
        const recorded = this.rotateRecording(mic, !step.end);
        if (step.end) void this.finishUtterance(recorded);
      } catch {
        this.stop();
        this.set({ error: "Could not continue recording" });
      }
    }
  }

  private closeMic(discard = true) {
    const mic = this.capture?.mic;
    this.capture = null;
    if (!mic) return;
    if (mic.timer !== null) clearInterval(mic.timer);
    this.stopRecording(mic.recording, discard);
    mic.source.disconnect();
    mic.stream.getTracks().forEach((track) => track.stop());
  }

  private async finishUtterance(recording: Recording) {
    const generation = this.generation;
    if (!this.dispatch("utterance")) return;
    await recording.stopped;
    if (generation !== this.generation) return;
    const blob = new Blob(recording.chunks, { type: recording.recorder.mimeType || "audio/webm" });
    if (!blob.size) {
      this.dispatch("fail");
      return;
    }
    await this.transcribeTurn(blob, generation);
  }

  private async transcribeTurn(blob: Blob, generation: number) {
    try {
      const token = await this.getToken();
      if (generation !== this.generation) return;
      if (!token) throw new Error("Sign in to talk to the tutor");
      const text = (await transcribe(token, blob)).trim();
      if (generation !== this.generation) return;
      if (!text) {
        this.dispatch("fail");
        return;
      }
      if (this.dispatch("transcribed")) void this.runTurn(text, "ask");
    } catch (error) {
      if (generation !== this.generation) return;
      this.set({ error: error instanceof Error ? error.message : "Could not transcribe" });
      this.dispatch("fail");
    }
  }

  private async runTurn(content: string, action: LiveTurnAction) {
    const generation = this.generation;
    const controller = new AbortController();
    const turn: Turn = {
      controller,
      narration: narration(),
      done: false,
      speech: null,
      player: beatPlayer({
        act: (name, args) => {
          if (this.options.onTool?.(name, args)) return;
          void executeTool(this.board, name, args, controller.signal);
        },
        say: (sentence, done) => {
          const finish = (spoken: boolean) => {
            if (turn !== this.turn) return;
            if (turn.speech?.done === finish) turn.speech = null;
            done(spoken);
          };
          if (this.view.muted) {
            if (turn === this.turn) {
              this.set({ caption: sentence, audio: null });
              this.dispatch("audio");
            }
            done(false);
            return { stop() {} };
          }
          const playback = streamSpeech(sentence, this.getToken, {
            onStart: () => {
              if (turn !== this.turn) return;
              this.set({ caption: sentence, audio: playback });
              this.dispatch("audio");
            },
            onEnd: () => finish(true),
            onError: () => {
              // No voice: show the sentence as a plain caption for its reading time instead.
              if (turn === this.turn) {
                this.set({ caption: sentence, audio: null });
                this.dispatch("audio");
              }
              finish(false);
            },
          });
          playback.setRate(this.rate);
          turn.speech = { playback, done: finish };
          return playback;
        },
        drained: () => {
          if (turn !== this.turn) return;
          this.turn = null;
          this.dispatch("drained");
          this.options.onDrained?.(action);
        },
      }),
    };
    this.turn = turn;
    if (action === "ask") this.history.push({ role: "user", content });
    const live = () => generation === this.generation;
    try {
      const token = await this.getToken();
      if (!live()) return;
      if (!token) throw new Error("Sign in to talk to the tutor");
      const board = describeBoard(this.board);
      const body = this.options.turnBody
        ? this.options.turnBody({ history: this.history, board, action, message: content })
        : { messages: this.history, board };
      if (!live()) return;
      const res = await fetch(this.options.turnUrl ?? `${API_URL}/api/live/turn`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify(body),
        signal: turn.controller.signal,
      });
      if (!live()) {
        void res.body?.cancel().catch(() => {});
        return;
      }
      if (res.status === 409) {
        this.cancel();
        this.dispatch("fail");
        this.options.onConflict?.();
        return;
      }
      if (!res.ok || !res.body) throw new Error(`The tutor is unavailable (${res.status})`);
      const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
      const feed = sseParser();
      for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) {
        if (!live()) return;
        for (const event of feed(chunk.value)) {
          if (!live()) return;
          if (event.type === "text" || event.type === "tool_call") {
            turn.player.push(turn.narration.feed(event));
          } else if (event.type === "done") {
            turn.done = true;
            this.history.push(...event.messages);
            this.set({ latency: { model: event.model, firstTokenMs: event.first_token_ms, totalMs: event.total_ms } });
            if (live()) void this.fetchFollowups(token);
          } else {
            throw new Error(event.message);
          }
        }
      }
      if (!live()) return;
      turn.player.push(turn.narration.end());
      turn.player.finish();
    } catch (error) {
      if (!live()) return;
      this.cancel();
      this.set({ error: error instanceof Error ? error.message : "The tutor failed" });
      this.dispatch("fail");
    }
  }

  /** Runs alongside the turn's speech; any failure just leaves no suggestions. */
  private async fetchFollowups(token: string) {
    const controller = new AbortController();
    this.followups = controller;
    try {
      const res = await fetch(`${API_URL}/api/live/followups`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ messages: this.history, board: describeBoard(this.board) }),
        signal: controller.signal,
      });
      const { suggestions } = res.ok ? ((await res.json()) as { suggestions?: unknown }) : {};
      if (this.followups !== controller || !Array.isArray(suggestions)) return;
      this.set({ followups: suggestions.filter((s): s is string => typeof s === "string") });
    } catch {
      // Aborted by the next turn, or the request failed.
    }
  }
}
