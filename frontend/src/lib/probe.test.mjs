import assert from "node:assert/strict";
import { test } from "node:test";

import { blockedReason, topicsFrom } from "./probe.ts";

const row = (id, known, title = `Topic ${id}`) => ({ id, title, body: `Objective ${id}`, known });
const statuses = (rows) => topicsFrom(rows).map((topic) => topic.status);

test("a mixed list marks known rows done and the first gap current", () => {
  assert.deepEqual(statuses([row("a", false), row("b", true), row("c", false), row("d", true)]), [
    "current",
    "done",
    "todo",
    "done",
  ]);
});

test("a known first row leaves the next gap current", () => {
  assert.deepEqual(statuses([row("a", true), row("b", true), row("c", false), row("d", false)]), [
    "done",
    "done",
    "current",
    "todo",
  ]);
});

test("nothing known starts at the first row", () => {
  assert.deepEqual(statuses([row("a", false), row("b", false), row("c", false)]), [
    "current",
    "todo",
    "todo",
  ]);
});

test("titles are trimmed and the rest is carried over", () => {
  assert.deepEqual(topicsFrom([row("step-1", false, "  DNS records \n")]), [
    { id: "step-1", title: "DNS records", body: "Objective step-1", status: "current" },
  ]);
});

test("each blocked case has its own reason, checked in order", () => {
  const empty = blockedReason([]);
  const untitled = blockedReason([row("a", true), row("b", true, "   ")]);
  const allKnown = blockedReason([row("a", true), row("b", true)]);
  for (const reason of [empty, untitled, allKnown]) assert.equal(typeof reason, "string");
  assert.equal(new Set([empty, untitled, allKnown]).size, 3);
  assert.equal(blockedReason([row("a", false, "")]), untitled);
});

test("titled rows with a gap are not blocked", () => {
  assert.equal(blockedReason([row("a", true), row("b", false)]), null);
});
