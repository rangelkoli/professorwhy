import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { setImmediate } from "node:timers/promises";
import { test } from "node:test";

const sessionUrl = new URL("./live-session.ts", import.meta.url).href;
const stub = (source) => `data:text/javascript,${encodeURIComponent(source)}`;
const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (context.parentURL === sessionUrl) {
      if (specifier === "./tools") {
        return next(stub('export const describeBoard = () => "board"; export const executeTool = () => {};'), context);
      }
      if (specifier === "@/lib/voice-player") {
        return next(stub("export const streamSpeech = (...args) => globalThis.fakeLiveSpeech(...args);"), context);
      }
      if (specifier.startsWith("@/lib/")) {
        return next(new URL(`../../lib/${specifier.slice(6)}.ts`, sessionUrl).href, context);
      }
    }
    return next(specifier, context);
  },
});
const { LiveSession } = await import(sessionUrl);
hooks.deregister();

function deferred() {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
}

const stream = () => {
  const track = { stopped: false, stop() { this.stopped = true; } };
  return { track, getTracks: () => [track] };
};
const turnResponse = () => new Response(
  'data: {"type":"text","delta":"The tutor is talking. A second sentence follows."}\n\n' +
  'data: {"type":"done","messages":[],"model":"fake","first_token_ms":1,"total_ms":2}\n\n',
);

function setup(t, options = {}) {
  const recorders = [];
  const audio = [];
  const turns = [];
  const blobs = [];
  let view;
  let amplitude = 0;
  let tick;
  let permissions = 0;
  const replace = (key, value) => {
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() => descriptor ? Object.defineProperty(globalThis, key, descriptor) : delete globalThis[key]);
  };
  replace("localStorage", { getItem: () => null });
  replace("navigator", { mediaDevices: { getUserMedia: () => {
    permissions++;
    return options.permission?.() ?? Promise.resolve(stream());
  } } });
  replace("fakeLiveLevel", () => amplitude);
  replace("AudioContext", class {
    resume() { return Promise.resolve(); }
    createMediaStreamSource() { return { connect() {}, disconnect() {} }; }
    createAnalyser() { return { getFloatTimeDomainData: (samples) => samples.fill(globalThis.fakeLiveLevel()) }; }
  });
  replace("MediaRecorder", class {
    static isTypeSupported() { return true; }
    mimeType = "audio/webm";
    state = "inactive";
    constructor(input) { this.input = input; recorders.push(this); }
    start() { this.state = "recording"; }
    stop() { assert.equal(this.state, "recording"); this.state = "inactive"; }
    chunk(text) { this.ondataavailable?.({ data: new Blob([text]) }); }
    finish(text) { this.chunk(text); this.onstop?.(); }
  });
  const { setInterval, clearInterval } = globalThis;
  const captureTimer = Symbol("capture timer");
  replace("setInterval", (callback, delay, ...args) => {
    if (delay !== 50) return setInterval(callback, delay, ...args);
    tick = callback;
    return captureTimer;
  });
  replace("clearInterval", (timer) => {
    if (timer === captureTimer) tick = undefined;
    else clearInterval(timer);
  });
  replace("fakeLiveSpeech", (_sentence, _getToken, handlers) => {
    const playback = { rate: 1, setRate(rate) { this.rate = rate; }, stopped: false, stop() { this.stopped = true; } };
    audio.push({ handlers, playback });
    queueMicrotask(handlers.onStart);
    return playback;
  });
  replace("fetch", async (url, init) => {
    if (url.endsWith("/api/stt")) {
      const text = await init.body.text();
      blobs.push(text);
      return options.transcription?.(text) ?? Response.json({ text });
    }
    if (url.endsWith("/api/live/followups")) return options.followups?.() ?? Response.json({ suggestions: [] });
    assert.match(url, /\/api\/live\/turn$/);
    turns.push({ body: JSON.parse(init.body), signal: init.signal });
    return options.turnResponse?.() ?? turnResponse();
  });
  const session = new LiveSession({}, options.token ?? (async () => "token"), (next) => { view = next; }, options);
  function sample(value, count) {
    amplitude = value;
    for (let i = 0; i < count; i++) tick?.();
  }
  return {
    session, recorders, audio, turns, blobs, sample,
    get view() { return view; },
    get permissions() { return permissions; },
  };
}

test("Talk keeps one stream and sustained barge-in stops playback before final STT data", async (t) => {
  const followups = deferred();
  const h = setup(t, { followups: () => followups.promise });
  await h.session.start();
  h.sample(0.08, 4);
  h.recorders[0].chunk("first ");
  h.sample(0, 14);
  h.recorders[1].chunk("second ");
  assert.equal(h.blobs.length, 0);
  h.recorders[0].finish("question");
  await setImmediate();
  assert.deepEqual(h.blobs, ["first question"]);
  assert.equal(h.view.state, "speaking", JSON.stringify(h.view));
  const speech = h.audio[0];
  h.sample(0.03, 6);
  h.sample(0.08, 3);
  assert.equal(speech.playback.stopped, false);
  h.sample(0.08, 1);
  assert.equal(speech.playback.stopped, true);
  assert.equal(h.turns[0].signal.aborted, true);
  assert.equal(h.view.state, "listening");
  assert.equal(h.blobs.length, 1);
  speech.handlers.onStart();
  followups.resolve(Response.json({ suggestions: ["stale suggestion"] }));
  await setImmediate();
  assert.equal(h.view.state, "listening");
  assert.deepEqual(h.view.followups, []);
  h.sample(0, 14);
  h.recorders[1].finish("question");
  await setImmediate();
  assert.deepEqual(h.blobs, ["first question", "second question"]);
  assert.equal(h.turns[1].body.messages.at(-1).content, "second question");
  assert.equal(h.permissions, 1);
  assert.equal(h.view.micOn, true);
  h.session.stop();
});

test("Stop and typed submit invalidate delayed permission without reopening the mic", async (t) => {
  const permission = deferred();
  const nextPermission = deferred();
  let openings = 0;
  const h = setup(t, { permission: () => (++openings === 1 ? permission : nextPermission).promise });
  const first = h.session.start();
  const duplicate = h.session.start();
  h.session.stop();
  const second = h.session.start();
  assert.equal(h.session.send("typed"), true);
  const stale = stream();
  const other = stream();
  permission.resolve(stale);
  nextPermission.resolve(other);
  await Promise.all([first, duplicate, second]);
  assert.equal(h.permissions, 2);
  assert.ok(stale.track.stopped && other.track.stopped);
  assert.equal(h.recorders.length, 0);
  assert.equal(h.view.micOn, false);
  h.session.stop();
});

test("typed input discards the active voice capture and late recorder events cannot resurrect it", async (t) => {
  const h = setup(t);
  await h.session.start();
  h.sample(0.08, 4);
  h.recorders[0].chunk("discarded");
  h.session.send("typed");
  h.recorders[0].finish("late");
  h.sample(0, 14);
  await setImmediate();
  assert.deepEqual(h.blobs, []);
  assert.equal(h.view.micOn, true);
  assert.equal(h.turns[0].body.messages.at(-1).content, "typed");
  h.sample(0.08, 4);
  h.sample(0, 14);
  assert.equal(h.view.state, "transcribing");
  const stopped = h.recorders.at(-2);
  h.session.stop();
  await h.session.start();
  stopped.finish("too late after stop");
  await setImmediate();
  assert.deepEqual(h.blobs, []);
  assert.equal(h.view.state, "listening");
  h.session.stop();
});

test("new voice and typed input supersede in-flight transcription and stale conflict responses", async (t) => {
  const stt = deferred();
  const oldTurn = deferred();
  let requested = 0;
  let conflicts = 0;
  const h = setup(t, {
    transcription: (text) => text === "stale voice" ? stt.promise : Response.json({ text }),
    turnResponse: () => ++requested === 1 ? oldTurn.promise : turnResponse(),
    onConflict: () => { conflicts++; },
  });
  await h.session.start();
  h.sample(0.08, 4);
  h.sample(0, 14);
  h.recorders[0].finish("stale voice");
  await setImmediate();
  assert.deepEqual(h.blobs, ["stale voice"], JSON.stringify(h.view));
  h.sample(0.08, 4);
  assert.equal(h.view.state, "listening");
  stt.resolve(Response.json({ text: "stale voice" }));
  await setImmediate();
  assert.equal(h.turns.length, 0);
  h.sample(0, 14);
  h.recorders[1].finish("new voice");
  await setImmediate();
  assert.equal(h.turns[0].body.messages.at(-1).content, "new voice");
  h.session.send("typed override");
  oldTurn.resolve(new Response(null, { status: 409 }));
  await setImmediate();
  assert.equal(h.turns[0].signal.aborted, true);
  assert.equal(h.turns[1].body.messages.at(-1).content, "typed override");
  assert.equal(h.turns[1].signal.aborted, false);
  assert.equal(conflicts, 0);
  assert.equal(h.view.state, "speaking", JSON.stringify(h.view));
  h.session.stop();
});

test("Space submits only on release, including the last recorder chunk, and closes the stream", async (t) => {
  const h = setup(t);
  h.session.send("initial");
  await setImmediate();
  h.session.holdStart();
  await setImmediate();
  assert.equal(h.audio[0].playback.stopped, true, JSON.stringify(h.view));
  h.recorders[0].chunk("held ");
  assert.equal(h.view.micOn, true);
  h.sample(0.08, 4);
  h.sample(0, 14);
  assert.equal(h.recorders.length, 1);
  assert.deepEqual(h.blobs, []);
  const released = h.session.holdEnd();
  await setImmediate();
  h.recorders[0].finish("question");
  await released;
  await setImmediate();
  assert.deepEqual(h.blobs, ["held question"]);
  assert.equal(h.turns[1].body.messages.at(-1).content, "held question");
  assert.equal(h.recorders[0].input.track.stopped, true);
  assert.equal(h.view.micOn, false);
  h.session.stop();
});

test("a newer utterance cannot be sent by the earlier recorder's late stop event", async (t) => {
  const h = setup(t);
  await h.session.start();
  h.sample(0.08, 4);
  h.sample(0, 14);
  assert.equal(h.view.state, "transcribing");
  h.sample(0.08, 4);
  assert.equal(h.view.state, "listening");
  h.sample(0, 14);
  h.recorders[0].finish("stale question");
  await setImmediate();
  assert.deepEqual(h.blobs, []);
  assert.equal(h.view.state, "transcribing");
  h.recorders[1].finish("latest question");
  await setImmediate();
  assert.deepEqual(h.blobs, ["latest question"]);
  h.session.stop();
});

test("Stop supersedes voice and turn operations still waiting for an auth token", async (t) => {
  const token = deferred();
  const h = setup(t, { token: () => token.promise });
  await h.session.start();
  h.sample(0.08, 4);
  h.sample(0, 14);
  h.recorders[0].finish("voice waiting for token");
  await setImmediate();
  h.session.send("typed waiting for token");
  h.session.stop();
  token.resolve("token");
  await setImmediate();
  assert.deepEqual(h.blobs, []);
  assert.deepEqual(h.turns, []);
  assert.equal(h.view.state, "idle");
});

test("releasing Space before permission arrives does not leave an open mic", async (t) => {
  const permission = deferred();
  const h = setup(t, { permission: () => permission.promise });
  h.session.holdStart();
  await h.session.holdEnd();
  const late = stream();
  permission.resolve(late);
  await setImmediate();
  assert.equal(late.track.stopped, true);
  assert.equal(h.recorders.length, 0);
  assert.equal(h.view.micOn, false);
  assert.equal(h.view.state, "idle");
});

test("speech onset cancels pending followups even after playback has drained", async (t) => {
  const followups = deferred();
  const h = setup(t, { followups: () => followups.promise });
  await h.session.start();
  h.session.send("initial");
  await setImmediate();
  h.audio[0].handlers.onEnd();
  await setImmediate();
  h.audio[1].handlers.onEnd();
  assert.equal(h.view.state, "listening");
  h.sample(0.08, 4);
  followups.resolve(Response.json({ suggestions: ["stale suggestion"] }));
  await setImmediate();
  assert.deepEqual(h.view.followups, []);
  h.session.stop();
});

test("lesson speed follows the current sentence and the next without restarting the turn", async (t) => {
  const h = setup(t);
  t.after(() => h.session.stop());
  h.session.setRate(0.75);
  h.session.drive("start");
  await setImmediate();
  assert.equal(h.audio[0].playback.rate, 0.75);
  h.session.setRate(1.5);
  assert.equal(h.audio[0].playback.rate, 1.5);
  assert.equal(h.audio[0].playback.stopped, false);
  h.audio[0].handlers.onEnd();
  await setImmediate();
  assert.equal(h.audio[1].playback.rate, 1.5);
  assert.equal(h.turns.length, 1);
});
