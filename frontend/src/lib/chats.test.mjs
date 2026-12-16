import assert from "node:assert/strict";
import { test } from "node:test";

import { fallbackChatTitle } from "./chats.ts";

test("fallbackChatTitle collapses whitespace and trims", () => {
  assert.equal(fallbackChatTitle("  Why   is\n the sky blue?  "), "Why is the sky blue?");
});

test("fallbackChatTitle caps at 60 characters", () => {
  assert.equal(fallbackChatTitle("a".repeat(100)), "a".repeat(60));
});

test("fallbackChatTitle falls back when empty", () => {
  assert.equal(fallbackChatTitle(""), "New chat");
  assert.equal(fallbackChatTitle("   \n\t "), "New chat");
});
