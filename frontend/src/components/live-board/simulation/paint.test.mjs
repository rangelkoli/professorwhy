import assert from "node:assert/strict";
import { test } from "node:test";

import { hit, night, paint } from "./paint.ts";

test("night flips lightness and keeps alpha", () => {
  assert.equal(night("#000"), "#ffffff");
  assert.equal(night("#ffffff"), "#000000");
  assert.equal(night("#1e1e1e80"), "#e1e1e180");
  const [r, b] = [1, 5].map((i) => parseInt(night("#1971c2").slice(i, i + 2), 16));
  assert.ok(b > r, "blue stays blue");
});

function recorder() {
  const calls = [];
  const gradient = { addColorStop() {} };
  return {
    calls,
    ctx: new Proxy({ setLineDash() {}, createRadialGradient: () => gradient }, {
      get(target, key) {
        if (key in target) return target[key];
        return (...args) => calls.push([key, ...args]);
      },
      set(target, key, value) {
        target[key] = value;
        return true;
      },
    }),
  };
}

test("path, arc and outlines draw what they are given", () => {
  const { ctx, calls } = recorder();
  paint(ctx, [
    ["path", [0, 0, 50, 20, 100, 0], "#1971c2", 3, "#a5d8ff", true, false, true],
    ["arc", 10, 10, 40, 0, 1, "#f08c00", 2, "#ffec99"],
    ["rect", 0, 0, 10, 10, null, 4, "#1e1e1e", 1],
    ["circle", 5, 5, 3, "#a5d8ff", "#1971c2"],
    ["line", 0, 0, 9, 9],
    ["text", "v", 0, 0, 20, null, "left", true],
  ]);
  const names = calls.map(([name]) => name);
  assert.equal(names.filter((n) => n === "quadraticCurveTo").length, 3, "closed smooth path curves through every point");
  assert.equal(names.filter((n) => n === "fill").length, 3, "path, wedge and circle fill; null rect fill skipped");
  assert.equal(names.filter((n) => n === "stroke").length, 5, "every outline and the default-ink line stroke");
  assert.equal(ctx.font, "700 20px system-ui, sans-serif");
});

test("bad paths are rejected", () => {
  const { ctx } = recorder();
  assert.throws(() => paint(ctx, [["path", [0, 0, 1]]]), /2–800 points/);
  assert.throws(() => paint(ctx, [["path", [0, 0, 1, "x"]]]), /coordinate/);
});

test("night keeps mid-tone marks readable on the dark board", () => {
  const lightness = (c) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16) / 255);
    return (Math.max(r, g, b) + Math.min(r, g, b)) / 2;
  };
  for (const mark of ["#7048e8", "#e03131", "#868e96", "#1971c2", "#2f9e44", "#f08c00"]) {
    assert.ok(lightness(night(mark)) >= 0.55, `${mark} is light enough on dark`);
  }
  assert.ok(lightness(night("#a5d8ff")) < 0.3, "pale tints stay dark fills");
});

test("hotspots draw nothing and come back validated", () => {
  const { ctx, calls } = recorder();
  const many = Array.from({ length: 30 }, (_, i) => ["hotspot", i, 0, 10, 10, `part ${i}`]);
  const spots = paint(ctx, [
    ["hotspot", 10, 20, 30, 40, `  ${"x".repeat(60)}  `],
    ["hotspot", 0, 0, 0, 10, "flat"],
    ["hotspot", 0, 0, 10, 10, "   "],
    ...many,
  ]);
  assert.equal(calls.length, 0);
  assert.deepEqual(spots[0], { x: 10, y: 20, w: 30, h: 40, label: "x".repeat(40) });
  assert.equal(spots.length, 24, "at most 24, extras ignored");
  assert.equal(spots[23].label, "part 22");
  assert.throws(() => paint(ctx, [["hotspot", 0, 0, Infinity, 10, "a"]]), /coordinate/);
  assert.throws(() => paint(ctx, [["hotspot", 0, 0, 10, 1e6, "a"]]), /coordinate/);
  assert.throws(() => paint(ctx, [["hotspot", 0, 0, 10, 10, 5]]), /hotspot\(x, y, w, h, label\)/);
});

test("hit picks the smallest containing hotspot", () => {
  const whole = { x: 0, y: 0, w: 900, h: 480, label: "cell" };
  const part = { x: 100, y: 100, w: 50, h: 50, label: "nucleus" };
  assert.equal(hit([whole, part], 120, 120), part);
  assert.equal(hit([part, whole], 120, 120), part);
  assert.equal(hit([whole, part], 500, 300), whole);
  assert.equal(hit([part], 10, 10), undefined);
});
