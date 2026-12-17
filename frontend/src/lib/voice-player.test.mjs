import assert from "node:assert/strict";
import { test } from "node:test";

import { pcm16ToFloat32 } from "./voice-player.ts";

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
