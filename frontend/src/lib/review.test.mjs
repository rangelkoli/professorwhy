import assert from "node:assert/strict";
import { test } from "node:test";

import { dueCount, dueLabel, isDue, nextDue } from "./review.ts";

const now = new Date(2026, 11, 16, 10, 0, 0);
const at = (ms) => new Date(now.getTime() + ms).toISOString();
const H = 3_600_000;

test("isDue treats missing and invalid times as due", () => {
  assert.equal(isDue(null, now), true);
  assert.equal(isDue(undefined, now), true);
  assert.equal(isDue("nonsense", now), true);
  assert.equal(isDue(at(0), now), true);
  assert.equal(isDue(at(-H), now), true);
  assert.equal(isDue(at(1), now), false);
});

test("dueLabel covers legacy, overdue, soon, tomorrow and later", () => {
  assert.equal(dueLabel(null, now), "Due now");
  assert.equal(dueLabel(at(-30 * 60_000), now), "Due now");
  assert.equal(dueLabel(at(-3 * H), now), "Overdue 3h");
  assert.equal(dueLabel(at(-26 * H), now), "Overdue 1d");
  assert.equal(dueLabel(at(20 * 60_000), now), "Due in 20m");
  assert.equal(dueLabel(at(3 * H), now), "Due in 3h");
  assert.equal(dueLabel(new Date(2026, 11, 16, 22, 0).toISOString(), now), "Due today");
  assert.equal(dueLabel(new Date(2026, 11, 17, 8, 0).toISOString(), now), "Due tomorrow");
  assert.equal(dueLabel(new Date(2026, 11, 19, 8, 0).toISOString(), now), "Due in 3d");
});

test("dueCount counts only due topics", () => {
  assert.equal(dueCount(undefined, now), 0);
  assert.equal(dueCount({}, now), 0);
  assert.equal(dueCount({ a: at(-H), b: at(H), c: "" }, now), 2);
});

test("nextDue returns the earliest time, legacy first", () => {
  assert.equal(nextDue(undefined), null);
  assert.equal(nextDue({ a: at(5 * H), b: at(2 * H) }), at(2 * H));
  assert.equal(nextDue({ a: at(H), b: "" }), "");
});
