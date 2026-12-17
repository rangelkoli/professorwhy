import assert from "node:assert/strict";
import { test } from "node:test";

import { edgeRoute, graphFrom, layered, place, roadmapGraph } from "./graph.ts";

const size = { w: 100, h: 40, gapX: 20, gapY: 30 };
const layers = (ids, edges) => Object.fromEntries(layered(ids, edges));

test("a linear chain stacks one node per layer", () => {
  const out = layers(["a", "b", "c"], [
    { from: "a", to: "b" },
    { from: "b", to: "c" },
  ]);
  assert.deepEqual(out, {
    a: { layer: 0, slot: 0 },
    b: { layer: 1, slot: 0 },
    c: { layer: 2, slot: 0 },
  });
  const placed = place(layered(["a", "b", "c"], [{ from: "a", to: "b" }, { from: "b", to: "c" }]), size);
  assert.deepEqual(placed, {
    nodes: [
      { id: "a", x: 0, y: 0 },
      { id: "b", x: 0, y: 70 },
      { id: "c", x: 0, y: 140 },
    ],
    width: 100,
    height: 180,
  });
});

test("a diamond puts the shared prerequisite on top and the join on the bottom", () => {
  const out = layers(["a", "b", "c", "d"], [
    { from: "a", to: "b" },
    { from: "a", to: "c" },
    { from: "b", to: "d" },
    { from: "c", to: "d" },
  ]);
  assert.deepEqual(out, {
    a: { layer: 0, slot: 0 },
    b: { layer: 1, slot: 0 },
    c: { layer: 1, slot: 1 },
    d: { layer: 2, slot: 0 },
  });
  const placed = place(
    layered(["a", "b", "c", "d"], [
      { from: "a", to: "b" },
      { from: "a", to: "c" },
      { from: "b", to: "d" },
      { from: "c", to: "d" },
    ]),
    size,
  );
  assert.equal(placed.width, 220);
  assert.equal(placed.height, 180);
  assert.deepEqual(
    placed.nodes.map((node) => [node.id, node.x, node.y]),
    [
      ["a", 60, 0],
      ["b", 0, 70],
      ["c", 120, 70],
      ["d", 60, 140],
    ],
  );
});

test("two roots share the first layer and centre above a single child", () => {
  const out = layers(["a", "b", "c"], [
    { from: "a", to: "c" },
    { from: "b", to: "c" },
  ]);
  assert.deepEqual(out, {
    a: { layer: 0, slot: 0 },
    b: { layer: 0, slot: 1 },
    c: { layer: 1, slot: 0 },
  });
  const placed = place(layered(["a", "b", "c"], [{ from: "a", to: "c" }, { from: "b", to: "c" }]), size);
  assert.deepEqual(placed.nodes.find((node) => node.id === "c"), { id: "c", x: 60, y: 70 });
});

test("a cycle terminates and places nodes deterministically", () => {
  const ids = ["a", "b", "c"];
  const edges = [
    { from: "a", to: "b" },
    { from: "b", to: "a" },
    { from: "c", to: "a" },
  ];
  const first = layered(ids, edges);
  const second = layered(ids, edges);
  assert.deepEqual([...first], [...second]);
  assert.deepEqual(Object.fromEntries(first), {
    c: { layer: 0, slot: 0 },
    a: { layer: 1, slot: 0 },
    b: { layer: 2, slot: 0 },
  });
});

test("one barycentre pass orders a layer by its predecessors", () => {
  const out = layers(["r1", "r2", "c1", "c2"], [
    { from: "r1", to: "c2" },
    { from: "r2", to: "c1" },
  ]);
  assert.deepEqual(out.r1, { layer: 0, slot: 0 });
  assert.deepEqual(out.r2, { layer: 0, slot: 1 });
  assert.deepEqual(out.c2, { layer: 1, slot: 0 });
  assert.deepEqual(out.c1, { layer: 1, slot: 1 });
});

test("roadmapGraph points arrows from prerequisites to topics and tolerates legacy rows", () => {
  const graph = roadmapGraph([
    { id: "a" },
    { id: "b", requires: ["a"] },
    { id: "c", requires: ["a", "missing", "a"] },
    { id: "d" },
  ]);
  assert.deepEqual(graph, {
    ids: ["a", "b", "c", "d"],
    edges: [
      { from: "a", to: "b" },
      { from: "a", to: "c" },
    ],
  });
  assert.deepEqual(layers(graph.ids, graph.edges), {
    a: { layer: 0, slot: 0 },
    b: { layer: 1, slot: 0 },
    c: { layer: 1, slot: 1 },
    d: { layer: 0, slot: 1 },
  });
});

test("a direct forward edge runs from bottom centre to top centre", () => {
  const top = { x: 0, y: 0, w: 100, h: 40 };
  const bottom = { x: 0, y: 80, w: 100, h: 40 };
  const route = edgeRoute(top, bottom, [top, bottom]);
  assert.equal(route.side, false);
  assert.equal(route.path, "M 50 40 C 50 60 50 60 50 80");
  assert.deepEqual(route.label, { x: 50, y: 60, anchor: "middle" });
});

test("a back edge leaves and enters through the gap above its row on a side lane", () => {
  const a = { x: 0, y: 100, w: 100, h: 40 };
  const b = { x: 0, y: 100, w: 100, h: 40 };
  const route = edgeRoute(a, b, [a, b]);
  assert.equal(route.side, true);
  assert.equal(route.path, "M 50 100 C 50 84 124 84 124 68 L 124 68 C 124 84 50 84 50 100");
  assert.deepEqual(route.label, { x: 128, y: 80, anchor: "start" });
  const next = edgeRoute(a, b, [a, b], 1);
  assert.equal(next.path.includes("127"), true);
  assert.deepEqual(next.label, { x: 131, y: 92, anchor: "start" });
});

test("an edge that skips a layer routes around the side of the nodes between", () => {
  const top = { x: 0, y: 0, w: 100, h: 40 };
  const middle = { x: 0, y: 70, w: 100, h: 40 };
  const bottom = { x: 0, y: 140, w: 100, h: 40 };
  const route = edgeRoute(top, bottom, [top, middle, bottom]);
  assert.equal(route.side, true);
  assert.equal(route.path, "M 50 40 C 50 64 124 64 124 88 L 124 92 C 124 116 50 116 50 140");
  assert.deepEqual(route.label, { x: 128, y: 90, anchor: "start" });
  const direct = edgeRoute(top, middle, [top, middle, bottom]);
  assert.equal(direct.side, false);
  assert.equal(direct.path, "M 50 40 C 50 55 50 55 50 70");
});

test("graphFrom rejects shapes the renderer cannot trust", () => {
  const good = {
    ideas: [
      { id: "a", kind: "concept", label: "A", summary: "A thing.", parts: [0] },
      { id: "b", kind: "claim", label: "B", summary: "A claim.", parts: [] },
      { id: "c", kind: "misconception", label: "C", summary: "A wrong picture.", parts: [1] },
    ],
    links: [{ from: "a", to: "b", relation: "leads to" }],
  };
  assert.deepEqual(graphFrom(good), good);
  assert.throws(() => graphFrom({ ideas: good.ideas.slice(0, 2), links: [] }));
  assert.throws(() => graphFrom({ ...good, links: [{ from: "a", to: "b", relation: "causes" }] }));
  assert.throws(() => graphFrom({ ...good, links: [{ from: "a", to: "ghost", relation: "leads to" }] }));
  assert.throws(() => graphFrom({ ...good, links: [{ from: "a", to: "a", relation: "leads to" }] }));
  assert.throws(() => graphFrom({ ...good, ideas: [good.ideas[0], good.ideas[0], good.ideas[2]] }));
  assert.throws(() => graphFrom({ ...good, ideas: [{ ...good.ideas[0], parts: [-1] }, ...good.ideas.slice(1)] }));
});

test("graphFrom accepts a deep lesson graph at the limit and rejects one past it", () => {
  const ideas = Array.from({ length: 30 }, (_, i) => ({
    id: `i${i}`,
    kind: "concept",
    label: `Idea ${i}`,
    summary: "Summary.",
    parts: [0],
  }));
  const links = Array.from({ length: 48 }, (_, i) => ({
    from: `i${i % 29}`,
    to: `i${(i % 29) + 1}`,
    relation: "leads to",
  }));
  assert.equal(graphFrom({ ideas, links }).ideas.length, 30);
  assert.equal(graphFrom({ ideas, links }).links.length, 48);
  assert.throws(() =>
    graphFrom({
      ideas: [...ideas, { id: "extra", kind: "concept", label: "Extra", summary: "Summary.", parts: [0] }],
      links,
    }),
  );
  assert.throws(() =>
    graphFrom({
      ideas,
      links: [...links, { from: "i0", to: "i1", relation: "leads to" }],
    }),
  );
});
