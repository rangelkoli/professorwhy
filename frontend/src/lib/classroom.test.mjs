import assert from "node:assert/strict";
import { test } from "node:test";

import { covered, lands, pointsFor, questionFor } from "./classroom.ts";

const topic = (body, title = "Light reactions") => ({ id: "t", title, body });
const labels = (body, title) => pointsFor(topic(body, title)).map((point) => point.label);

test("a semicolon objective becomes one point per clause", () => {
  assert.deepEqual(
    labels("Light reactions make energy carriers; the Calvin cycle spends them."),
    ["Light reactions make energy carriers", "the Calvin cycle spends them"],
  );
});

test("a comma objective keeps short clauses that still carry a verb", () => {
  assert.deepEqual(labels("Chlorophyll splits water, releases oxygen, and charges ATP and NADPH."), [
    "Chlorophyll splits water",
    "releases oxygen",
    "charges ATP and NADPH",
  ]);
});

test("one long clause falls back to the title and the sentence", () => {
  assert.deepEqual(labels("Plants turn light into sugar.", "Photosynthesis"), [
    "Photosynthesis",
    "Plants turn light into sugar",
  ]);
});

test("no objective repeats the title twice", () => {
  assert.deepEqual(labels("", "Photosynthesis"), ["Photosynthesis"]);
});

test("more than three clauses keep the first three", () => {
  assert.equal(labels("One two three; four five six; seven eight nine; ten eleven twelve").length, 3);
});

test("a short answer lands nothing, however many keywords it hits", () => {
  const [point] = pointsFor(topic("Chlorophyll splits water, releases oxygen."));
  assert.equal(lands("Chlorophyll splits water", point), false);
});

test("a full sentence in the learner's own words lands the point", () => {
  const [point] = pointsFor(topic("Chlorophyll splits water, releases oxygen."));
  assert.equal(lands("Chlorophyll in the leaf splits water apart so it can use the electrons.", point), true);
});

test("stems and case do not matter", () => {
  const [point] = pointsFor(topic("Light reactions make energy carriers."));
  assert.equal(lands("The light reaction makes energy carriers for the next stage.", point), true);
});

test("covered keeps points that already landed and adds new ones", () => {
  const points = pointsFor(topic("Light reactions make energy carriers; the Calvin cycle spends them."));
  const said = "The calvin cycle spends the energy carriers that the light reactions made.";
  assert.deepEqual(covered(said, points, [points[1].id]), points.map((point) => point.id));
});

test("the student question uses a word from the lesson", () => {
  assert.match(questionFor(topic("Chlorophyll splits water.")), /chlorophyll/);
});
