import assert from "node:assert/strict";
import { test } from "node:test";

import { applyCanvasOps, elementBox, moveElement } from "./canvas.ts";

test("applyCanvasOps adds, updates, removes and clears elements", () => {
  let doc = { version: 1, elements: [], phase: "teach", objectives: [] };
  doc = applyCanvasOps(doc, [
    { op: "add", element: { id: "a", kind: "text", x: 10, y: 20, text: "hi" } },
    { op: "add", element: { id: "b", kind: "box", x: 40, y: 50, w: 100, h: 40, label: "Box" } },
  ]);
  assert.deepEqual(doc.elements.map((e) => e.id), ["a", "b"]);
  doc = applyCanvasOps(doc, [{ op: "update", id: "b", patch: { x: 80, label: "Moved" } }]);
  assert.equal(doc.elements[1].x, 80);
  assert.equal(doc.elements[1].label, "Moved");
  assert.equal(doc.elements[1].kind, "box");
  doc = applyCanvasOps(doc, [{ op: "remove", id: "a" }]);
  assert.deepEqual(doc.elements.map((e) => e.id), ["b"]);
  doc = applyCanvasOps(doc, [{ op: "clear" }]);
  assert.deepEqual(doc.elements, []);
});

test("moveElement clamps inside the board and moves arrows by both ends", () => {
  const text = { id: "a", kind: "text", x: 10, y: 10, text: "hi" };
  assert.deepEqual(moveElement(text, -50, -50), { x: 0, y: 0 });
  assert.deepEqual(moveElement(text, 999, 999), { x: 900, y: 1000 });
  const arrow = { id: "b", kind: "arrow", from: [10, 20], to: [110, 120] };
  assert.deepEqual(moveElement(arrow, 5, -5), { from: [15, 15], to: [115, 115] });
  assert.equal(elementBox(arrow).w, 100);
});
