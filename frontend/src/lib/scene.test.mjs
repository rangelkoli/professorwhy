import assert from "node:assert/strict";
import { test } from "node:test";

import {
  between,
  hasBeats,
  layout,
  motionDur,
  motionEnd,
  motionStart,
  motionsOf,
  promptScene,
  revealTime,
  STEP_SECONDS,
  stepRanks,
} from "./scene.ts";

const measure = (text) => text.length * 10;
const run = (scene) => layout(scene, measure);
const node = (id, label = id) => ({ t: "node", id, label });

test("a row lays boxes left to right, centered on the tallest", () => {
  const placed = run({
    root: { t: "row", gap: 20, kids: [node("a", "A"), node("b", "B")] },
  });

  assert.deepEqual(
    placed.leaves.map((leaf) => [leaf.x, leaf.y]),
    [
      [0, 0],
      [82, 0],
    ],
  );
  assert.equal(placed.width, 144);
  assert.equal(placed.height, 34);
});

test("a column centers each child on the widest", () => {
  const placed = run({
    root: { t: "column", gap: 10, kids: [node("a", "Short"), node("b", "A much longer label")] },
  });

  const wide = placed.leaves[1].w;
  assert.equal(placed.leaves[1].x, 0);
  assert.ok(placed.leaves[0].x > 0);
  assert.equal(placed.width, wide);
  assert.deepEqual(
    placed.leaves.map((leaf) => leaf.y),
    [0, 44],
  );
});

test("a free container puts a circle's centre on its at point", () => {
  const placed = run({
    root: {
      t: "free",
      w: 300,
      h: 200,
      kids: [{ t: "shape", shape: "circle", at: [100, 100], r: 30 }],
    },
  });

  assert.deepEqual(
    placed.leaves.map((leaf) => [leaf.x, leaf.y, leaf.w, leaf.h]),
    [[70, 70, 60, 60]],
  );
});

test("a line keeps its own start point instead of being centred", () => {
  const placed = run({
    root: {
      t: "free",
      w: 300,
      h: 200,
      kids: [{ t: "shape", shape: "line", at: [10, 20], to: [90, 20] }],
    },
  });

  assert.deepEqual(
    placed.leaves.map((leaf) => [leaf.x, leaf.y]),
    [[10, 20]],
  );
});

test("an edge between two boxes is trimmed to their edges", () => {
  const placed = run({
    root: { t: "row", gap: 40, kids: [node("a", "A"), node("b", "B")] },
    edges: [{ from: "a", to: "b" }],
  });

  const [edge] = placed.edges;
  assert.equal(edge.marker, true);
  assert.equal(edge.d, "M 62 17 L 102 17");
});

test("a backward edge drops below both boxes instead of cutting through", () => {
  const placed = run({
    root: { t: "row", gap: 40, kids: [node("a", "A"), node("b", "B")] },
    edges: [{ from: "b", to: "a", label: "reset" }],
  });

  const [edge] = placed.edges;
  assert.match(edge.d, /^M 133 34 C 133 68, 31 68, 31 34$/);
  assert.equal(edge.labelAt[1], 60);
});

test("a self edge loops above its box", () => {
  const placed = run({
    root: { t: "row", kids: [node("a", "A")] },
    edges: [{ from: "a", to: "a", label: "tick" }],
  });

  const [edge] = placed.edges;
  assert.match(edge.d, /^M 19 0 C /);
  assert.equal(edge.labelAt[1], -34);
});

test("an edge naming a missing box is dropped", () => {
  const placed = run({
    root: { t: "row", kids: [node("a", "A")] },
    edges: [{ from: "a", to: "missing" }],
  });

  assert.deepEqual(placed.edges, []);
});

test("a container's step reaches its leaves, and a leaf can override it", () => {
  const placed = run({
    root: { t: "row", step: 2, kids: [node("a"), { ...node("b"), step: 3 }] },
  });

  assert.deepEqual(
    placed.leaves.map((leaf) => leaf.step),
    [2, 3],
  );
});

test("a ring places children evenly around its centre", () => {
  const placed = run({
    root: { t: "ring", r: 100, kids: [node("a", "A"), node("b", "B"), node("c", "C"), node("d", "D")] },
  });

  const centres = placed.leaves.map((leaf) => [leaf.x + leaf.w / 2, leaf.y + leaf.h / 2]);
  const middle = placed.width / 2;
  assert.equal(centres[0][0], middle);
  assert.ok(centres[0][1] < middle);
  assert.ok(centres[2][1] > middle);
  assert.ok(centres[1][0] > middle + 90);
});

test("a tree centres each node over its children, one level below", () => {
  const tree = (id, kids = []) => ({ t: "tree", node: node(id), kids, gap: 20, level: 40 });
  const placed = run({
    root: tree("root", [tree("l", [node("l1"), node("l2")]), tree("r", [node("r1"), node("r2")])]),
    edges: [
      { from: "root", to: "l" },
      { from: "root", to: "r" },
    ],
  });

  const centre = (id) => {
    const box = placed.boxes[id];
    return [box.x + box.w / 2, box.y + box.h / 2];
  };
  const [rootX, rootY] = centre("root");
  const [lX, lY] = centre("l");
  const [rX, rY] = centre("r");

  assert.equal(rootX, (lX + rX) / 2);
  assert.equal(lY, rY);
  assert.ok(lY > rootY);

  assert.equal(centre("l1")[1], centre("l2")[1]);
  assert.equal(centre("r1")[1], centre("r2")[1]);
  assert.equal(centre("l")[0], (centre("l1")[0] + centre("l2")[0]) / 2);
  assert.equal(centre("r")[0], (centre("r1")[0] + centre("r2")[0]) / 2);
});

test("a tree draws its own parent-to-child arrows", () => {
  const tree = (id, kids = []) => ({ t: "tree", node: node(id), kids });
  const placed = run({
    root: tree("root", [tree("l", [node("l1")]), tree("r", [node("r1")])]),
  });

  assert.deepEqual(
    placed.edges.map((edge) => [edge.from, edge.to, edge.marker]),
    [
      ["root", "l", true],
      ["l", "l1", true],
      ["root", "r", true],
      ["r", "r1", true],
    ],
  );
});

test("a listed edge replaces the tree's own arrow instead of doubling it", () => {
  const tree = (id, kids = []) => ({ t: "tree", node: node(id), kids });
  const placed = run({
    root: tree("root", [node("l"), node("r")]),
    edges: [{ from: "root", to: "l", label: "calls" }],
  });

  assert.equal(placed.edges.length, 2);
  assert.equal(placed.edges.find((edge) => edge.to === "l").label, "calls");
});

test("a tree's own arrow is revealed with the child's step", () => {
  const placed = run({
    root: {
      t: "tree",
      step: 1,
      node: node("root"),
      kids: [{ ...node("kid"), step: 3 }],
    },
  });

  assert.equal(placed.edges[0].step, 3);
});

test("an edge down to a left child runs straight, not around the back", () => {
  const placed = run({
    root: {
      t: "column",
      gap: 30,
      kids: [node("p", "P"), { t: "row", gap: 40, kids: [node("l", "L"), node("r", "R")] }],
    },
    edges: [{ from: "p", to: "l" }],
  });

  assert.match(placed.edges[0].d, /^M [\d.]+ [\d.]+ L [\d.]+ [\d.]+$/);
});

test("a wide parent still keeps its children's subtrees from overlapping", () => {
  const tree = (id, kids = []) => ({ t: "tree", node: node(id, "A much wider label"), kids, gap: 16 });
  const placed = run({
    root: tree("root", [tree("l", [node("l1"), node("l2")]), tree("r", [node("r1"), node("r2")])]),
  });

  const right = placed.boxes.l2.x + placed.boxes.l2.w;
  assert.ok(right <= placed.boxes.r1.x, `left leaves end at ${right}, right leaves start at ${placed.boxes.r1.x}`);
});

/** Every coordinate an edge's path and label use must land inside the padded canvas. */
const assertOnCanvas = (placed) => {
  const { width, height, pad } = placed;
  for (const edge of placed.edges) {
    const nums = edge.d.match(/-?[\d.]+/g).map(Number);
    const pts = [];
    for (let i = 0; i < nums.length; i += 2) pts.push([nums[i], nums[i + 1]]);
    if (edge.labelAt) pts.push(edge.labelAt);
    for (const [x, y] of pts) {
      assert.ok(x >= -pad.left && x <= width + pad.right, `x ${x} off canvas in ${edge.d}`);
      assert.ok(y >= -pad.top && y <= height + pad.bottom, `y ${y} off canvas in ${edge.d}`);
    }
  }
};

test("a node or dot in a free container is centred on its at", () => {
  const placed = run({
    root: {
      t: "free",
      w: 300,
      h: 200,
      kids: [
        { ...node("a", "A"), at: [100, 50] },
        { t: "dot", id: "d", at: [200, 150] },
      ],
    },
  });

  const centres = placed.leaves.map((leaf) => [leaf.x + leaf.w / 2, leaf.y + leaf.h / 2]);
  assert.deepEqual(centres, [
    [100, 50],
    [200, 150],
  ]);
});

test("the canvas pad grows to hold a backward edge's dip and label", () => {
  const placed = run({
    root: { t: "row", gap: 40, kids: [node("a", "A"), node("b", "B")] },
    edges: [{ from: "b", to: "a", label: "reset" }],
  });

  assert.ok(placed.pad.bottom >= 34, `bottom pad ${placed.pad.bottom}`);
  assertOnCanvas(placed);
});

test("the canvas pad grows to hold a self loop and its label above the box", () => {
  const placed = run({
    root: { t: "row", kids: [node("a", "A")] },
    edges: [{ from: "a", to: "a", label: "tick" }],
  });

  assert.ok(placed.pad.top >= 41, `top pad ${placed.pad.top}`);
  assertOnCanvas(placed);
});

test("a curved edge's control point stays on the canvas", () => {
  const placed = run({
    root: { t: "column", gap: 40, kids: [node("a", "A"), node("b", "B")] },
    edges: [{ from: "a", to: "b", curve: true, label: "bend" }],
  });

  assertOnCanvas(placed);
});

test("edges inside the root leave the 14px side pad alone; height is lifted to the 80px minimum", () => {
  const placed = run({
    root: { t: "row", gap: 20, kids: [node("a", "Alpha"), node("b", "Beta"), node("c", "Gamma")] },
    edges: [{ from: "a", to: "b" }],
  });

  assert.deepEqual(placed.pad, { top: 23, right: 14, bottom: 23, left: 14 });
});

test("a circle node gets a square box", () => {
  const placed = run({ root: { t: "row", kids: [{ ...node("a", "A"), shape: "circle" }] } });

  const [leaf] = placed.leaves;
  assert.equal(leaf.h, leaf.w);
  assert.equal(placed.boxes.a.h, placed.boxes.a.w);
});

test("motion between two nodes with no edge falls back to the straight line between centres", () => {
  const a = { x: 0, y: 0, w: 20, h: 20 };
  const b = { x: 100, y: 40, w: 20, h: 20 };

  assert.deepEqual(between(a, b, 0), [10, 10]);
  assert.deepEqual(between(a, b, 0.5), [60, 30]);
  assert.deepEqual(between(a, b, 1), [110, 50]);
});

test("a line inside a free container keeps its step", () => {
  const placed = run({
    root: {
      t: "free",
      w: 300,
      h: 200,
      step: 1,
      kids: [
        { t: "shape", shape: "line", at: [10, 20], to: [90, 20], step: 3 },
        { t: "shape", shape: "line", at: [10, 40], to: [90, 40] },
      ],
    },
  });

  assert.deepEqual(
    placed.leaves.map((leaf) => leaf.step),
    [3, 1],
  );
});

test("a polygon outside free is sized by its points", () => {
  const placed = run({
    root: { t: "row", kids: [{ t: "shape", shape: "polygon", points: [[10, 10], [70, 10], [40, 50]] }] },
  });

  assert.equal(placed.width, 60);
  assert.equal(placed.height, 40);
});

test("a line outside free is sized by its two ends", () => {
  const placed = run({
    root: { t: "column", kids: [{ t: "shape", shape: "line", at: [90, 60], to: [10, 20] }] },
  });

  assert.equal(placed.width, 80);
  assert.equal(placed.height, 40);
});

test("a label with no room between two boxes goes under the row", () => {
  const placed = run({
    root: { t: "row", gap: 8, kids: [node("a", "A"), node("b", "B")] },
    edges: [{ from: "a", to: "b", label: "first arrow" }],
  });

  const bottom = Math.max(...placed.leaves.map((leaf) => leaf.y + leaf.h));
  const [edge] = placed.edges;
  assert.ok(edge.labelAt[1] > bottom, `label at ${edge.labelAt[1]}, row ends at ${bottom}`);
});

test("an edge through a box between its ends drops below the row", () => {
  const placed = run({
    root: { t: "row", gap: 8, kids: [node("a", "A"), node("b", "B"), node("c", "C")] },
    edges: [{ from: "a", to: "c", label: "sum" }],
  });

  const bottom = Math.max(...placed.leaves.map((leaf) => leaf.y + leaf.h));
  const [edge] = placed.edges;
  assert.ok(edge.labelAt[1] > bottom, `label at ${edge.labelAt[1]}, row ends at ${bottom}`);
  assert.ok(placed.pad.bottom >= 26, `bottom pad ${placed.pad.bottom}`);
});

test("a label that fits the gap stays beside its arrow", () => {
  const placed = run({
    root: { t: "row", gap: 40, kids: [node("a", "A"), node("b", "B")] },
    edges: [{ from: "a", to: "b", label: "q" }],
  });

  const bottom = Math.max(...placed.leaves.map((leaf) => leaf.y + leaf.h));
  const [edge] = placed.edges;
  assert.ok(edge.labelAt[1] < bottom);
});

test("a tiny figure still gets at least a 120 by 80 canvas, centred", () => {
  const placed = run({ root: { t: "row", kids: [{ t: "dot", id: "d" }] } });

  const { pad } = placed;
  assert.equal(placed.width + pad.left + pad.right, 120);
  assert.equal(placed.height + pad.top + pad.bottom, 80);
  assert.equal(pad.left, pad.right);
  assert.equal(pad.top, pad.bottom);
});

test("motionsOf normalizes a single motion, a list, and nothing", () => {
  const pulse = { kind: "pulse", period: 1 };
  const grow = { kind: "grow" };

  assert.deepEqual(motionsOf(undefined), []);
  assert.deepEqual(motionsOf(pulse), [pulse]);
  assert.deepEqual(motionsOf([pulse, grow]), [pulse, grow]);
});

test("motionDur applies defaults per kind and keeps explicit durations", () => {
  assert.equal(motionDur({ kind: "along", from: "a", to: "b", dur: 3 }), 3);
  assert.equal(motionDur({ kind: "swap", with: "b", at: 0 }), 0.42);
  assert.equal(motionDur({ kind: "swap", with: "b", at: 0, dur: 0.2 }), 0.2);
  assert.equal(motionDur({ kind: "draw" }), 1.2);
  assert.equal(motionDur({ kind: "grow", dur: 0.5 }), 0.5);
  assert.equal(motionDur({ kind: "pulse", period: 1 }), 0);
  assert.equal(motionDur({ kind: "pulse", period: 1, dur: 2 }), 2);
});

test("stepRanks orders distinct steps so 0/1 and gapped steps both build up", () => {
  assert.deepEqual([...stepRanks([undefined, 1, 0, 1, 3, 4])], [[0, 0], [1, 1], [3, 2], [4, 3]]);
  assert.equal(revealTime(stepRanks([0, 1]).get(1)), STEP_SECONDS);
  assert.equal(revealTime(0), 0);
  assert.equal(revealTime(2), 2 * STEP_SECONDS);
});

test("motionStart adds at to the step reveal time", () => {
  const draw = { kind: "draw", at: 0.25 };
  const swap = { kind: "swap", with: "b", at: 0.5 };

  assert.equal(motionStart(0, draw), 0.25);
  assert.equal(motionStart(2, draw), 2 * STEP_SECONDS + 0.25);
  assert.equal(motionStart(0, swap), 0.5);
});

test("motionEnd holds one-shot motions and reports Infinity for repeats and continuous beats", () => {
  assert.equal(motionEnd(0, { kind: "along", from: "a", to: "b", dur: 1.5 }), 1.5);
  assert.equal(motionEnd(0, { kind: "along", from: "a", to: "b", dur: 1.5, loop: true }), Infinity);
  assert.equal(motionEnd(1, { kind: "swap", with: "b", at: 0.3 }), STEP_SECONDS + 0.3 + 0.42);
  assert.equal(motionEnd(0, { kind: "draw", at: 0.2 }), 0.2 + 1.2);
  assert.equal(motionEnd(0, { kind: "grow", dur: 0.5 }), 0.5);
  assert.equal(motionEnd(0, { kind: "grow", loop: true }), Infinity);
  assert.equal(motionEnd(0, { kind: "pulse", period: 1 }), Infinity);
  assert.equal(motionEnd(0, { kind: "pulse", period: 1, dur: 2, at: 0.5 }), 2.5);
});

test("hasBeats tells a board script from a layout scene", () => {
  assert.equal(hasBeats({ beats: [{ say: "Hi.", write: [{ op: "clear" }] }] }), true);
  assert.equal(hasBeats({ root: { t: "row", kids: [] } }), false);
  assert.equal(hasBeats({ root: { t: "row", kids: [] }, beats: null }), false);
});

test("promptScene writes the title then the label in two beats", () => {
  const scene = promptScene("Fractions", "From memory");

  assert.equal(scene.title, "Fractions");
  assert.equal(hasBeats(scene), true);
  assert.deepEqual(
    scene.beats.map((beat) => beat.say),
    ["Fractions", "From memory"],
  );
  assert.deepEqual(
    scene.beats.map((beat) => beat.write.map((action) => [action.op, action.text])),
    [
      [["text", "Fractions"]],
      [["text", "From memory"]],
    ],
  );
  assert.equal(scene.beats[1].write[0].small, true);
  assert.ok(scene.beats[0].write[0].at[0] > 0);
});

test("layout carries an edge's motion into the placed edge", () => {
  const motion = { kind: "draw", at: 0.1, dur: 1 };
  const placed = run({
    root: { t: "row", gap: 40, kids: [node("a", "A"), node("b", "B")] },
    edges: [
      { from: "a", to: "b", motion },
      { from: "b", to: "a" },
    ],
  });

  assert.deepEqual(placed.edges[0].motion, motion);
  assert.equal(placed.edges[1].motion, undefined);
});
