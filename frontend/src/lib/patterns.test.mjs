import assert from "node:assert/strict";
import { test } from "node:test";

import { BOARD_H, BOARD_W, visibleMarks } from "./board.ts";
import { PATTERN_SCENES, VARIANT_SCENES } from "./pattern-fixtures.ts";
import { compilePattern, validatePatternScene } from "./patterns.ts";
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

const actionsOf = (compiled) => compiled.beats.flatMap((b) => b.write);
const boxesOverlap = (a, b) =>
  a.op === "box" &&
  b.op === "box" &&
  a.at[0] < b.at[0] + b.w &&
  a.at[0] + a.w > b.at[0] &&
  a.at[1] < b.at[1] + b.h &&
  a.at[1] + a.h > b.at[1];

const stressScene = (pattern, data, variant, beats) => ({
  title: "Stress",
  pattern,
  ...(variant ? { variant } : {}),
  data,
  beats,
});

const items = (n, extra = {}) =>
  Array.from({ length: n }, (_, i) => ({ id: `i${i}`, label: `Item ${i}`, ...extra }));
const beatsFor = (n) => Array.from({ length: n }, (_, i) => ({ say: `Step ${i}.`, reveal: [`i${i}`], focus: [`i${i}`] }));

test("max-size scenes stay inside the board and do not overlap boxes", () => {
  const treeLeaves = [0, 1, 2, 3, 4, 5].map((i) => ({ id: `n${i}`, label: `N${i}` }));
  const hierarchyData = {
    root: {
      id: "root",
      label: "Root",
      children: [
        { id: "a", label: "A", children: treeLeaves.slice(0, 3) },
        { id: "b", label: "B", children: treeLeaves.slice(3, 5) },
        { id: "c", label: "C", children: [treeLeaves[5]] },
      ],
    },
  };
  const treeReveal = ["root", "a", "b", "c", ...treeLeaves.map((leaf) => leaf.id)];
  const cases = [
    stressScene("flow", { items: items(6, { note: "short note" }) }, "vertical", beatsFor(6)),
    stressScene("flow", { items: items(6) }, "snake", beatsFor(6)),
    stressScene("cycle", { items: items(6) }, "loop", beatsFor(6)),
    stressScene("cycle", { items: items(6) }, "ring", beatsFor(6)),
    stressScene("timeline", { events: items(6, { note: "short note" }) }, "horizontal", beatsFor(6)),
    stressScene("timeline", { events: items(6, { note: "short note" }) }, "vertical", beatsFor(6)),
    stressScene("trace", { items: items(8), pointerLabel: "i" }, "array", beatsFor(8)),
    stressScene("trace", { items: items(8), pointerLabel: "i" }, "stack", beatsFor(8)),
    stressScene("trace", { items: items(8), pointerLabel: "i" }, "matrix", beatsFor(8)),
    stressScene("hierarchy", hierarchyData, "tree", [{ say: "All.", reveal: treeReveal }]),
    stressScene("hierarchy", hierarchyData, "columns", [{ say: "All.", reveal: treeReveal }]),
    stressScene(
      "compare",
      { left: { title: "L", items: items(4, { note: "short note" }) }, right: { title: "R", items: items(4, { note: "short note" }) } },
      "table",
      [{ say: "All.", reveal: ["left:title", "right:title", "i0", "i1", "i2", "i3"] }],
    ),
    stressScene(
      "transform",
      {
        before: { title: "B", items: items(4, { note: "short note" }) },
        after: { title: "A", items: items(4, { note: "short note" }).map((x) => ({ ...x, id: `x${x.id}` })) },
      },
      "stacked",
      [{ say: "All.", reveal: ["before:title", "after:title", "transform:arrow", "i0", "i1", "i2", "i3"] }],
    ),
    stressScene(
      "cause",
      { trigger: { id: "t", label: "T" }, mechanism: [{ id: "m0", label: "M0" }, { id: "m1", label: "M1" }, { id: "m2", label: "M2" }], effect: { id: "e", label: "E" } },
      "fan",
      [{ say: "All.", reveal: ["t", "m0", "m1", "m2", "e"] }],
    ),
    stressScene("build", { layers: items(5, { note: "short note" }) }, "pyramid", beatsFor(5)),
    stressScene("steps", { steps: items(5, { note: "short note" }) }, undefined, beatsFor(5)),
    stressScene("plot", { values: [1, 2, 3, 4, 5, 6, 7, 8].map((value, i) => ({ label: `L${i}`, value })), yLabel: "ms", threshold: 5, thresholdLabel: "limit" }, "bars", [{ say: "All.", reveal: ["axes", "v0", "v1", "v2", "v3", "v4", "v5", "v6", "v7"] }]),
    stressScene("flow", { items: items(4, { icon: "cache", note: "short note" }) }, "vertical", beatsFor(4)),
    stressScene("state", { states: items(5), transitions: [{ id: "t0", from: "i0", to: "i1" }, { id: "t1", from: "i1", to: "i0" }] }, undefined, [{ say: "All.", reveal: ["i0", "i1", "t0", "t1"] }]),
    stressScene("network", { nodes: items(7), edges: [{ id: "e0", from: "i0", to: "i1" }, { id: "e1", from: "i1", to: "i2" }] }, undefined, [{ say: "All.", reveal: ["i0", "i1", "i2", "e0", "e1"] }]),
    stressScene("quadrant", { xLabel: "X", yLabel: "Y", items: [[10, 10], [90, 10], [10, 90], [90, 90], [50, 10], [50, 90]].map(([x, y], i) => ({ id: `i${i}`, label: `Item ${i}`, x, y })) }, undefined, beatsFor(6)),
  ];
  for (const scene of cases) {
    const compiled = compilePattern(scene);
    const actions = actionsOf(compiled);
    assert.ok(actions.length > 0, `${scene.pattern} ${scene.variant}`);
    for (const action of actions) {
      assert.ok(inBounds(action), `${scene.pattern} ${scene.variant}: ${action.op} out of bounds: ${JSON.stringify(action)}`);
    }
    const boxes = actions.filter((a) => a.op === "box");
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        assert.equal(boxesOverlap(boxes[i], boxes[j]), false, `${scene.pattern} ${scene.variant}: boxes ${JSON.stringify(boxes[i])} and ${JSON.stringify(boxes[j])} overlap`);
      }
    }
  }
});

test("re-revealing an id does not draw its marks again", () => {
  const compiled = compilePattern({
    title: "Repeat",
    pattern: "flow",
    data: { items: [{ id: "a", label: "A" }, { id: "b", label: "B" }] },
    beats: [
      { say: "A first.", reveal: ["a"], focus: ["a"] },
      { say: "A then B.", reveal: ["a", "b"], focus: ["b"] },
    ],
  });
  const second = compiled.beats[1].write;
  assert.equal(second.filter((a) => a.id === "a").length, 0);
  assert.equal(second.filter((a) => a.op === "box" && a.id === "b").length, 1);
});

test("pattern compilation carries a beat simulation into the board scene", () => {
  const simulation = {
    kind: "motion",
    seconds: 2,
    tracks: [{ label: "Cart", object: "cart", speed: 0, acceleration: 3 }],
  };
  const compiled = compilePattern({
    title: "Moving carts",
    pattern: "flow",
    data: { items: [{ id: "a", label: "Start" }, { id: "b", label: "Finish" }] },
    beats: [{ say: "The cart starts moving.", reveal: ["a"], simulation }],
  });
  assert.deepEqual(compiled.beats[0].simulation, simulation);
});

test("notes live inside box marks and trace label does not follow the pointer", () => {
  const flow = compilePattern({
    title: "Note",
    pattern: "flow",
    data: { items: [{ id: "a", label: "A", note: "hint" }, { id: "b", label: "B" }] },
    beats: [{ say: "A.", reveal: ["a"], focus: ["a"] }],
  });
  const box = flow.beats[0].write.find((a) => a.op === "box");
  assert.equal(box.note, "hint");
  assert.equal(flow.beats[0].write.some((a) => a.op === "text" && a.text === "hint"), false);

  const trace = compilePattern(PATTERN_SCENES.trace);
  const label = actionsOf(trace).find((a) => a.op === "text" && a.text === "i");
  const move = actionsOf(trace).find((a) => a.op === "move");
  assert.equal(label.id, "pointer:label");
  assert.equal(move.target, "pointer");
  assert.ok(trace.beats[0].focus.includes("pointer:label"));
});

test("two-state reverse transitions curve apart", () => {
  const compiled = compilePattern({
    title: "Toggle",
    pattern: "state",
    data: {
      states: [{ id: "off", label: "Off" }, { id: "on", label: "On" }],
      transitions: [
        { id: "t1", from: "off", to: "on", label: "flip" },
        { id: "t2", from: "on", to: "off", label: "flip" },
      ],
    },
    beats: [{ say: "Both ways.", reveal: ["off", "on", "t1", "t2"] }],
  });
  const arrows = actionsOf(compiled).filter((a) => a.op === "arrow");
  assert.equal(arrows.length, 2);
  assert.ok(arrows.every((a) => a.curve === true));
});

test("trace focus on an unrevealed cell keeps focus and pointer on revealed marks", () => {
  const compiled = compilePattern({
    title: "Focus ahead",
    pattern: "trace",
    data: { items: [{ id: "a", label: "1" }, { id: "b", label: "2" }, { id: "c", label: "3" }] },
    beats: [
      { say: "Show the first.", reveal: ["a"], focus: ["c"] },
      { say: "Show the rest.", reveal: ["b", "c"], focus: ["b"] },
    ],
  });
  const beat = compiled.beats[0];
  assert.ok(beat.focus.includes("a"));
  assert.equal(beat.focus.includes("c"), false);
  const move = beat.write.find((a) => a.op === "move");
  assert.equal(move.to[0], 186, "pointer stays on the revealed first cell");
});

test("icon items render as boxes so arrows stay on box boundaries", () => {
  const compiled = compilePattern({
    title: "Icons",
    pattern: "flow",
    data: { items: [{ id: "a", label: "A", icon: "cache" }, { id: "b", label: "B", icon: "server" }] },
    beats: [{ say: "All.", reveal: ["a", "b"] }],
  });
  const actions = actionsOf(compiled);
  assert.ok(actions.every((a) => a.op !== "icon"));
  assert.equal(actions.filter((a) => a.op === "box").length, 2);
});

test("structural handles are prepended and stay focused when beats only reveal data ids", () => {
  const plot = compilePattern({
    title: "Plot",
    pattern: "plot",
    data: { values: [{ label: "A", value: 1 }, { label: "B", value: 2 }] },
    beats: [
      { say: "First bar.", reveal: ["v0"], focus: ["v0"] },
      { say: "Second bar.", reveal: ["v1"], focus: ["v1"] },
    ],
  });
  assert.equal(plot.beats[0].write[0].id, "axes");
  assert.ok(plot.beats[0].focus.includes("axes"));
  assert.ok(plot.beats[1].focus.includes("axes"));
  assert.equal(plot.beats[1].write[0].id, "v1");

  const compare = compilePattern({
    title: "Compare",
    pattern: "compare",
    data: {
      left: { title: "L", items: [{ id: "a", label: "A" }] },
      right: { title: "R", items: [{ id: "b", label: "B" }] },
    },
    beats: [{ say: "Both.", reveal: ["a", "b"], focus: ["a"] }],
  });
  const compareIds = compare.beats[0].write.map((x) => x.id);
  assert.ok(compareIds.indexOf("left:title") < compareIds.indexOf("a"));
  assert.ok(compareIds.indexOf("right:title") < compareIds.indexOf("a"));

  const timeline = compilePattern({
    title: "Timeline",
    pattern: "timeline",
    data: { events: [{ id: "e1", label: "One" }, { id: "e2", label: "Two" }] },
    beats: [{ say: "Both.", reveal: ["e1", "e2"], focus: ["e1"] }],
  });
  assert.equal(timeline.beats[0].write[0].id, "timeline:line");
});

test("a focus-only beat does not auto-reveal the next item", () => {
  const compiled = compilePattern({
    title: "Recap",
    pattern: "flow",
    data: { items: [{ id: "a", label: "A" }, { id: "b", label: "B" }] },
    beats: [
      { say: "A first.", reveal: ["a"], focus: ["a"] },
      { say: "Back to A.", focus: ["a"] },
      { say: "Then B.", reveal: ["b"], focus: ["b"] },
    ],
  });
  assert.equal(compiled.beats[1].write.length, 0);
  assert.deepEqual(compiled.beats[1].focus, ["a"]);
  assert.equal(compiled.beats[2].write.some((a) => a.id === "b"), true);
});

test("network chords bend inward and long plot values stay compact", () => {
  const network = compilePattern({
    title: "Net",
    pattern: "network",
    data: {
      nodes: Array.from({ length: 7 }, (_, i) => ({ id: `n${i}`, label: `N${i}` })),
      edges: [{ id: "skip", from: "n0", to: "n2", label: "sends data" }],
    },
    beats: [{ say: "All.", reveal: ["n0", "n1", "n2", "skip"] }],
  });
  const arrow = actionsOf(network).find((a) => a.op === "arrow" && a.id === "skip");
  assert.equal(arrow.curve, true);
  assert.equal(typeof arrow.bend, "number");

  const plot = compilePattern({
    title: "Big",
    pattern: "plot",
    data: {
      values: [{ label: "A", value: 12345678 }, { label: "B", value: 0.3333333 }],
      yLabel: "x".repeat(24),
      thresholdLabel: "y".repeat(24),
      threshold: 1,
    },
    beats: [{ say: "All.", reveal: ["axes", "v0", "v1"] }],
  });
  const texts = actionsOf(plot).filter((a) => a.op === "text").map((a) => a.text);
  assert.ok(texts.includes("1.2e7"));
  assert.ok(texts.includes("0.333"));
  assert.ok(texts.every((t) => t.length <= 24));
});

test("bidirectional state and network edges keep labels and curves separate", () => {
  const state = compilePattern({
    title: "Toggle",
    pattern: "state",
    data: {
      states: [
        { id: "a", label: "A" },
        { id: "b", label: "B" },
        { id: "c", label: "C" },
        { id: "d", label: "D" },
      ],
      transitions: [
        { id: "go", from: "a", to: "b", label: "go" },
        { id: "back", from: "b", to: "a", label: "back" },
      ],
    },
    beats: [{ say: "Both ways.", reveal: ["a", "b", "go", "back"] }],
  });
  const stateArrows = actionsOf(state).filter((a) => a.op === "arrow" && (a.id === "go" || a.id === "back"));
  assert.equal(stateArrows.length, 2);
  assert.ok(stateArrows.every((a) => a.curve === true));
  assert.notDeepEqual(stateArrows[0].labelAt, stateArrows[1].labelAt);

  const network = compilePattern({
    title: "Net",
    pattern: "network",
    data: {
      nodes: Array.from({ length: 5 }, (_, i) => ({ id: `n${i}`, label: `N${i}` })),
      edges: [
        { id: "out", from: "n0", to: "n2", label: "out" },
        { id: "in", from: "n2", to: "n0", label: "in" },
      ],
    },
    beats: [{ say: "Both ways.", reveal: ["n0", "n2", "out", "in"] }],
  });
  const netArrows = actionsOf(network).filter((a) => a.op === "arrow" && (a.id === "out" || a.id === "in"));
  assert.equal(netArrows.length, 2);
  assert.ok(netArrows.every((a) => a.curve === true));
  assert.notDeepEqual(netArrows[0].labelAt, netArrows[1].labelAt);
});

test("an empty first beat does not draw structural handles twice", () => {
  const compare = compilePattern({
    title: "Compare",
    pattern: "compare",
    data: {
      left: { title: "L", items: [{ id: "a", label: "A" }] },
      right: { title: "R", items: [{ id: "b", label: "B" }] },
    },
    beats: [{ say: "Open on one side." }],
  });
  const first = compare.beats[0].write;
  assert.equal(first.filter((a) => a.id === "left:title").length, 2);
  assert.ok(first.some((a) => a.id === "a"));

  const plot = compilePattern({
    title: "Plot",
    pattern: "plot",
    data: { values: [{ label: "A", value: 1 }, { label: "B", value: 2 }] },
    beats: [{ say: "Open with the axes." }],
  });
  const strokes = plot.beats[0].write.filter((a) => a.op === "stroke" && a.id === "axes");
  assert.equal(strokes.length, 2);
});

test("quadrant y-axis points up and stacked transform label clears the arrow", () => {
  const quadrant = compilePattern(PATTERN_SCENES.quadrant);
  const yAxis = actionsOf(quadrant).find((a) => a.op === "stroke" && a.points[0][0] === 260);
  assert.deepEqual(yAxis.points, [[260, 330], [260, 26]]);

  const stacked = compilePattern({
    title: "Stacked",
    pattern: "transform",
    variant: "stacked",
    data: {
      before: { items: [{ id: "a", label: "A" }] },
      after: { items: [{ id: "b", label: "B" }] },
      label: "after compaction",
    },
    beats: [{ say: "All.", reveal: ["a", "b", "transform:arrow"] }],
  });
  const arrow = actionsOf(stacked).find((a) => a.op === "arrow" && a.id === "transform:arrow");
  assert.equal(arrow.labelAt[0], 318);
});

test("a wrap-up beat with no reveal or focus does not dim structural scenes", () => {
  const plot = compilePattern({
    title: "Plot",
    pattern: "plot",
    data: { values: [{ label: "A", value: 1 }, { label: "B", value: 2 }, { label: "C", value: 3 }] },
    beats: [
      { say: "First.", reveal: ["v0"], focus: ["v0"] },
      { say: "Second.", reveal: ["v1"], focus: ["v1"] },
      { say: "Third.", reveal: ["v2"], focus: ["v2"] },
      { say: "So it grows." },
    ],
  });
  const last = plot.beats[3];
  assert.equal(last.focus, undefined);
  assert.equal(last.write.length, 0);
});

test("network hub chords place labels apart", () => {
  const network = compilePattern({
    title: "Hub",
    pattern: "network",
    data: {
      nodes: Array.from({ length: 7 }, (_, i) => ({ id: `n${i}`, label: `N${i}` })),
      edges: [
        { id: "e1", from: "n0", to: "n2", label: "sends" },
        { id: "e2", from: "n0", to: "n3", label: "sends" },
        { id: "e3", from: "n0", to: "n4", label: "sends" },
      ],
    },
    beats: [{ say: "All.", reveal: ["n0", "n2", "n3", "n4", "e1", "e2", "e3"] }],
  });
  const labels = actionsOf(network)
    .filter((a) => a.op === "arrow" && a.label)
    .map((a) => a.labelAt);
  assert.equal(labels.length, 3);
  for (let i = 0; i < labels.length; i++) {
    for (let j = i + 1; j < labels.length; j++) {
      assert.ok(Math.hypot(labels[i][0] - labels[j][0], labels[i][1] - labels[j][1]) > 12);
    }
  }
});

test("adjacent ring edge labels stay clear of node boxes", () => {
  const cases = [
    compilePattern({
      title: "State3",
      pattern: "state",
      data: {
        states: Array.from({ length: 3 }, (_, i) => ({ id: `s${i}`, label: `S${i}` })),
        transitions: Array.from({ length: 3 }, (_, i) => ({
          id: `t${i}`,
          from: `s${i}`,
          to: `s${(i + 1) % 3}`,
          label: "requests",
        })),
      },
      beats: [{ say: "All.", reveal: ["s0", "s1", "s2", "t0", "t1", "t2"] }],
    }),
    compilePattern({
      title: "State4",
      pattern: "state",
      data: {
        states: Array.from({ length: 4 }, (_, i) => ({ id: `s${i}`, label: `S${i}` })),
        transitions: Array.from({ length: 4 }, (_, i) => ({
          id: `t${i}`,
          from: `s${i}`,
          to: `s${(i + 1) % 4}`,
          label: "requests",
        })),
      },
      beats: [{ say: "All.", reveal: ["s0", "s1", "s2", "s3", "t0", "t1", "t2", "t3"] }],
    }),
    compilePattern({
      title: "State5",
      pattern: "state",
      data: {
        states: Array.from({ length: 5 }, (_, i) => ({ id: `s${i}`, label: `S${i}` })),
        transitions: Array.from({ length: 5 }, (_, i) => ({
          id: `t${i}`,
          from: `s${i}`,
          to: `s${(i + 1) % 5}`,
          label: "requests",
        })),
      },
      beats: [{ say: "All.", reveal: ["s0", "s1", "s2", "s3", "s4", "t0", "t1", "t2", "t3", "t4"] }],
    }),
    compilePattern({
      title: "Net5",
      pattern: "network",
      data: {
        nodes: Array.from({ length: 5 }, (_, i) => ({ id: `n${i}`, label: `N${i}` })),
        edges: Array.from({ length: 5 }, (_, i) => ({
          id: `e${i}`,
          from: `n${i}`,
          to: `n${(i + 1) % 5}`,
          label: "requests",
        })),
      },
      beats: [{ say: "All.", reveal: ["n0", "n1", "n2", "n3", "n4", "e0", "e1", "e2", "e3", "e4"] }],
    }),
    compilePattern({
      title: "Net7",
      pattern: "network",
      data: {
        nodes: Array.from({ length: 7 }, (_, i) => ({ id: `n${i}`, label: `N${i}` })),
        edges: Array.from({ length: 7 }, (_, i) => ({
          id: `e${i}`,
          from: `n${i}`,
          to: `n${(i + 1) % 7}`,
          label: "go",
        })),
      },
      beats: [{ say: "All.", reveal: ["n0", "n1", "n2", "n3", "n4", "n5", "n6", "e0", "e1", "e2", "e3", "e4", "e5", "e6"] }],
    }),
  ];
  for (const compiled of cases) {
    const actions = actionsOf(compiled);
    const boxes = actions.filter((a) => a.op === "box");
    const labels = actions.filter((a) => a.op === "arrow" && a.label && a.labelAt);
    for (const label of labels) {
      const w = label.label.length * 11 * 0.58;
      const h = 11;
      const rect = {
        x: label.labelAt[0] - w / 2,
        y: label.labelAt[1] - h / 2,
        w,
        h,
      };
      for (const box of boxes) {
        assert.equal(boxesOverlap(rect, box), false, `${compiled.title}: label ${label.label} overlaps ${box.id}`);
      }
    }
  }
});

test("quadrant items nudge apart and focus-only beats reveal their focus", () => {
  const quadrant = compilePattern({
    title: "Q",
    pattern: "quadrant",
    data: {
      xLabel: "X",
      yLabel: "Y",
      items: [
        { id: "a", label: "A", x: 20, y: 80 },
        { id: "b", label: "B", x: 30, y: 70 },
      ],
    },
    beats: [{ say: "Both.", reveal: ["a", "b"] }],
  });
  const boxes = actionsOf(quadrant).filter((a) => a.op === "box");
  assert.equal(boxesOverlap(boxes[0], boxes[1]), false);

  const focusOnly = compilePattern({
    title: "Focus ahead",
    pattern: "flow",
    data: { items: [{ id: "a", label: "A" }, { id: "b", label: "B" }, { id: "c", label: "C" }] },
    beats: [{ say: "Start with C.", focus: ["c"] }, { say: "Then the rest.", reveal: ["a", "b"] }],
  });
  const first = focusOnly.beats[0];
  assert.ok(first.write.some((a) => a.op === "box" && a.id === "c"));
  assert.deepEqual(first.focus, ["c"]);

  const trace = compilePattern({
    title: "Pointer first",
    pattern: "trace",
    data: { items: [{ id: "a", label: "1" }, { id: "b", label: "2" }] },
    beats: [{ say: "Start here.", focus: ["pointer"] }, { say: "Next.", reveal: ["b"], focus: ["b"] }],
  });
  const traceFirst = trace.beats[0];
  assert.ok(traceFirst.write.some((a) => a.op === "circle" && a.id === "pointer"));
  assert.ok(traceFirst.write.some((a) => a.op === "box" && a.id === "a"));
});

test("revealing a transition also reveals its endpoints, and short arrows stay long enough", () => {
  const state = compilePattern({
    title: "Order",
    pattern: "state",
    data: {
      states: [{ id: "a", label: "A" }, { id: "b", label: "B" }],
      transitions: [{ id: "t1", from: "a", to: "b", label: "go" }],
    },
    beats: [{ say: "A.", reveal: ["a"], focus: ["a"] }, { say: "Then the arrow.", reveal: ["t1"], focus: ["t1"] }],
  });
  const second = state.beats[1];
  const ids = second.write.map((a) => a.id);
  assert.ok(ids.indexOf("b") < ids.indexOf("t1"));
  assert.ok(second.focus.includes("b") && second.focus.includes("t1"));

  const flow = compilePattern({
    title: "Vertical",
    pattern: "flow",
    variant: "vertical",
    data: { items: Array.from({ length: 6 }, (_, i) => ({ id: `i${i}`, label: `I${i}` })) },
    beats: [{ say: "All.", reveal: ["i0", "i1", "i2", "i3", "i4", "i5"] }],
  });
  const arrows = actionsOf(flow).filter((a) => a.op === "arrow");
  assert.ok(arrows.every((a) => Math.hypot(a.to[0] - a.from[0], a.to[1] - a.from[1]) >= 20));

  const cycle = compilePattern({
    title: "Cycle",
    pattern: "cycle",
    data: { items: Array.from({ length: 6 }, (_, i) => ({ id: `c${i}`, label: `C${i}` })) },
    beats: [{ say: "All.", reveal: ["c0", "c1", "c2", "c3", "c4", "c5"] }],
  });
  const cycleArrows = actionsOf(cycle).filter((a) => a.op === "arrow");
  assert.ok(cycleArrows.every((a) => Math.hypot(a.to[0] - a.from[0], a.to[1] - a.from[1]) >= 18));
});

test("lower-half state self-loops arch below the box and crossing labels separate", () => {
  const state = compilePattern({
    title: "Loop lower",
    pattern: "state",
    data: {
      states: [
        { id: "idle", label: "Idle" },
        { id: "loading", label: "Loading" },
        { id: "done", label: "Done" },
      ],
      transitions: [
        { id: "t0", from: "idle", to: "loading" },
        { id: "t1", from: "loading", to: "done" },
        { id: "retry", from: "loading", to: "loading", label: "retry" },
      ],
    },
    beats: [{ say: "All.", reveal: ["idle", "loading", "done", "t0", "t1", "retry"] }],
  });
  const loadingBox = actionsOf(state).find((a) => a.op === "box" && a.id === "loading");
  const loop = actionsOf(state).find((a) => a.op === "stroke" && a.id === "retry");
  assert.ok(loop.points.every((p) => p[1] >= loadingBox.at[1] + loadingBox.h - 1));

  const cross = compilePattern({
    title: "Cross",
    pattern: "state",
    data: {
      states: Array.from({ length: 4 }, (_, i) => ({ id: `s${i}`, label: `S${i}` })),
      transitions: [
        { id: "d1", from: "s0", to: "s2", label: "diag one" },
        { id: "d2", from: "s1", to: "s3", label: "diag two" },
      ],
    },
    beats: [{ say: "All.", reveal: ["s0", "s1", "s2", "s3", "d1", "d2"] }],
  });
  const diag = actionsOf(cross).filter((a) => a.op === "arrow" && a.labelAt);
  assert.equal(diag.length, 2);
  assert.ok(Math.hypot(diag[0].labelAt[0] - diag[1].labelAt[0], diag[0].labelAt[1] - diag[1].labelAt[1]) > 20);
});

test("revealing a transition with no focus focuses its endpoints too", () => {
  const compiled = compilePattern({
    title: "No focus",
    pattern: "state",
    data: {
      states: [{ id: "a", label: "A" }, { id: "b", label: "B" }],
      transitions: [{ id: "t0", from: "a", to: "b", label: "go" }],
    },
    beats: [{ say: "The arrow.", reveal: ["t0"] }],
  });
  const focus = compiled.beats[0].focus;
  assert.ok(focus.includes("a") && focus.includes("b") && focus.includes("t0"));
});

test("quadrant nudging avoids corner titles", () => {
  const compiled = compilePattern({
    title: "Quadrant titles",
    pattern: "quadrant",
    data: {
      xLabel: "X",
      yLabel: "Y",
      quadrants: ["Slow and costly", "Fast and costly", "Slow and cheap", "Fast and cheap"],
      items: [
        { id: "a", label: "A", x: 15, y: 92 },
        { id: "b", label: "B", x: 22, y: 94 },
        { id: "c", label: "C", x: 12, y: 88 },
      ],
    },
    beats: [{ say: "All.", reveal: ["a", "b", "c"] }],
  });
  const boxes = actionsOf(compiled).filter((a) => a.op === "box");
  const titles = actionsOf(compiled).filter((a) => a.op === "text" && a.small && a.tone === "muted" && a.y !== undefined);
  for (const box of boxes) {
    assert.ok(box.at[1] >= 26);
    for (const title of titles) {
      const titleRect = { x: title.at[0], y: title.at[1], w: title.text.length * 12 * 0.58, h: 12 };
      assert.equal(boxesOverlap(box, titleRect), false);
    }
  }
});

test("focus on a flow item dims earlier items", () => {
  const flow = compilePattern({
    title: "Flow focus",
    pattern: "flow",
    data: { items: [{ id: "a", label: "A" }, { id: "b", label: "B" }, { id: "c", label: "C" }] },
    beats: [
      { say: "A.", reveal: ["a"], focus: ["a"] },
      { say: "B.", reveal: ["b"], focus: ["b"] },
      { say: "C.", reveal: ["c"], focus: ["c"] },
    ],
  });
  assert.deepEqual(flow.beats[1].focus, ["b"]);
  const marks = visibleMarks(flow.beats, 1, 1, false, []);
  const a = marks.find((m) => m.action.id === "a");
  const b = marks.find((m) => m.action.id === "b");
  assert.equal(a.dimmed, true);
  assert.equal(b.dimmed, false);
});

test("cause fan reveals prerequisites before its effect", () => {
  const fan = compilePattern({
    title: "Fan",
    pattern: "cause",
    variant: "fan",
    data: {
      trigger: { id: "t", label: "T" },
      mechanism: [{ id: "m0", label: "M0" }, { id: "m1", label: "M1" }],
      effect: { id: "e", label: "E" },
    },
    beats: [{ say: "The effect.", reveal: ["e"] }],
  });
  const ids = fan.beats[0].write.map((a) => a.id);
  assert.ok(ids.indexOf("t") < ids.indexOf("e"));
  assert.ok(ids.indexOf("m0") < ids.indexOf("e"));
  assert.ok(ids.indexOf("m1") < ids.indexOf("e"));
});

test("validatePatternScene rejects malformed pattern scenes", () => {
  const base = {
    title: "Flow",
    pattern: "flow",
    data: { items: [{ id: "a", label: "A" }, { id: "b", label: "B" }] },
    beats: [{ say: "A then B.", reveal: ["a"], focus: ["a"] }],
  };
  assert.equal(validatePatternScene(base), null);
  assert.match(validatePatternScene({ ...base, pattern: "nope" }), /unknown pattern/);
  assert.match(validatePatternScene({ ...base, variant: "bogus" }), /variant/);
  assert.match(
    validatePatternScene({
      ...base,
      data: { items: [{ id: "a", label: "A" }, { id: "a", label: "B" }] },
    }),
    /duplicate/,
  );
  assert.match(
    validatePatternScene({
      ...base,
      beats: [{ say: "A.", reveal: ["a"], focus: ["a"], write: [] }],
    }),
    /cannot carry write/,
  );
});
