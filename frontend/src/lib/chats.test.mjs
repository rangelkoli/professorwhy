import assert from "node:assert/strict";
import { test } from "node:test";

import { fallbackChatTitle, listChats } from "./chats.ts";

test("listChats uses the configured API URL or the IPv4 loopback default", async (t) => {
  const fetchMock = t.mock.method(globalThis, "fetch", async () => Response.json({ chats: [] }));
  const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? "http://127.0.0.1:8000";

  await listChats("test-token");

  assert.equal(fetchMock.mock.calls[0].arguments[0], `${apiUrl}/api/chats`);
});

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
