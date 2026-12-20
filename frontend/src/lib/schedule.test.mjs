import assert from "node:assert/strict";
import { test } from "node:test";

import { parseSchedule, schedulePlan, studyDaysBetween, weekdaysLabel } from "./schedule.ts";

const topic = (id, status = "todo") => ({ id, title: id, status });
// 2026-12-18 is a Friday.
const TODAY = "2026-12-18";

test("parseSchedule rejects malformed input and sorts days", () => {
  assert.equal(parseSchedule(null), null);
  assert.equal(parseSchedule({}), null);
  assert.equal(parseSchedule({ target_date: "bad", days: [1] }), null);
  assert.equal(parseSchedule({ target_date: "2027-01-15", days: [] }), null);
  assert.equal(parseSchedule({ target_date: "2027-01-15", days: [1, 9] }), null);
  assert.deepEqual(parseSchedule({ target_date: "2027-01-15", days: [5, 1, 1] }), {
    target_date: "2027-01-15",
    days: [1, 5],
  });
});

test("weekdaysLabel names selected days in order", () => {
  assert.equal(weekdaysLabel([5, 1, 3]), "Mon, Wed, Fri");
});

test("studyDaysBetween counts selected weekdays inclusively", () => {
  const days = studyDaysBetween(TODAY, { target_date: "2026-12-25", days: [1, 3, 5] });
  assert.deepEqual(days, ["2026-12-18", "2026-12-21", "2026-12-23", "2026-12-25"]);
});

test("schedulePlan spreads remaining topics across study days", () => {
  const topics = [topic("a", "done"), topic("b"), topic("c"), topic("d"), topic("e")];
  const plan = schedulePlan(topics, { target_date: "2026-12-25", days: [1, 3, 5] }, TODAY);
  assert.equal(plan.entries[0].planned, null);
  assert.deepEqual(
    plan.entries.slice(1).map((entry) => entry.planned),
    ["2026-12-18", "2026-12-21", "2026-12-23", "2026-12-25"],
  );
  assert.equal(plan.remaining, 4);
  assert.equal(plan.behind, 0);
});

test("schedulePlan packs multiple topics per day when days are scarce", () => {
  const topics = [topic("a"), topic("b"), topic("c"), topic("d")];
  const plan = schedulePlan(topics, { target_date: "2026-12-21", days: [1] }, TODAY);
  // Only Monday 2026-12-21 falls in range, so all four land there.
  assert.deepEqual(
    plan.entries.map((entry) => entry.planned),
    ["2026-12-21", "2026-12-21", "2026-12-21", "2026-12-21"],
  );
  assert.equal(plan.studyDays, 1);
});

test("schedulePlan falls back to the prior study day when target is not a study day", () => {
  const plan = schedulePlan([topic("a")], { target_date: "2026-12-20", days: [1, 3, 5] }, TODAY);
  assert.equal(plan.entries[0].planned, "2026-12-18");
});

test("schedulePlan marks remaining topics behind when target passed", () => {
  const topics = [topic("a", "done"), topic("b"), topic("c")];
  const plan = schedulePlan(topics, { target_date: "2026-12-10", days: [1, 3, 5] }, TODAY);
  assert.deepEqual(plan.entries.slice(1).map((entry) => entry.planned), ["2026-12-10", "2026-12-10"]);
  assert.equal(plan.behind, 2);
  assert.equal(plan.entries[1].behind, true);
});

test("schedulePlan without schedule leaves dates empty", () => {
  const plan = schedulePlan([topic("a"), topic("b", "done")], null, TODAY);
  assert.equal(plan.entries.every((entry) => entry.planned === null), true);
  assert.equal(plan.behind, 0);
  assert.equal(plan.finish, null);
});

test("schedulePlan reports completion when all topics are done", () => {
  const plan = schedulePlan(
    [topic("a", "done"), topic("b", "done")],
    { target_date: "2026-12-25", days: [1, 3, 5] },
    TODAY,
  );
  assert.equal(plan.remaining, 0);
  assert.equal(plan.finish, "2026-12-25");
});
