import assert from "node:assert/strict";
import { test } from "node:test";

import { blockedReason, host, rowsFrom, runs, segments, sourcesOf, topicsFrom } from "./probe.ts";

const row = (id, known, title = `Topic ${id}`, requires = []) => ({
  id,
  title,
  body: `Objective ${id}`,
  known,
  requires,
  sources: [],
});
const statuses = (rows) => topicsFrom(rows).map((topic) => topic.status);

test("roadmap topics become rows with step ids and requires", () => {
  const rows = rowsFrom([
    { title: "DNS", objective: "Trace a lookup.", known: true, requires: [] },
    { title: "Caching", objective: "Explain a TTL.", known: false, requires: [0] },
  ]);
  assert.deepEqual(rows, [
    { id: "step-1", title: "DNS", body: "Trace a lookup.", known: true, requires: [], sources: [] },
    {
      id: "step-2",
      title: "Caching",
      body: "Explain a TTL.",
      known: false,
      requires: ["step-1"],
      sources: [],
    },
  ]);
});

test("rowsFrom defaults missing sources to an empty list", () => {
  const rows = rowsFrom([{ title: "DNS", objective: "Trace a lookup.", known: false, requires: [] }]);
  assert.deepEqual(rows[0].sources, []);
});

test("rowsFrom carries sources through", () => {
  const sources = [{ title: "Guide", url: "https://guide.test" }];
  const rows = rowsFrom([
    { title: "DNS", objective: "Trace a lookup.", known: false, requires: [], sources },
  ]);
  assert.deepEqual(rows[0].sources, sources);
});

test("sourcesOf dedupes by url across topics keeping the first topic and order", () => {
  const topics = [
    {
      title: "DNS",
      sources: [
        { title: "A", url: "https://a.test" },
        { title: "B", url: "https://b.test" },
      ],
    },
    {
      title: "Caching",
      sources: [
        { title: "B again", url: "https://b.test" },
        { title: "C", url: "https://c.test" },
      ],
    },
    { title: "Legacy" },
  ];
  assert.deepEqual(sourcesOf(topics), [
    { title: "A", url: "https://a.test", topic: "DNS" },
    { title: "B", url: "https://b.test", topic: "DNS" },
    { title: "C", url: "https://c.test", topic: "Caching" },
  ]);
});

test("host strips www and falls back to the input on an invalid url", () => {
  assert.equal(host("https://www.example.com/a/b"), "example.com");
  assert.equal(host("https://docs.example.org/x"), "docs.example.org");
  assert.equal(host("not a url"), "not a url");
});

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
    {
      id: "step-1",
      title: "DNS records",
      body: "Objective step-1",
      status: "current",
      requires: [],
      sources: [],
    },
  ]);
});

test("topicsFrom keeps only earlier requires and drops the rest", () => {
  const rows = [
    row("a", true, "A", ["b", "a"]),
    row("b", false, "B", ["a", "a", "ghost"]),
    row("c", false, "C", ["b", "a"]),
  ];
  assert.deepEqual(
    topicsFrom(rows).map((topic) => topic.requires),
    [[], ["a"], ["b", "a"]],
  );
});

test("a row whose requires all vanish becomes a root", () => {
  assert.deepEqual(topicsFrom([row("a", false, "A", ["b"])])[0].requires, []);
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

test("prose only is one prose segment", () => {
  assert.deepEqual(segments("What is a monad?"), [{ kind: "text", text: "What is a monad?" }]);
});

test("a fenced block splits prose, code, prose and drops the language tag", () => {
  const text = "Consider this routine:\n```python\nfor i in range(n):\n    work()\n```\nWhat is the cost?";
  assert.deepEqual(segments(text), [
    { kind: "text", text: "Consider this routine:\n" },
    { kind: "code", block: true, text: "for i in range(n):\n    work()" },
    { kind: "text", text: "\nWhat is the cost?" },
  ]);
});

test("inline backticks become inline code", () => {
  assert.deepEqual(segments("Use `range(n)` here"), [
    { kind: "text", text: "Use " },
    { kind: "code", block: false, text: "range(n)" },
    { kind: "text", text: " here" },
  ]);
});

test("an unmatched backtick stays prose", () => {
  assert.deepEqual(segments("a ` b"), [{ kind: "text", text: "a ` b" }]);
});

test("empty input has no segments", () => {
  assert.deepEqual(segments(""), []);
});

test("an unterminated fence stays prose", () => {
  const text = "```python\nprint('hi')";
  assert.deepEqual(segments(text), [{ kind: "text", text }]);
});

test("runs group inline code with the prose around it", () => {
  assert.deepEqual(runs("Each loop runs `n` times:"), [
    [
      { kind: "text", text: "Each loop runs " },
      { kind: "code", block: false, text: "n" },
      { kind: "text", text: " times:" },
    ],
  ]);
});

test("runs keep a block on its own and trim the prose beside it", () => {
  const text = "Each loop runs `n` times:\n```python\nwork()\n```\nso the total is `n * n`.";
  assert.deepEqual(runs(text), [
    [
      { kind: "text", text: "Each loop runs " },
      { kind: "code", block: false, text: "n" },
      { kind: "text", text: " times:" },
    ],
    [{ kind: "code", block: true, text: "work()" }],
    [
      { kind: "text", text: "so the total is " },
      { kind: "code", block: false, text: "n * n" },
      { kind: "text", text: "." },
    ],
  ]);
});

test("a block at the start or end leaves no empty run", () => {
  assert.deepEqual(runs("```python\nwork()\n```\nWhat?"), [
    [{ kind: "code", block: true, text: "work()" }],
    [{ kind: "text", text: "What?" }],
  ]);
  assert.deepEqual(runs("What?\n```python\nwork()\n```"), [
    [{ kind: "text", text: "What?" }],
    [{ kind: "code", block: true, text: "work()" }],
  ]);
});

test("an option that is only a block is one run", () => {
  assert.deepEqual(runs("```python\nwork()\n```"), [
    [{ kind: "code", block: true, text: "work()" }],
  ]);
});
