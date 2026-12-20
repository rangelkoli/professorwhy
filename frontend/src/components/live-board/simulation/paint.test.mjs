import assert from "node:assert/strict";
import { test } from "node:test";

import { night } from "./paint.ts";

test("night flips lightness and keeps alpha", () => {
  assert.equal(night("#000"), "#ffffff");
  assert.equal(night("#ffffff"), "#000000");
  assert.equal(night("#1e1e1e80"), "#e1e1e180");
  const [r, b] = [1, 5].map((i) => parseInt(night("#1971c2").slice(i, i + 2), 16));
  assert.ok(b > r, "blue stays blue");
});
