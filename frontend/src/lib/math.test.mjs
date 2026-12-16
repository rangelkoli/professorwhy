import assert from "node:assert/strict";
import { test } from "node:test";

import { normalizeMathDelimiters, splitMath } from "./math.ts";

test("splitMath splits dollar and backslash delimiters", () => {
  assert.deepEqual(splitMath("Let $x^2$ and $$y$$ and \\(z\\) and \\[w\\]."), [
    { type: "text", value: "Let " },
    { type: "math", value: "x^2", display: false },
    { type: "text", value: " and " },
    { type: "math", value: "y", display: true },
    { type: "text", value: " and " },
    { type: "math", value: "z", display: false },
    { type: "text", value: " and " },
    { type: "math", value: "w", display: true },
    { type: "text", value: "." },
  ]);
});

test("splitMath keeps newlines and non-math dollars as text", () => {
  assert.deepEqual(splitMath("It costs $5 and $10.\nNext $a$ line."), [
    { type: "text", value: "It costs $5 and $10.\nNext " },
    { type: "math", value: "a", display: false },
    { type: "text", value: " line." },
  ]);
  assert.deepEqual(splitMath("unclosed $x and \\(y"), [
    { type: "text", value: "unclosed $x and \\(y" },
  ]);
});

test("normalizeMathDelimiters rewrites only outside code", () => {
  assert.equal(
    normalizeMathDelimiters("Inline \\(a\\) and\n\\[\nb\n\\]\n`\\(code\\)` and $$keep$$"),
    "Inline $a$ and\n$$\nb\n$$\n`\\(code\\)` and $$keep$$",
  );
  assert.equal(
    normalizeMathDelimiters("```tex\n\\(a\\)\n```\n~~~\n\\[b\\]\n~~~\n\\(c\\)"),
    "```tex\n\\(a\\)\n```\n~~~\n\\[b\\]\n~~~\n$c$",
  );
  assert.equal(normalizeMathDelimiters("\\[x^2\\]"), "$$\nx^2\n$$");
});
