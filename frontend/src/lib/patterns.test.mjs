import assert from "node:assert/strict";
import { test } from "node:test";

import { BOARD_H, BOARD_W } from "./board.ts";
import { PATTERN_SCENES, VARIANT_SCENES } from "./pattern-fixtures.ts";
import { compilePattern } from "./patterns.ts";
import { isPatternScene, PATTERN_NAMES } from "./scene.ts";

const inBounds = (action) => {
  const pt = (p) => p[0] >= 0 && p[0] <= BOARD_W && p[1] >= 0 && p[1] <= BOARD_H;
  switch (action.op) {
    case "text":
      return pt(action.at) && action.at[0] <= BOARD_W - 20;
    case "box":
      return pt(action.at) && action.at[0] + action.w <= BOARD_W && action.at[1] + action.h <= BOARD_H;
    case "circle":
      return (
        action.at[0] - action.r >= 0 &&
        action.at[0] + action.r <= BOARD_W &&
        action.at[1] - action.r >= 0 &&
        action.at[1] + action.r <= BOARD_H
      );
    case "icon": {
      const r = (action.size ?? 28) / 2;
      return (
        action.at[0] - r >= 0 &&
        action.at[0] + r <= BOARD_W &&
        action.at[1] - r >= 0 &&
        action.at[1] + r <= BOARD_H
      );
    }
    case "stroke":
      return action.points.every(pt);
    case "arrow":
      return pt(action.from) && pt(action.to) && (!action.labelAt || pt(action.labelAt));
    case "move":
      return pt(action.to);
    case "clear":
      return true;
  }
  return false;
};

test("every pattern compiles within board bounds and keeps its title", () => {
  assert.deepEqual(Object.keys(PATTERN_SCENES).sort(), [...PATTERN_NAMES].sort());
  for (const [name, scene] of Object.entries(PATTERN_SCENES)) {
    const compiled = compilePattern(scene);
    assert.equal(compiled.title, scene.title, name);
    assert.ok(compiled.beats.length >= 2, name);
    for (const b of compiled.beats) {
      for (const action of b.write) {
        assert.ok(inBounds(action), `${name}: ${action.op} out of bounds: ${JSON.stringify(action)}`);
      }
    }
  }
});

test("flow reveals nodes in order and draws the incoming arrow with the target", () => {
  const compiled = compilePattern(PATTERN_SCENES.flow);
  assert.equal(compiled.beats[0].write.length, 1);
  assert.equal(compiled.beats[0].write[0].op, "box");
  assert.equal(compiled.beats[0].write[0].id, "a");
  assert.deepEqual(compiled.beats[0].focus, ["a"]);
  const second = compiled.beats[1].write;
  assert.equal(second[0].op, "arrow");
  assert.equal(second[1].id, "b");
  assert.equal(compiled.beats[0].hold, 0.45);
});

test("trace adds a pointer, focuses it, and moves it between cells", () => {
  const compiled = compilePattern(PATTERN_SCENES.trace);
  assert.ok(compiled.beats[0].write.some((a) => a.op === "circle" && a.id === "pointer"));
  assert.ok(compiled.beats[0].focus.includes("pointer"));
  const move0 = compiled.beats[0].write.find((a) => a.op === "move");
  const move1 = compiled.beats[1].write.find((a) => a.op === "move");
  assert.equal(move0.target, "pointer");
  assert.equal(move1.target, "pointer");
  assert.ok(move1.to[0] > move0.to[0], "pointer moves right");
});

test("a beat with no reveal picks the next unrevealed entry and the last beat completes the board", () => {
  const compiled = compilePattern({
    title: "Minimal",
    pattern: "flow",
    data: { items: [{ id: "a", label: "One" }, { id: "b", label: "Two" }] },
    beats: [{ say: "First." }],
  });
  assert.equal(compiled.beats.length, 1);
  const ids = compiled.beats[0].write.map((a) => a.id);
  assert.ok(ids.includes("a"));
  assert.ok(ids.includes("b"));
});

test("every variant compiles within board bounds and differs from its default layout", () => {
  for (const scene of VARIANT_SCENES) {
    const compiled = compilePattern(scene);
    const base = compilePattern({ ...scene, variant: undefined });
    assert.ok(compiled.beats.length >= 2, `${scene.pattern} ${scene.variant}`);
    for (const b of compiled.beats) {
      for (const action of b.write) {
        assert.ok(inBounds(action), `${scene.pattern} ${scene.variant}: ${action.op} out of bounds: ${JSON.stringify(action)}`);
      }
    }
    const signature = (s) => JSON.stringify(s.beats.map((b) => b.write));
    assert.notEqual(signature(compiled), signature(base), `${scene.pattern} ${scene.variant} should change layout`);
  }
});

test("isPatternScene separates pattern scenes from raw board scenes", () => {
  assert.equal(isPatternScene(PATTERN_SCENES.flow), true);
  assert.equal(isPatternScene({ beats: [{ say: "Hi.", write: [{ op: "clear" }] }] }), false);
  assert.equal(isPatternScene({ root: { t: "row", kids: [] } }), false);
});
