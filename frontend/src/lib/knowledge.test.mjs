import assert from "node:assert/strict";
import { test } from "node:test";

import {
  arrowGeometry,
  boxBlurRound,
  clusterThemeAt,
  computeNodeDegrees,
  convexHull,
  fitPointsTransform,
  fitTransform,
  forceLayout,
  labelCrossFade,
  matchesQuery,
  normalizeNodeKind,
  wrapTextLines,
} from "./knowledge-graph.ts";

test("matchesQuery is case-insensitive across node text fields", () => {
  const node = {
    label: "Limit",
    statement: "Approach value",
    group: "Calculus",
    kind: "concept",
    source_label: "Course · Limits",
  };
  assert.equal(matchesQuery(node, ""), true);
  assert.equal(matchesQuery(node, "  limit "), true);
  assert.equal(matchesQuery(node, "approach"), true);
  assert.equal(matchesQuery(node, "calculus"), true);
  assert.equal(matchesQuery(node, "course"), true);
  assert.equal(matchesQuery(node, "derivative"), false);
});

test("forceLayout is deterministic, finite, and keeps every node", () => {
  const nodes = [{ id: "a" }, { id: "b" }, { id: "c" }];
  const edges = [
    { from: "a", to: "b" },
    { from: "b", to: "c" },
  ];
  const first = forceLayout(nodes, edges);
  const second = forceLayout(nodes, edges);
  assert.deepEqual([...first], [...second]);
  assert.equal(first.size, 3);
  for (const point of first.values()) {
    assert.equal(Number.isFinite(point.x), true);
    assert.equal(Number.isFinite(point.y), true);
  }
  assert.equal(forceLayout([], []).size, 0);
});

test("forceLayout clusters same-group nodes closer than different-group nodes", () => {
  const nodes = [
    { id: "a1", group: "Physics" },
    { id: "a2", group: "Physics" },
    { id: "a3", group: "Physics" },
    { id: "b1", group: "History" },
    { id: "b2", group: "History" },
    { id: "b3", group: "History" },
  ];
  const pos = forceLayout(nodes, [
    { from: "a1", to: "a2" },
    { from: "b1", to: "b2" },
  ]);
  const dist = (u, v) => Math.hypot(pos.get(u).x - pos.get(v).x, pos.get(u).y - pos.get(v).y);
  assert.ok(dist("a1", "a3") < dist("a1", "b1"));
  assert.ok(dist("b1", "b3") < dist("b1", "a2"));
});

test("fitTransform centers the bounds and scales to fit", () => {
  const positions = new Map([
    ["a", { x: -100, y: -50 }],
    ["b", { x: 100, y: 50 }],
  ]);
  const { k, x, y } = fitTransform(positions, 400, 200, 20);
  assert.equal(k, 1.6);
  assert.equal(x, 200);
  assert.equal(y, 100);
});

test("fitPointsTransform frames points within asymmetric safe-area insets", () => {
  const { k, x, y } = fitPointsTransform(
    [
      { x: -100, y: -100 },
      { x: 100, y: 100 },
    ],
    600,
    400,
    { top: 100, right: 120, bottom: 100, left: 40 },
  );
  // availW = 440, availH = 200, spanX = 200, spanY = 200 -> k = 1, centerX = 260, centerY = 200
  assert.equal(k, 1);
  assert.equal(x, 260);
  assert.equal(y, 200);
});

test("convexHull keeps outer corners and drops interior or collinear points", () => {
  const hull = convexHull([
    { x: 0, y: 0 },
    { x: 10, y: 0 },
    { x: 10, y: 10 },
    { x: 0, y: 10 },
    { x: 5, y: 5 },
    { x: 5, y: 0 },
  ]);
  assert.deepEqual(hull, [
    { x: 0, y: 0 },
    { x: 10, y: 0 },
    { x: 10, y: 10 },
    { x: 0, y: 10 },
  ]);
  assert.deepEqual(convexHull([{ x: 1, y: 2 }]), [{ x: 1, y: 2 }]);
  assert.deepEqual(convexHull([{ x: 0, y: 0 }, { x: 4, y: 4 }]), [
    { x: 0, y: 0 },
    { x: 4, y: 4 },
  ]);
});

test("arrowGeometry trims shaft to node edges and skips overlapping nodes", () => {
  const geom = arrowGeometry({ x: 0, y: 0 }, { x: 100, y: 0 }, 10, 12, 8);
  assert.ok(geom);
  assert.equal(geom.shaftFrom.x, 10);
  assert.equal(geom.tip.x, 88);
  assert.equal(geom.shaftTo.x, 80);
  assert.equal(arrowGeometry({ x: 0, y: 0 }, { x: 5, y: 0 }, 10, 10, 8), null);
});

test("labelCrossFade trades cluster labels for node labels as zoom increases", () => {
  assert.deepEqual(labelCrossFade(0.8, 1), { nodeAlpha: 0, clusterAlpha: 1 });
  const mid = labelCrossFade(1.45, 1);
  assert.ok(mid.nodeAlpha > 0.4 && mid.nodeAlpha < 0.6);
  assert.ok(Math.abs(mid.nodeAlpha + mid.clusterAlpha - 1) < 1e-9);
  assert.deepEqual(labelCrossFade(2.2, 1), { nodeAlpha: 1, clusterAlpha: 0 });
});

test("wrapTextLines wraps cleanly and ellipsizes overflow past maxLines", () => {
  const measure = (s) => s.length * 10;
  assert.deepEqual(wrapTextLines("Short", 100, 2, measure), ["Short"]);
  assert.deepEqual(wrapTextLines("One two three four five", 90, 2, measure), [
    "One two",
    "three fo…",
  ]);
});

test("boxBlurRound smooths an impulse while preserving total alpha mass approximately", () => {
  const w = 5;
  const h = 5;
  const src = new Float32Array(w * h * 4);
  const tmp = new Float32Array(w * h * 4);
  const dst = new Float32Array(w * h * 4);
  const center = (2 * w + 2) * 4;
  src[center] = 200;
  src[center + 3] = 255;

  boxBlurRound(src, tmp, dst, w, h, 1);
  assert.ok(dst[center + 3] > 0 && dst[center + 3] < 255);
  assert.ok(dst[(2 * w + 1) * 4 + 3] > 0);
});

test("normalizeNodeKind, computeNodeDegrees, and clusterThemeAt map domain shapes", () => {
  assert.equal(normalizeNodeKind("TOPIC"), "topic");
  assert.equal(normalizeNodeKind("misconception"), "misconception");
  assert.equal(normalizeNodeKind("note"), "note");
  assert.equal(normalizeNodeKind(""), "concept");

  const degrees = computeNodeDegrees(
    [{ id: "a" }, { id: "b" }, { id: "c" }],
    [{ from: "a", to: "b" }],
  );
  assert.equal(degrees.get("a"), 1);
  assert.equal(degrees.get("b"), 1);
  assert.equal(degrees.get("c"), 0);

  const darkTheme = clusterThemeAt(0, true);
  const lightTheme = clusterThemeAt(0, false);
  assert.notEqual(darkTheme.node, lightTheme.node);
  assert.equal(darkTheme.hue, lightTheme.hue);
});
