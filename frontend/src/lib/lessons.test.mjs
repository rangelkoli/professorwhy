import assert from "node:assert/strict";
import { test } from "node:test";

import {
  askLessonStream,
  gradeTeachBack,
  loadPreparation,
  nextAskTarget,
  tutorNeedsRecap,
} from "./lessons.ts";

const delta = (written) => `event: delta\ndata: ${JSON.stringify({ text: written })}\n\n`;
/** Answer the next fetch with these chunks, as the server would send them. */
function serve(t, chunks) {
  const encoder = new TextEncoder();
  const fetch = globalThis.fetch;
  const requests = [];
  globalThis.fetch = async (url, init) => {
    requests.push({ url, body: init?.body ? JSON.parse(init.body) : undefined });
    return new Response(
      new ReadableStream({
        start(controller) {
          for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
          controller.close();
        },
      }),
      { status: 200 },
    );
  };
  t.after(() => {
    globalThis.fetch = fetch;
  });
  return requests;
}

test("an ask streams its answer and ends on done", async (t) => {
  const requests = serve(t, [delta("An answer "), delta("is dropped."), "event: done\ndata: {}\n\n"]);

  const seen = [];
  let finished = false;
  await askLessonStream(
    "token",
    { project_id: "1", topic_id: "step-1", question: "Why?", card: "check", section: 0, prose: "A TTL." },
    {
      onDelta: (text) => seen.push(text),
      onDone: () => (finished = true),
      onError: (message) => assert.fail(message),
    },
    new AbortController().signal,
  );

  assert.match(requests[0].url, /\/api\/lessons\/ask$/);
  assert.deepEqual(requests[0].body, {
    project_id: "1",
    topic_id: "step-1",
    question: "Why?",
    card: "check",
    section: 0,
    prose: "A TTL.",
  });
  assert.deepEqual(seen, ["An answer ", "is dropped."]);
  assert.equal(finished, true);
});

test("gradeTeachBack posts the attempt and maps the follow-up", async (t) => {
  const fetch = globalThis.fetch;
  const requests = [];
  const replies = [
    {
      score: 67,
      ideas: [
        { idea: "A TTL is a lifetime.", status: "present" },
        { idea: "Expired answers are dropped.", status: "missing" },
        { idea: "A resolver caches for the TTL.", status: "present" },
      ],
      follow_up: "Why are expired answers dropped?",
    },
    {
      score: 100,
      ideas: [{ idea: "A TTL is a lifetime.", status: "present" }],
    },
  ];
  globalThis.fetch = async (url, init) => {
    requests.push({ url, body: JSON.parse(init.body) });
    return new Response(JSON.stringify(replies[requests.length - 1]), { status: 200 });
  };
  t.after(() => {
    globalThis.fetch = fetch;
  });

  const body = {
    project_id: "1",
    topic_id: "step-1",
    section: 1,
    text: "An answer lives for its TTL.",
    peeked: true,
  };
  const first = await gradeTeachBack("token", body);
  assert.match(requests[0].url, /\/api\/lessons\/teachback$/);
  assert.deepEqual(requests[0].body, body);
  assert.deepEqual(first, {
    score: 67,
    ideas: replies[0].ideas,
    followUp: "Why are expired answers dropped?",
  });

  const second = await gradeTeachBack("token", body);
  assert.equal(second.followUp, null);
});

test("a picked part starts a new thread, otherwise the section's latest doubt takes the turn", () => {
  const asks = [
    { id: 1, section: 0, turns: [{}, {}] },
    { id: 2, section: 1, turns: [{}] },
  ];
  assert.equal(nextAskTarget(asks, 0, true), null);
  assert.deepEqual(nextAskTarget(asks, 0, false), { threadId: 1, index: 2 });
  assert.deepEqual(nextAskTarget(asks, 1, false), { threadId: 2, index: 1 });
  assert.equal(nextAskTarget(asks, 2, false), null);
});

test("an unfinished legacy tutor session asks for one catch-up before showing the new workflow", () => {
  const doc = { version: 1, elements: [], phase: "teach", objectives: [] };
  const history = [{ role: "assistant", content: "What is a TTL?" }];
  assert.equal(tutorNeedsRecap(doc, history, false), true);
  assert.equal(tutorNeedsRecap({ ...doc, teaching_version: 1 }, history, false), false);
  assert.equal(tutorNeedsRecap({ ...doc, phase: "done" }, history, false), false);
  assert.equal(tutorNeedsRecap(doc, history, true), false);
  assert.equal(tutorNeedsRecap(doc, [], false), false);
});

test("a legacy saved section loads a worked example from the server", async (t) => {
  const fetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = fetch; });
  let request;
  globalThis.fetch = async (url, init) => {
    request = { url, init };
    return Response.json({ explanation: "A TTL limits reuse.", example: "A five-second copy expires after five seconds." });
  };
  const signal = new AbortController().signal;
  const prepared = await loadPreparation("token", "7", "step-2", 1, signal);
  assert.equal(prepared.example, "A five-second copy expires after five seconds.");
  assert.equal(request.url.endsWith("/api/projects/7/lessons/step-2/prepare/1"), true);
  assert.equal(request.init.method, "POST");
  assert.equal(request.init.headers.Authorization, "Bearer token");
  assert.equal(request.init.signal, signal);
});
