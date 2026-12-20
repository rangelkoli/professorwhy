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

const fakeContext = {};

function setupPlayback(t, firstChunk) {
  t.mock.timers.enable({ apis: ["setInterval", "setTimeout"] });
  const sources = [];
  let capturedSignal = null;
  let ended = 0;
  let chunkController = null;

  Object.assign(fakeContext, {
    state: "running",
    currentTime: 0,
    destination: {},
    resume: async () => {},
    createBuffer: (_channels, length) => ({ duration: length / 24000, copyToChannel(samples) { this.samples = samples; } }),
    createBufferSource: () => {
      const source = {
        playbackRate: { value: 1 },
        connect() {},
        disconnect() {},
        start(at) { this.at = at; },
        stop() { this.stopped = true; },
      };
      sources.push(source);
      return source;
    },
    createGain: () => ({ connect: () => {}, disconnect: () => {} }),
    createAnalyser: () => ({ fftSize: 256, frequencyBinCount: 128, getFloatTimeDomainData: () => {}, connect: () => {}, disconnect: () => {} }),
  });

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
        controller.enqueue(firstChunk);
      },
    });
    return new Response(body, { status: 200 });
  };
  t.after(() => {
    playback.stop();
    globalThis.AudioContext = origAudioContext;
    globalThis.window = origWindow;
    globalThis.fetch = origFetch;
    globalThis.requestAnimationFrame = origRaf;
    globalThis.cancelAnimationFrame = origCaf;
  });

  const playback = streamSpeech("hello", async () => "token", {
    onStart: () => {},
    onEnd: () => { ended++; },
    onError: () => assert.fail("unexpected error"),
  });

  return {
    sources, playback,
    get controller() { return chunkController; },
    get signal() { return capturedSignal; },
    get ended() { return ended; },
  };
}

test("streamSpeech watchdog aborts fetch and ignores late chunks", async (t) => {
  const h = setupPlayback(t, new Uint8Array([0x00, 0x40, 0x00, 0x40]));
  await setImmediate();
  assert.equal(h.sources.length, 1);

  fakeContext.state = "suspended";
  for (let i = 0; i < 22; i++) {
    t.mock.timers.tick(250);
    await Promise.resolve();
  }
  assert.equal(h.ended, 1);
  assert.equal(h.signal.aborted, true);

  try {
    h.controller.enqueue(new Uint8Array([0x00, 0x40, 0x00, 0x40]));
  } catch {}
  await setImmediate();
  assert.equal(h.sources.length, 1);
});

const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 0.00005, `${actual} != ${expected}`);

for (const rate of [0.75, 1, 1.25, 1.5]) {
  test(`streamed speech at ${rate}x preserves a 440 Hz tone`, async (t) => {
    const tone = Int16Array.from({ length: 24000 }, (_, i) => 16000 * Math.sin(2 * Math.PI * 440 * i / 24000));
    const bytes = new Uint8Array(tone.buffer);
    const h = setupPlayback(t, bytes.subarray(0, 10001));
    h.playback.setRate(rate);
    await setImmediate();
    for (let i = 10001; i < bytes.length; i += 997) h.controller.enqueue(bytes.subarray(i, i + 997));
    h.controller.close();
    await setImmediate();
    let elapsed = 0;
    let crossings = 0;
    let previous = 0;
    for (const source of h.sources) {
      close(source.at, h.sources[0].at + elapsed);
      elapsed += source.buffer.duration / source.playbackRate.value;
      for (const sample of source.buffer.samples) {
        if (previous < 0 && sample >= 0) crossings++;
        previous = sample;
      }
    }
    close(elapsed, 1 / rate);
    const pitch = crossings / elapsed;
    assert.ok(Math.abs(pitch - 440) < 6, `measured ${pitch} Hz`);
  });
}

test("speed changes keep queued speech contiguous and captions on the spoken word", async (t) => {
  const second = new Uint8Array(48000);
  const h = setupPlayback(t, second);
  const { playback, sources } = h;
  playback.setRate(1.25);
  await setImmediate();
  h.controller.enqueue(second);
  await setImmediate();
  fakeContext.currentTime = sources[0].at + 0.4;
  close(playback.currentTime, 0.5);
  playback.setRate(0.75);
  close(playback.currentTime, 0.5);
  h.controller.enqueue(second);
  h.controller.close();
  await setImmediate();
  const active = sources.filter((source) => !source.stopped);
  let cursor = fakeContext.currentTime;
  for (const source of active) {
    close(source.at, cursor);
    assert.equal(source.playbackRate.value, 1);
    cursor += source.buffer.duration;
  }
  close(cursor, fakeContext.currentTime + 2.5 / 0.75);
  fakeContext.currentTime += 2;
  close(playback.currentTime, 2);
  assert.equal(playback.duration, 3);
  for (const source of active) source.onended();
  assert.equal(h.ended, 1);
});

test("changing speed before playback and during a network gap keeps the caption clock still", async (t) => {
  const chunk = new Uint8Array(48000);
  const h = setupPlayback(t, chunk);
  await setImmediate();
  h.playback.setRate(1.5);
  assert.equal(h.playback.currentTime, 0);
  const first = h.sources.at(-1);
  fakeContext.currentTime = first.at + 1;
  first.onended();
  const position = h.playback.currentTime;
  assert.ok(position > 0.7 && position <= 1);
  h.playback.setRate(0.75);
  close(h.playback.currentTime, position);
  h.controller.enqueue(chunk);
  await setImmediate();
  const next = h.sources.find((source) => !source.stopped && source.at >= fakeContext.currentTime);
  close(h.playback.currentTime, position);
  fakeContext.currentTime = next.at + 0.5;
  close(h.playback.currentTime, position + 0.375);
});

test("a mid-sentence change after download keeps the final voiced sound", async (t) => {
  const pcm = new Int16Array(24000);
  for (let i = 21600; i < pcm.length; i++) pcm[i] = 16000 * Math.sin(2 * Math.PI * 220 * i / 24000);
  const h = setupPlayback(t, new Uint8Array(pcm.buffer));
  await setImmediate();
  h.controller.close();
  await setImmediate();
  fakeContext.currentTime = h.sources[0].at + 0.4;
  h.playback.setRate(1.5);
  const remaining = h.sources.filter((source) => !source.stopped);
  close(remaining[0].at, fakeContext.currentTime);
  close(remaining.at(-1).at + remaining.at(-1).buffer.duration, fakeContext.currentTime + 0.4);
  const output = remaining.flatMap((source) => Array.from(source.buffer.samples));
  assert.ok(output.slice(-1200).some((sample) => Math.abs(sample) > 0.2));
  assert.ok(output.slice(0, 4800).every((sample) => sample === 0));
});
