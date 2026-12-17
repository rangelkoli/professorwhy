import assert from "node:assert/strict";
import { test } from "node:test";

import {
  askLessonStream,
  draftLessonStream,
  draftSectionIndex,
  gradeTeachBack,
  loadPreparation,
  nextAskTarget,
  readDraft,
  sectionsOf,
  suggestions,
  tutorNeedsRecap,
} from "./lessons.ts";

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

const deep = {
  objective: "Trace a name end to end.",
  misconception: "That one server knows the whole answer.",
  sublessons: [
    {
      title: "The browser asks",
      objective: "Name the first hop.",
      misconception: "The browser already knows the address.",
      parts: [
        { prose: "Typing a name gives the browser nothing it can connect to." },
        { prose: "The resolver asks the root.", teachBack: "Say what the root returns." },
      ],
      check: [
        {
          question: "Who does the browser ask first?",
          options: ["Resolver", "Root", "TLD", "Site"],
          explanation: "The resolver.",
          answer: 0,
        },
      ],
    },
    {
      title: "Caching the answer",
      objective: "Explain a TTL.",
      misconception: "That the answer stays forever.",
      parts: [{ prose: "The answer comes back with a time to live." }],
      check: [],
    },
  ],
};
const deepText = JSON.stringify(deep);

test("a deep lesson reads its sublessons", () => {
  const draft = readDraft(deepText);
  assert.equal(draft.objective, deep.objective);
  assert.equal(draft.misconception, deep.misconception);
  assert.deepEqual(draft.sublessons, deep.sublessons);
});

test("an unfinished sublesson streams its finished fields and parts", () => {
  const firstPartEnd = deepText.indexOf('connect to."') + 'connect to."'.length;
  const cut = deepText.indexOf("}", firstPartEnd) + 1;
  const draft = readDraft(deepText.slice(0, cut));

  assert.equal(draft.sublessons.length, 1);
  assert.equal(draft.sublessons[0].title, deep.sublessons[0].title);
  assert.equal(draft.sublessons[0].objective, deep.sublessons[0].objective);
  assert.equal(draft.sublessons[0].parts.length, 1);
  assert.equal(draft.sublessons[0].parts[0].prose, deep.sublessons[0].parts[0].prose);
  assert.deepEqual(draft.sublessons[0].check, []);
});

test("the next sublesson appears as soon as its object starts", () => {
  const titleEnd = deepText.indexOf('"Caching the answer"') + '"Caching the answer"'.length;
  const draft = readDraft(deepText.slice(0, titleEnd));

  assert.equal(draft.sublessons.length, 2);
  assert.deepEqual(draft.sublessons[0], deep.sublessons[0]);
  assert.equal(draft.sublessons[1].title, deep.sublessons[1].title);
  assert.deepEqual(draft.sublessons[1].parts, []);
});

test("a half-written newest sublesson keeps the previous sublesson active", () => {
  const titleEnd = deepText.indexOf('"Caching the answer"') + '"Caching the answer"'.length;
  const sections = sectionsOf(readDraft(deepText.slice(0, titleEnd)));

  assert.equal(sections.length, 2);
  assert.equal(sections[1].title, "Caching the answer");
  assert.deepEqual(sections[1].parts, []);
  assert.equal(sections[1].objective, "");
  assert.equal(sections[1].misconception, "");
  assert.equal(draftSectionIndex(sections), 0);
});

test("an empty sublessons array yields no sections instead of a standard lesson", () => {
  const draft = readDraft('{"objective":"Top","parts":[{"prose":"x"}],"sublessons":[');

  assert.deepEqual(draft.sublessons, []);
  assert.deepEqual(sectionsOf(draft), []);
});

test("any split point of a deep lesson never loses sublessons or parts", () => {
  let seenSublessons = 0;
  let seenParts = 0;
  for (let cut = 0; cut <= deepText.length; cut++) {
    const draft = readDraft(deepText.slice(0, cut));
    const sublessons = draft.sublessons ?? [];
    assert.ok(sublessons.length >= seenSublessons, `sublessons went backwards at ${cut}`);
    seenSublessons = sublessons.length;
    const parts = (sublessons[0]?.parts ?? []).length;
    assert.ok(parts >= seenParts, `parts went backwards at ${cut}`);
    seenParts = parts;
    for (const sub of sublessons) {
      for (const part of sub.parts ?? []) assert.equal(typeof part.prose, "string");
      for (const check of sub.check ?? []) assert.equal(typeof check.question, "string");
    }
  }
  assert.deepEqual(readDraft(deepText).sublessons, deep.sublessons);
});

test("a finished part keeps its identity as the text grows, until the map is dropped", () => {
  const finished = new Map();
  const first = readDraft(text.slice(0, text.indexOf("stay prose.")), finished);
  const later = readDraft(text.slice(0, text.indexOf("When the answer")), finished);

  assert.equal(later.parts[0], first.parts[0]);
  assert.equal(later.parts.length, 2);
  assert.notEqual(readDraft(text, new Map()).parts[0], first.parts[0]);
});

const delta = (written) => `event: delta\ndata: ${JSON.stringify({ text: written })}\n\n`;
const done = (value) => `event: done\ndata: ${JSON.stringify(value)}\n\n`;
const speed = (value) => `event: speed\ndata: ${JSON.stringify(value)}\n\n`;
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

test("deltas within one frame hand over one draft, flushed before done", async (t) => {
  const frames = [];
  globalThis.requestAnimationFrame = (run) => frames.push(run);
  globalThis.cancelAnimationFrame = (id) => (frames[id - 1] = () => {});
  t.after(() => {
    delete globalThis.requestAnimationFrame;
    delete globalThis.cancelAnimationFrame;
  });
  serve(t, [delta(text.slice(0, 120)), delta(text.slice(120, 300)), delta(text.slice(300)), done(lesson)]);

  const seen = [];
  await draft({
    onLesson: (part) => seen.push(part.parts.length),
    onReset: () => {},
    onDone: () => seen.push("done"),
    onError: (message) => assert.fail(message),
  });

  assert.equal(frames.length, 1);
  assert.deepEqual(seen, [lesson.parts.length, "done"]);
  for (const run of frames) run();
  assert.deepEqual(seen, [lesson.parts.length, "done"], "no draft after done");
});

test("a frame that fires mid-stream hands over the draft written so far", async (t) => {
  let pending = 0;
  globalThis.requestAnimationFrame = (run) => (queueMicrotask(run), ++pending);
  globalThis.cancelAnimationFrame = () => {};
  t.after(() => {
    delete globalThis.requestAnimationFrame;
    delete globalThis.cancelAnimationFrame;
  });
  serve(t, [delta(text.slice(0, 300)), delta(text.slice(300)), done(lesson)]);

  const seen = [];
  await draft({
    onLesson: (part) => seen.push(part.parts.length),
    onReset: () => {},
    onDone: () => seen.push("done"),
    onError: (message) => assert.fail(message),
  });

  assert.equal(pending, 2);
  assert.deepEqual(seen, [1, lesson.parts.length, "done"]);
});

test("speed events arrive with camelCase fields and optional tokPerSec", async (t) => {
  serve(t, [
    speed({ ttft_ms: 180, tokens: 12 }),
    speed({ ttft_ms: 180, tokens: 42, tok_per_sec: 312.4 }),
    done(lesson),
  ]);

  const seen = [];
  await draft({
    onLesson: () => {},
    onReset: () => {},
    onSpeed: (value) => seen.push(value),
    onDone: () => {},
    onError: (message) => assert.fail(message),
  });

  assert.deepEqual(seen, [
    { ttftMs: 180, tokens: 12 },
    { ttftMs: 180, tokens: 42, tokPerSec: 312.4 },
  ]);
});

test("a reset clears the last speed reading", async (t) => {
  serve(t, [
    speed({ ttft_ms: 180, tokens: 12, tok_per_sec: 100 }),
    "event: reset\ndata: {}\n\n",
    speed({ ttft_ms: 210, tokens: 20, tok_per_sec: 250 }),
    done(lesson),
  ]);

  const seen = [];
  await draft({
    onLesson: () => {},
    onReset: () => {},
    onSpeed: (value) => seen.push(value),
    onDone: () => {},
    onError: (message) => assert.fail(message),
  });

  assert.deepEqual(seen, [
    { ttftMs: 180, tokens: 12, tokPerSec: 100 },
    null,
    { ttftMs: 210, tokens: 20, tokPerSec: 250 },
  ]);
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

test("suggestions come from the lesson, or from its title when it has none", () => {
  assert.deepEqual(suggestions({ next: ["Why?", "How?"] }, "Vectors"), ["Why?", "How?"]);

  const fallback = suggestions({}, "Vectors");
  assert.equal(fallback.length, 3);
  for (const suggestion of fallback) assert.match(suggestion, /Vectors/);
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
