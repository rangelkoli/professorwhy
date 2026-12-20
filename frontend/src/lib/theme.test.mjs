import assert from "node:assert/strict";
import { test } from "node:test";

import { nextTheme, parseTheme, resolveTheme } from "./theme.ts";

test("parseTheme keeps known values and defaults anything else to system", () => {
  assert.equal(parseTheme("light"), "light");
  assert.equal(parseTheme("dark"), "dark");
  assert.equal(parseTheme("system"), "system");
  assert.equal(parseTheme(null), "system");
  assert.equal(parseTheme(undefined), "system");
  assert.equal(parseTheme("sepia"), "system");
});

test("resolveTheme follows the system only when set to system", () => {
  assert.equal(resolveTheme("system", true), "dark");
  assert.equal(resolveTheme("system", false), "light");
  assert.equal(resolveTheme("light", true), "light");
  assert.equal(resolveTheme("dark", false), "dark");
});

test("nextTheme cycles system -> light -> dark -> system", () => {
  assert.equal(nextTheme("system"), "light");
  assert.equal(nextTheme("light"), "dark");
  assert.equal(nextTheme("dark"), "system");
});
