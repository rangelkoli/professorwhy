import assert from "node:assert/strict";
import { setImmediate } from "node:timers/promises";
import { test } from "node:test";

import { pcm16ToFloat32, streamSpeech } from "./voice-player.ts";

test("pcm16ToFloat32 converts little-endian samples", () => {
  const bytes = new Uint8Array([0x00, 0x40, 0x00, 0xc0]);
  const { samples, carry } = pcm16ToFloat32(bytes, null);
  assert.equal(carry, null);
  assert.equal(samples.length, 2);
  assert.equal(samples[0], 0.5);
  assert.equal(samples[1], -0.5);
});

test("pcm16ToFloat32 carries an odd trailing byte into the next chunk", () => {
  const first = pcm16ToFloat32(new Uint8Array([0x00, 0x40, 0x34]), null);
  assert.equal(first.samples.length, 1);
  assert.equal(first.samples[0], 0.5);
  assert.deepEqual(first.carry, new Uint8Array([0x34]));
  const second = pcm16ToFloat32(new Uint8Array([0x12]), first.carry);
  assert.equal(second.carry, null);
  assert.equal(second.samples.length, 1);
  assert.equal(second.samples[0], 0x1234 / 32768);
});

test("streamSpeech watchdog aborts fetch and ignores late chunks", async (t) => {
  t.mock.timers.enable({ apis: ["setInterval", "setTimeout"] });
  let createdSources = 0;
  let capturedSignal = null;
  let ended = 0;
  let chunkController = null;

  const fakeContext = {
    state: "running",
    currentTime: 0,
    destination: {},
    resume: async () => {},
    createBuffer: (_channels, length) => ({ duration: length / 24000, copyToChannel: () => {} }),
    createBufferSource: () => {
      createdSources++;
      return { buffer: null, onended: null, connect: () => {}, disconnect: () => {}, start: () => {}, stop: () => {} };
    },
    createGain: () => ({ connect: () => {}, disconnect: () => {} }),
    createAnalyser: () => ({ fftSize: 256, frequencyBinCount: 128, getFloatTimeDomainData: () => {}, connect: () => {}, disconnect: () => {} }),
  };

  const origAudioContext = globalThis.AudioContext;
  const origWindow = globalThis.window;
  const origFetch = globalThis.fetch;
  const origRaf = globalThis.requestAnimationFrame;
  const origCaf = globalThis.cancelAnimationFrame;

  globalThis.AudioContext = function () { return fakeContext; };
  globalThis.window = { AudioContext: globalThis.AudioContext };
  globalThis.requestAnimationFrame = () => 1;
  globalThis.cancelAnimationFrame = () => {};
  globalThis.fetch = async (_url, init) => {
    capturedSignal = init.signal;
    const body = new ReadableStream({
      start(controller) {
        chunkController = controller;
        controller.enqueue(new Uint8Array([0x00, 0x40, 0x00, 0x40]));
      },
    });
    return new Response(body, { status: 200 });
  };
  t.after(() => {
    globalThis.AudioContext = origAudioContext;
    globalThis.window = origWindow;
    globalThis.fetch = origFetch;
    globalThis.requestAnimationFrame = origRaf;
    globalThis.cancelAnimationFrame = origCaf;
  });

  streamSpeech("hello", async () => "token", {
    onStart: () => {},
    onEnd: () => { ended++; },
    onError: () => assert.fail("unexpected error"),
  });

  await setImmediate();
  assert.equal(createdSources, 1);

  fakeContext.state = "suspended";
  for (let i = 0; i < 22; i++) {
    t.mock.timers.tick(250);
    await Promise.resolve();
  }
  assert.equal(ended, 1);
  assert.equal(capturedSignal.aborted, true);

  try {
    chunkController.enqueue(new Uint8Array([0x00, 0x40, 0x00, 0x40]));
  } catch {}
  await setImmediate();
  assert.equal(createdSources, 1);
});
