import assert from "node:assert/strict";
import { test } from "node:test";

import { isRevisionDue, revisionPracticeCards, summarizeRevision } from "./revision.ts";

const NOW = new Date("2026-12-18T12:00:00Z");
const topic = (topic_id, state, due) => ({ topic_id, title: topic_id, state, due, strength: 80 });

test("isRevisionDue treats missing or unparsable due as due now", () => {
  assert.equal(isRevisionDue(null, NOW), true);
  assert.equal(isRevisionDue("not-a-date", NOW), true);
  assert.equal(isRevisionDue("2026-12-18T11:00:00Z", NOW), true);
  assert.equal(isRevisionDue("2026-12-18T13:00:00Z", NOW), false);
});

test("summarizeRevision counts solid, left, and due now", () => {
  const summary = summarizeRevision(
    [
      topic("a", "solid", "2027-01-01T00:00:00Z"),
      topic("b", "learning", "2026-12-18T10:00:00Z"),
      topic("c", "fading", "2026-12-20T00:00:00Z"),
      topic("d", "solid", null),
    ],
    NOW,
  );
  assert.equal(summary.taught, 4);
  assert.equal(summary.solid, 2);
  assert.equal(summary.left, 2);
  assert.equal(summary.dueNow, 2);
});

test("practice includes all supplied cards in feed order, independent of due date", () => {
  const first = { prompt: "First question", answer: "First answer" };
  const second = { prompt: "Second question", answer: "Second answer" };
  const third = { prompt: "Third question", answer: "Third answer" };
  const summary = summarizeRevision([
    topic("old-response", "learning", null),
    { ...topic("not-due", "solid", "2027-01-01T00:00:00Z"), cards: [first, second] },
    { ...topic("no-cards", "learning", null), cards: [] },
    { ...topic("due", "fading", null), cards: [third] },
  ], NOW);

  assert.deepEqual(revisionPracticeCards(summary.topics), [
    { ...first, topicId: "not-due" },
    { ...second, topicId: "not-due" },
    { ...third, topicId: "due" },
  ]);
  assert.equal(summary.dueNow, 3);
  assert.deepEqual(revisionPracticeCards([summary.topics[0]]), []);
});
