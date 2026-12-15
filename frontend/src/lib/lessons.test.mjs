import assert from "node:assert/strict";
import { test } from "node:test";

import { askLessonStream, draftLessonStream, readDraft, suggestions } from "./lessons.ts";

const lesson = {
  objective: "You will be able to trace a name.",
  misconception: 'A resolver "knows" the whole answer {it does not}.',
  parts: [
    { prose: "Typing a name gives the browser nothing it can connect to." },
    {
      prose: 'The resolver asks the root, which points at the .com servers. Braces {like this} and a quote "here" stay prose.',
      scene: {
        root: { t: "row", kids: [{ t: "node", id: "a", label: "Browser [1]" }] },
      },
    },
    { prose: "When the answer expires it is dropped.", teachBack: "Explain a TTL." },
  ],
  check: [
    {
      question: "What expires?",
      options: ["A TTL", "A name", "A port", "A file"],
      explanation: "The TTL.",
      answer: 0,
    },
  ],
};

const text = JSON.stringify(lesson);
const empty = { parts: [], check: [] };

test("nothing written yet reads as no lesson", () => {
  assert.deepEqual(readDraft(""), empty);
  assert.deepEqual(readDraft('{"objec'), empty);
});

test("the whole text reads as the whole lesson", () => {
  assert.deepEqual(readDraft(text), lesson);
});

test("a part counts only once its closing brace arrives", () => {
  const proseEnd = text.indexOf("connect to.") + "connect to.".length;
  const close = text.indexOf("}", proseEnd);

  assert.equal(readDraft(text.slice(0, close)).parts.length, 0);
  assert.equal(readDraft(text.slice(0, close + 1)).parts.length, 1);
});

test("braces and quotes inside prose do not close a part early", () => {
  const inside = text.indexOf("stay prose.") + "stay prose.".length;
  const draft = readDraft(text.slice(0, inside));

  assert.equal(draft.parts.length, 1);
  assert.equal(draft.parts[0].prose, lesson.parts[0].prose);
});

test("the objective counts only once its string closes", () => {
  const end = text.indexOf('trace a name."') + 'trace a name."'.length;

  assert.equal(readDraft(text.slice(0, end - 1)).objective, undefined);
  assert.equal(readDraft(text.slice(0, end)).objective, lesson.objective);
});

test("an objective written after the parts is still read", () => {
  const reordered = `{"parts":${JSON.stringify(lesson.parts)},"objective":${JSON.stringify(
    lesson.objective,
  )},"misconception":${JSON.stringify(lesson.misconception)},"check":${JSON.stringify(lesson.check)}}`;

  assert.deepEqual(readDraft(reordered), lesson);
});

test("any split point reads the same values the whole text does", () => {
  let seen = 0;
  for (let cut = 0; cut <= text.length; cut++) {
    const draft = readDraft(text.slice(0, cut));
    assert.ok(draft.parts.length >= seen, `parts went backwards at ${cut}`);
    seen = draft.parts.length;
    for (const part of draft.parts) assert.equal(typeof part.prose, "string");
    for (const check of draft.check) assert.equal(typeof check.question, "string");
  }
  assert.deepEqual(readDraft(text), lesson);
});

const delta = (written) => `event: delta\ndata: ${JSON.stringify({ text: written })}\n\n`;
const done = (value) => `event: done\ndata: ${JSON.stringify(value)}\n\n`;
const topic = { title: "Caching", objective: "Explain a TTL.", known: false };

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

function draft(handlers) {
  return draftLessonStream("token", "1", "step-1", "goal", topic, handlers, new AbortController().signal);
}

test("the stream hands over the cards as they close, then the done lesson", async (t) => {
  serve(t, [delta(text.slice(0, 120)), ": keepalive\n\n", delta(text.slice(120)), done(lesson)]);

  const seen = [];
  let finished;
  await draft({
    onLesson: (part) => seen.push(part.parts.length),
    onReset: () => seen.push("reset"),
    onDone: (value) => (finished = value),
    onError: (message) => assert.fail(message),
  });

  assert.equal(seen[0], 0);
  assert.equal(seen.at(-1), lesson.parts.length);
  assert.deepEqual(finished, lesson);
});

test("a reset drops what was drawn before the retry", async (t) => {
  serve(t, [
    delta(JSON.stringify({ ...lesson, parts: lesson.parts.slice(0, 2) })),
    "event: reset\ndata: {}\n\n",
    delta(text),
    done(lesson),
  ]);

  const seen = [];
  await draft({
    onLesson: (part) => seen.push(part.parts.length),
    onReset: () => seen.push("reset"),
    onDone: () => {},
    onError: (message) => assert.fail(message),
  });

  assert.deepEqual(seen, [2, "reset", 3]);
});

test("an error event reaches the view instead of a lesson", async (t) => {
  serve(t, ['event: error\ndata: {"message":"Could not draft this lesson"}\n\n']);

  let finished = false;
  let message;
  await draft({
    onLesson: () => {},
    onReset: () => {},
    onDone: () => (finished = true),
    onError: (error) => (message = error),
  });

  assert.equal(finished, false);
  assert.equal(message, "Could not draft this lesson");
});

test("an ask streams its answer and ends on done", async (t) => {
  const requests = serve(t, [delta("An answer "), delta("is dropped."), "event: done\ndata: {}\n\n"]);

  const seen = [];
  let finished = false;
  await askLessonStream(
    "token",
    { project_id: "1", topic_id: "step-1", question: "Why?", part: "A TTL." },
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
    part: "A TTL.",
  });
  assert.deepEqual(seen, ["An answer ", "is dropped."]);
  assert.equal(finished, true);
});

test("suggestions come from the lesson, or from its title when it has none", () => {
  assert.deepEqual(suggestions({ next: ["Why?", "How?"] }, "Vectors"), ["Why?", "How?"]);

  const fallback = suggestions({}, "Vectors");
  assert.equal(fallback.length, 3);
  for (const suggestion of fallback) assert.match(suggestion, /Vectors/);
});
