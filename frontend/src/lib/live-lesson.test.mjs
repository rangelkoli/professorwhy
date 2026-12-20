import assert from "node:assert/strict";
import { mock, test } from "node:test";

import { LiveConflict, liveTurnUrl, loadLiveLesson, noteText, saveLiveBoard, tutorNotes } from "./live-lesson.ts";

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

test("loadLiveLesson maps the server state and sends the token", async () => {
  const fetch = mock.method(globalThis, "fetch", async () =>
    json({ lesson_rev: "rev1", messages: [{ role: "assistant", content: "hi" }], board: { store: {} }, version: 3 }),
  );
  try {
    const state = await loadLiveLesson("tok", "7", "topic 1");
    assert.deepEqual(state, { lessonRev: "rev1", messages: [{ role: "assistant", content: "hi" }], board: { store: {} }, version: 3 });
    const [url, init] = fetch.mock.calls[0].arguments;
    assert.equal(url, "http://localhost:8000/api/projects/7/lessons/topic%201/live");
    assert.equal(init.headers.Authorization, "Bearer tok");
  } finally {
    fetch.mock.restore();
  }
});

test("loadLiveLesson defaults missing fields", async () => {
  const fetch = mock.method(globalThis, "fetch", async () => json({}));
  try {
    assert.deepEqual(await loadLiveLesson("tok", "7", "t"), { lessonRev: "", messages: [], board: null, version: 0 });
  } finally {
    fetch.mock.restore();
  }
});

test("saveLiveBoard PUTs the snake_case body and returns the new version", async () => {
  const fetch = mock.method(globalThis, "fetch", async () => json({ version: 4 }));
  try {
    const version = await saveLiveBoard("tok", "7", "t", { lessonRev: "rev1", version: 3, board: { a: 1 }, summary: "box" });
    assert.equal(version, 4);
    const [url, init] = fetch.mock.calls[0].arguments;
    assert.equal(url, "http://localhost:8000/api/projects/7/lessons/t/live/board");
    assert.equal(init.method, "PUT");
    assert.deepEqual(JSON.parse(init.body), { lesson_rev: "rev1", version: 3, board: { a: 1 }, summary: "box" });
  } finally {
    fetch.mock.restore();
  }
});

test("saveLiveBoard throws LiveConflict on 409", async () => {
  const fetch = mock.method(globalThis, "fetch", async () => json({ detail: "stale" }, 409));
  try {
    await assert.rejects(
      saveLiveBoard("tok", "7", "t", { lessonRev: "rev1", version: 3, board: {}, summary: "" }),
      LiveConflict,
    );
  } finally {
    fetch.mock.restore();
  }
});

test("liveTurnUrl points at the lesson turn endpoint", () => {
  assert.equal(liveTurnUrl("7", "t"), "http://localhost:8000/api/projects/7/lessons/t/live/turn");
});

test("tutorNotes rebuilds add_note lines from stored assistant tool calls", () => {
  const messages = [
    { role: "user", content: "explain entropy" },
    {
      role: "assistant",
      content: "Entropy counts arrangements.",
      tool_calls: [
        { id: "c1", type: "function", function: { name: "draw_shape", arguments: '{"id":"box"}' } },
        { id: "c2", type: "function", function: { name: "add_note", arguments: '{"text":"  Entropy = number of microstates  "}' } },
      ],
    },
    { role: "tool", tool_call_id: "c2", content: "ok" },
    { role: "assistant", content: "Second law.", tool_calls: [{ id: "c3", type: "function", function: { name: "add_note", arguments: '{"text":"ΔS ≥ 0"}' } }] },
    { role: "assistant", content: "no tools" },
  ];
  assert.deepEqual(tutorNotes(messages), ["Entropy = number of microstates", "ΔS ≥ 0"]);
  assert.deepEqual(tutorNotes([]), []);
  assert.equal(noteText({ text: "live" }), "live");
  assert.equal(noteText('{"text":""}'), null);
  assert.equal(noteText("{bad json"), null);
});
