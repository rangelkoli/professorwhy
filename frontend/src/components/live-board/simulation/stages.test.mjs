import assert from "node:assert/strict";
import { test } from "node:test";

import { GRACE, heldTime, parseStages, stageAt } from "./stages.ts";

test("stageAt splits progress into equal shares", () => {
  assert.deepEqual(stageAt(0, 4), { stage: 0, stageProgress: 0 });
  assert.equal(stageAt(0.2499, 4).stage, 0);
  assert.deepEqual(stageAt(0.25, 4), { stage: 1, stageProgress: 0 });
  assert.equal(stageAt(0.999, 4).stage, 3);
  assert.deepEqual(stageAt(1, 4), { stage: 3, stageProgress: 1 });
  assert.deepEqual(stageAt(0.4, 0), { stage: 0, stageProgress: 0.4 });
});

test("parseStages trims, drops empties, and caps captions", () => {
  assert.deepEqual(parseStages("nope"), []);
  assert.deepEqual(parseStages(["  a ", "", 3, "   ", "b"]), ["a", "b"]);
  const many = parseStages(Array.from({ length: 12 }, (_, i) => `${i}`.padEnd(120, "x")));
  assert.equal(many.length, 8);
  assert.equal(many[0].length, 90);
});

test("heldTime plays the held stage once, holds its last frame, then resumes the loop", () => {
  const data = { held: 1, stages: ["a", "b", "c", "d"], duration: 8, paused: false, start: 1000, speed: 1 };
  const at = (seconds, over = {}) => heldTime({ ...data, ...over }, 1000 + seconds * 1000);
  assert.equal(at(-5), 2);
  assert.equal(at(1), 3);
  assert.equal(at(2 + GRACE), 2 + 2 * 0.999);
  assert.equal(at(3 + GRACE), 5);
  assert.equal(at(9 + GRACE), 3);
  assert.equal(at(1, { speed: 2 }), 2 + 2 * 0.999);
});

test("heldTime holds the last stage forever and shows a finished stage when paused", () => {
  const data = { held: 3, stages: ["a", "b", "c", "d"], duration: 8, paused: false, start: 0, speed: 1 };
  assert.equal(heldTime(data, 1000), 7);
  assert.equal(heldTime(data, 1e9), 6 + 2 * 0.999);
  assert.equal(heldTime({ ...data, held: 0, paused: true }, 1e9), 2 * 0.999);
});
