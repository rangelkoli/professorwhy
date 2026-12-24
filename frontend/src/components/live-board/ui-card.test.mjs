import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { registerUiCard } from "./ui-card.hooks.mjs";

registerUiCard();
const { default: UiCard, library, mergeCard } = await import("./ui-card.tsx");
const { Board } = await import("./board.ts");

const BASE = 'root = Card("Lists", [t])\nt = Table(["Op", "Array", "Linked list"], [r1, r2])\nr1 = Row(["Read", "fast", "slow"])';
const R2 = 'r2 = Row(["Insert", "shift", "relink"])';
const markup = (source, ask) => renderToStaticMarkup(createElement(UiCard, { data: { title: "", source, pulse: 0 }, ask }));
// Styling attributes are dropped so the tests read structure only.
const html = (source, ask) => markup(source, ask).replace(/ (class|data-[a-z]+)="[^"]*"/g, "");
const rows = (body) => body.split("<tbody>")[1].match(/<tr/g).length;

test("a card builds up: a new statement adds a row, a repeated one rewrites it, a new root replaces the card", () => {
  const first = mergeCard(undefined, BASE);
  assert.equal(first.title, "Lists");
  assert.equal(rows(html(first.source)), 1);

  const second = mergeCard(first.source, R2);
  assert.equal(second.title, "Lists");
  assert.equal(rows(html(second.source)), 2);

  const third = mergeCard(second.source, 'r1 = Row(["Read", "instant", "slow"], true)');
  assert.equal(rows(html(third.source)), 2);
  assert.match(html(third.source), /<tr aria-current="true"><th scope="row">Read<\/th><td>instant<\/td>/);
  assert.doesNotMatch(third.source, /fast/);

  const replaced = mergeCard(third.source, 'root = Card("Check", [q])\nq = Quiz("Which reads faster?", ["Array", "List"])');
  assert.equal(replaced.title, "Check");
  assert.doesNotMatch(replaced.source, /Table|Row/);
});

test("rewriting one row many times does not grow the source", () => {
  let { source } = mergeCard(undefined, BASE);
  const { length } = source;
  for (let i = 0; i < 50; i++) ({ source } = mergeCard(source, 'r1 = Row(["Read", "fast", "slow"])'));
  assert.equal(source.length, length);
});

test("text that cannot render is an error", () => {
  const { source } = mergeCard(undefined, BASE);
  for (const [previous, text] of [
    [undefined, ""],
    [undefined, "Here is a nice table."],
    [source, "Here is a nice table."],
    [undefined, R2],
    [undefined, 'card = Card("No root", [])'],
    [undefined, 'root = Table(["a"], [])'],
    [undefined, "root = Card(null, [])"],
    [source, "root = Card(null, [])"],
    [source, "root = null"],
  ])
    assert.equal(typeof mergeCard(previous, text).error, "string", text);
});

test("a code fence is stripped and the merged source is capped", () => {
  assert.deepEqual(mergeCard(undefined, `\`\`\`openui\n${BASE}\n\`\`\``), mergeCard(undefined, BASE));
  const { source } = mergeCard(undefined, BASE);
  assert.match(mergeCard(source, `r2 = Row(["${"x".repeat(8000)}"])`).error, /8000/);
});

test("the table has real headers, one cell per column, and escaped text", () => {
  const { source } = mergeCard(
    undefined,
    'root = Card("<b>T</b>", [t])\nt = Table(["A", "B", "C"], [short, long, numbers])\nshort = Row(["<img src=x onerror=alert(1)>"])\nlong = Row(["l1", "l2", "l3", "l4"])\nnumbers = Row(["n", 1, "after"])',
  );
  const markup = html(source);
  assert.match(markup, /<th scope="col">A<\/th><th scope="col">B<\/th><th scope="col">C<\/th>/);
  assert.match(markup, /<th scope="row">&lt;img src=x onerror=alert\(1\)&gt;<\/th><td><\/td><td><\/td>/);
  assert.match(markup, /&lt;b&gt;T&lt;\/b&gt;/);
  assert.doesNotMatch(markup, /<img|<b>|l4/);
  assert.match(markup, /<th scope="row">n<\/th><td>1<\/td><td>after<\/td>/);
});

test("quiz options are unpressed buttons, disabled where no tutor can answer", () => {
  const { source } = mergeCard(undefined, 'root = Card("Check", [q])\nq = Quiz("Which one?", ["Array", "List"])');
  assert.equal(html(source, () => {}).match(/<button type="button" aria-pressed="false">/g).length, 2);
  assert.equal(markup(source, () => {}).match(/class="[^"]*nodrag nopan/g).length, 2);
  assert.doesNotMatch(html(source, () => {}), /disabled/);
  assert.match(html(source), /<fieldset disabled="">/);
});

test("a saved card loads back unchanged", () => {
  const board = new Board();
  const data = { ...mergeCard(undefined, BASE), pulse: 0 };
  board.put({ id: "c", type: "ui", position: { x: 40, y: 60 }, width: 560, height: 412, data });
  const loaded = new Board();
  loaded.load(JSON.parse(JSON.stringify(board.snapshot())));
  assert.deepEqual(loaded.nodes, board.nodes);
  assert.equal(html(loaded.node("c").data.source), html(data.source));
});

test("the devtools flag is claimed before react-lang loads", () => {
  assert.equal(globalThis[Symbol.for("openui.devtools.autoMount")], true);
  const [first] = readFileSync(new URL("./ui-card.tsx", import.meta.url), "utf8").match(/^import .*$/m);
  assert.equal(first, 'import "../openui/devtools-off";');
});

test("the tutor's prompt carries every component signature", () => {
  const prompt = readFileSync(new URL("../../../../backend/app/live.py", import.meta.url), "utf8").split("\n");
  const names = Object.keys(library.components);
  const signatures = library.prompt().split("\n").filter((line) => names.some((name) => line.startsWith(`${name}(`)));
  assert.equal(signatures.length, 4);
  for (const line of signatures) assert.ok(prompt.includes(line.split(" — ")[0]), line);
});
