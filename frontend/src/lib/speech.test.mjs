import assert from "node:assert/strict";
import { setImmediate } from "node:timers/promises";
import { test } from "node:test";

import { listen } from "./speech.ts";

let mic;

function microphone(t) {
  const timers = new Map();
  let nextTimer = 0;
  let now = 0;
  const events = [];
  const stoppedTracks = [];
  const recorders = [];
  const pendingStops = [];
  const constraints = [];
  let grant;
  const permission = new Promise((resolve) => { grant = resolve; });
  const audio = new Blob(["before onset"]);
  const mockGlobal = (name, value) => {
    const original = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, value });
    t.after(() => {
      if (original) Object.defineProperty(globalThis, name, original);
      else delete globalThis[name];
    });
  };
  mockGlobal("window", {
    setInterval: (tick, ms) => {
      timers.set(++nextTimer, { tick, ms });
      return nextTimer;
    },
    clearInterval: (id) => timers.delete(id),
  });
  mockGlobal("navigator", {
    mediaDevices: { getUserMedia: (options) => { constraints.push(options); return permission; } },
  });
  mockGlobal("AudioContext", class {
    resume = async () => {};
    createAnalyser = () => ({ getFloatTimeDomainData: (samples) => samples.fill(mic.rms) });
    createMediaStreamSource = () => ({ connect: () => {}, disconnect: () => mic.events.push("disconnect") });
  });
  mockGlobal("MediaRecorder", class {
    state = "inactive";
    mimeType = "audio/webm";
    constructor() { recorders.push(this); }
    start() { this.state = "recording"; }
    stop() {
      assert.equal(this.state, "recording");
      this.state = "inactive";
      pendingStops.push(() => {
        this.ondataavailable?.({ data: new Blob([" after onset"]) });
        this.onstop?.();
      });
    }
  });
  t.mock.method(performance, "now", () => now);
  mic = {
    rms: 0,
    events,
    timers,
    constraints,
    recorders,
    stoppedTracks,
    grant: async () => {
      grant({ getTracks: () => [{ stop: () => stoppedTracks.push(true) }] });
      await setImmediate();
    },
    sample: (rms, count = 1) => {
      mic.rms = rms;
      for (let i = 0; i < count; i++) {
        for (const { tick, ms } of timers.values()) {
          now += ms;
          tick();
        }
      }
    },
    beforeOnset: () => recorders.at(-1).ondataavailable({ data: audio }),
    flush: () => pendingStops.splice(0).forEach((stop) => stop()),
  };
  return mic;
}

function capture(events, options) {
  return listen(
    (audio) => events.push(audio),
    () => events.push("end"),
    (message) => assert.fail(message),
    options,
  );
}

test("stays armed past the idle timeout, rejects isolated spikes, and retains candidate audio", async (t) => {
  const input = microphone(t);
  const heard = [];
  capture(heard, { onVoiceStart: () => heard.push("onset") });
  await input.grant();
  input.sample(0, 800);
  assert.equal(input.recorders.length, 0);
  assert.deepEqual(input.stoppedTracks, []);
  for (let i = 0; i < 4; i++) {
    input.sample(0.08);
    input.sample(0);
  }
  input.flush();
  assert.deepEqual(heard, []);
  input.sample(0.08);
  input.beforeOnset();
  input.sample(0.08, 3);
  assert.deepEqual(heard, ["onset"]);
  assert.equal(input.recorders.at(-1).state, "recording");
  assert.deepEqual(input.stoppedTracks, []);
  input.sample(0, 45);
  input.flush();
  assert.deepEqual(heard, ["onset"]);
  input.sample(0);
  input.flush();
  assert.equal(await heard[1].text(), "before onset after onset");
  assert.equal(heard[2], "end");
  assert.equal(input.timers.size, 0);
  assert.deepEqual(input.stoppedTracks, [true]);
  assert.deepEqual(input.events, ["disconnect"]);
});

test("requires stronger sustained voice over playback and suppresses its short tail", async (t) => {
  const input = microphone(t);
  const heard = [];
  let playing = true;
  const handle = capture(heard, { isPlaybackActive: () => playing, onVoiceStart: () => heard.push("onset") });
  await input.grant();
  assert.deepEqual(input.constraints, [{ audio: { echoCancellation: true, noiseSuppression: true } }]);
  input.sample(0.04, 30);
  assert.equal(input.recorders.length, 0);
  playing = false;
  input.sample(0.04, 5);
  assert.deepEqual(heard, []);
  playing = true;
  input.sample(0.09, 6);
  assert.deepEqual(heard, []);
  input.sample(0.09);
  assert.deepEqual(heard, ["onset"]);
  handle.finish();
  handle.stop();
  input.flush();
  assert.deepEqual(heard, ["onset"]);
  assert.deepEqual(input.stoppedTracks, [true]);
});

test("one-shot input keeps manual finish and its no-speech timeout", async (t) => {
  const input = microphone(t);
  const heard = [];
  capture(heard);
  await input.grant();
  assert.deepEqual(input.constraints, [{ audio: true }]);
  assert.equal(input.recorders[0].state, "recording");
  input.sample(0, 81);
  input.flush();
  assert.deepEqual(heard, ["end"]);
  const handle = capture(heard);
  await setImmediate();
  input.beforeOnset();
  handle.finish();
  input.flush();
  assert.equal(await heard[1].text(), "before onset after onset");
  assert.equal(heard[2], "end");
  assert.deepEqual(input.stoppedTracks, [true, true]);
});

test("stop before permission resolves closes late tracks without callbacks", async (t) => {
  const input = microphone(t);
  const heard = [];
  capture(heard, { onVoiceStart: () => heard.push("onset") }).stop();
  await input.grant();
  assert.deepEqual(input.stoppedTracks, [true]);
  assert.deepEqual(heard, []);
  assert.equal(input.timers.size, 0);
  assert.equal(input.recorders.length, 0);
});
