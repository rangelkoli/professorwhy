import assert from "node:assert/strict";
import { test } from "node:test";

import {
  changeMaximum,
  changeReading,
  clampSimulationProgress,
  motionMaximumDistance,
  motionReading,
  transferPosition,
} from "./simulation.ts";

test("motion readings use speed, acceleration, elapsed time, and shared final distance", () => {
  const simulation = {
    kind: "motion",
    seconds: 2,
    tracks: [
      { label: "Cart", object: "cart", speed: 2, acceleration: 4 },
      { label: "Ball", object: "ball", speed: 0, acceleration: 2 },
    ],
  };
  assert.deepEqual(motionReading(simulation.tracks[0], 2, 0.5), { elapsed: 1, distance: 4, speed: 6 });
  assert.equal(motionMaximumDistance(simulation), 12);
});

test("change tracks interpolate on a common value scale", () => {
  const simulation = {
    kind: "change",
    unit: "m/s",
    tracks: [
      { label: "Fast", start: 0, end: 30 },
      { label: "Slow", start: 10, end: 20 },
    ],
  };
  assert.equal(changeReading(simulation.tracks[0], 0.5), 15);
  assert.equal(changeReading(simulation.tracks[1], 0.5), 15);
  assert.equal(changeMaximum(simulation), 30);
});

test("transfer progress advances through each ordered stop", () => {
  assert.deepEqual(transferPosition(0, 4), { segment: 0, progress: 0 });
  assert.deepEqual(transferPosition(0.25, 4), { segment: 0, progress: 0.75 });
  assert.deepEqual(transferPosition(0.5, 4), { segment: 1, progress: 0.5 });
  assert.deepEqual(transferPosition(1, 4), { segment: 2, progress: 1 });
});

test("simulation progress clamps and handles a non-finite input", () => {
  assert.equal(clampSimulationProgress(-1), 0);
  assert.equal(clampSimulationProgress(2), 1);
  assert.equal(clampSimulationProgress(Number.NaN), 0);
});
