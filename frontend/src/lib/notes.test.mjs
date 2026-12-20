import assert from "node:assert/strict";
import { test } from "node:test";

import {
  blockText,
  extractNoteContext,
  generateProjectNote,
  loadProjectNote,
  normalizeSuggestion,
  saveProjectNote,
  SUGGEST_CONTEXT_MAX,
  SUGGEST_PREFIX_MAX,
} from "./notes.ts";

const para = (id, text) => ({
  id,
  type: "paragraph",
  content: text ? [{ type: "text", text, styles: {} }] : [],
});

test("blockText reads text and link content", () => {
  assert.equal(blockText(para("a", "hello")), "hello");
  assert.equal(
    blockText({
      id: "b",
      type: "paragraph",
      content: [
        { type: "text", text: "see " },
        { type: "link", href: "https://x.test", content: [{ type: "text", text: "docs" }] },
      ],
    }),
    "see docs",
  );
  assert.equal(blockText(para("c", "")), "");
});

test("extractNoteContext splits prefix and surrounding blocks", () => {
  const blocks = [para("a", "First"), para("b", "Second line"), para("c", "Third")];
  assert.deepEqual(extractNoteContext(blocks, "b", 6), {
    prefix: "Second",
    before: "First",
    after: "Third",
  });
});

test("extractNoteContext returns null for an unknown block", () => {
  assert.equal(extractNoteContext([para("a", "x")], "missing", 0), null);
});

test("extractNoteContext clamps offset to the block text", () => {
  const blocks = [para("a", "abc")];
  assert.deepEqual(extractNoteContext(blocks, "a", 99), { prefix: "abc", before: "", after: "" });
  assert.deepEqual(extractNoteContext(blocks, "a", -5), { prefix: "", before: "", after: "" });
});

test("extractNoteContext clips prefix and context to limits", () => {
  const long = "x".repeat(SUGGEST_PREFIX_MAX + 50) + "END";
  const ctx = extractNoteContext([para("a", long)], "a", long.length);
  assert.equal(ctx.prefix.length, SUGGEST_PREFIX_MAX);
  assert.ok(ctx.prefix.endsWith("END"));

  const big = "y".repeat(SUGGEST_CONTEXT_MAX + 100);
  const blocks = [para("a", big), para("b", "cur"), para("c", "z".repeat(SUGGEST_CONTEXT_MAX) + "TAIL")];
  const around = extractNoteContext(blocks, "b", 3);
  assert.equal(around.before.length, SUGGEST_CONTEXT_MAX);
  assert.equal(around.before, big.slice(-SUGGEST_CONTEXT_MAX));
  assert.equal(around.after.length, SUGGEST_CONTEXT_MAX);
  assert.ok(around.after.startsWith("z"));
});

test("normalizeSuggestion keeps a single continuation line", () => {
  assert.equal(normalizeSuggestion("world\nmore", "hello "), "world");
  assert.equal(normalizeSuggestion("world  \r\nmore", "hello "), "world");
});

test("normalizeSuggestion drops a repeated prefix", () => {
  assert.equal(normalizeSuggestion("hello world", "hello"), " world");
  assert.equal(normalizeSuggestion("hello", "hello"), "");
  assert.equal(normalizeSuggestion("hello world", "hello "), "world");
});

test("normalizeSuggestion handles empty and malformed input", () => {
  assert.equal(normalizeSuggestion("", "hello"), "");
  assert.equal(normalizeSuggestion("   \n", "hello"), "");
  assert.equal(normalizeSuggestion(null, "hello"), "");
  assert.equal(normalizeSuggestion({ suggestion: "x" }, "hello"), "");
  assert.equal(normalizeSuggestion("fresh", ""), "fresh");
});

test("loadProjectNote, generateProjectNote, and saveProjectNote serialize behind pending saves", async (t) => {
  const order = [];
  const first = Promise.withResolvers();
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const label = `${init.method ?? "GET"} ${String(url).endsWith("/auto") ? "auto" : "note"}`;
    order.push(`start:${label}`);
    if (order.length === 1) await first.promise;
    order.push(`end:${label}`);
    return new Response(JSON.stringify({ blocks: [para("1", label)] }), { status: 200 });
  };
  t.after(() => {
    globalThis.fetch = origFetch;
  });

  const s1 = saveProjectNote("tok", "proj-seq", [para("1", "one")]);
  const s2 = saveProjectNote("tok", "proj-seq", [para("1", "two")]);
  const load = loadProjectNote("tok", "proj-seq");
  const gen = generateProjectNote("tok", "proj-seq", "topic-1");

  await Promise.resolve();
  assert.deepEqual(order, ["start:PUT note"]);

  first.resolve();
  await Promise.all([s1, s2, load, gen]);
  assert.equal(order[0], "start:PUT note");
  assert.equal(order[1], "end:PUT note");
  assert.ok(order.indexOf("start:GET note") > order.indexOf("end:PUT note"));
  assert.ok(order.indexOf("start:POST auto") > order.indexOf("end:PUT note"));
  assert.equal(order.lastIndexOf("start:PUT note") > order.indexOf("end:PUT note"), true);

  order.length = 0;
  await loadProjectNote("tok", "proj-seq");
  assert.deepEqual(order, ["start:GET note", "end:GET note"]);
});
