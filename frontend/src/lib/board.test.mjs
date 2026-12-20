import assert from "node:assert/strict";
import { test } from "node:test";

import {
  actionCost,
  actionProgress,
  actionSpans,
  audioAdvanceMs,
  beatDurationMs,
  beatHoldMs,
  beatWriteMs,
  BOARD_H,
  BOARD_W,
  complexityMs,
  easeInOutCubic,
  easeOutCubic,
  MAX_BEAT_MS,
  MIN_BEAT_MS,
  pathPointAt,
  speechMs,
  SPEAKING_RATE_WPS,
  visibleFocusFrame,
  visibleMarks,
  visibleMoves,
  wordCount,
} from "./board.ts";
import {
  cancelSpeech,
  speak,
  speakable,
  speechAvailable,
  takeParagraphs,
  takeSentences,
} from "./speech.ts";

const beat = (say, write) => ({ say, write });

test("takeSentences waits for a whole sentence before speaking it", () => {
  assert.deepEqual(takeSentences("The value is 3."), { sentences: [], rest: "The value is 3." });
  assert.deepEqual(takeSentences("The value is 3.14 today. Next", false), {
    sentences: ["The value is 3.14 today."],
    rest: "Next",
  });
  assert.deepEqual(takeSentences("Line one.\nLine two?", false), {
    sentences: ["Line one."],
    rest: "Line two?",
  });
  assert.deepEqual(takeSentences("unfinished tail", true), {
    sentences: ["unfinished tail"],
    rest: "",
  });
});

test("takeParagraphs splits streamed prose on blank lines", () => {
  assert.deepEqual(takeParagraphs("Only one paragraph."), {
    paragraphs: [],
    rest: "Only one paragraph.",
  });
  assert.deepEqual(takeParagraphs("One.\n\nTwo"), { paragraphs: ["One."], rest: "Two" });
  assert.deepEqual(takeParagraphs("One.\n\nTwo.\n\n"), { paragraphs: ["One.", "Two."], rest: "" });
  assert.deepEqual(takeParagraphs("tail", true), { paragraphs: ["tail"], rest: "" });
});

test("speakable strips math and markdown markup", () => {
  assert.equal(speakable("Let $x = \\frac{1}{2}$ be **bold**.\n\n# Head"), "Let x = 1 2 be bold . Head");
});

test("board bounds match the backend coordinate space", () => {
  assert.equal(BOARD_W, 520);
  assert.equal(BOARD_H, 360);
});

test("beat hold extends total duration without stretching the writing window", () => {
  const b = beat("One two three.", [{ op: "clear" }]);
  assert.equal(beatWriteMs(b), speechMs(b.say));
  assert.equal(beatHoldMs(b), 0);
  const held = { ...b, hold: 0.8 };
  assert.equal(beatHoldMs(held), 800);
  assert.equal(beatDurationMs(held), beatWriteMs(held) + 800);
  assert.equal(beatHoldMs({ ...b, hold: 99 }), 5000);
});

test("new action kinds have drawing costs", () => {
  assert.ok(actionCost({ op: "icon", name: "cache", at: [0, 0] }) > 0);
  assert.ok(actionCost({ op: "move", target: "a", to: [0, 0] }) > 0);
});

test("easing curves stay monotonic and hit their endpoints", () => {
  assert.equal(easeOutCubic(0), 0);
  assert.equal(easeOutCubic(1), 1);
  assert.equal(easeInOutCubic(0), 0);
  assert.equal(easeInOutCubic(1), 1);
  assert.ok(easeOutCubic(0.5) > 0.5);
  assert.ok(easeInOutCubic(0.25) < 0.25);
});

test("word count ignores extra whitespace", () => {
  assert.equal(wordCount("  one   two\nthree "), 3);
  assert.equal(wordCount(""), 0);
});

test("speech length follows the speaking rate and clamps short and long lines", () => {
  const ten = "one two three four five six seven eight nine ten";
  assert.equal(speechMs(ten), Math.round((10 / SPEAKING_RATE_WPS) * 1000));
  assert.equal(speechMs("hi"), MIN_BEAT_MS);
  assert.equal(speechMs("word ".repeat(200)), MAX_BEAT_MS);
});

test("drawing cost grows with text length and stroke points", () => {
  assert.ok(actionCost({ op: "text", text: "longer text", at: [0, 0] }) > actionCost({ op: "text", text: "x", at: [0, 0] }));
  assert.ok(
    actionCost({ op: "stroke", points: [[0, 0], [1, 1], [2, 2]] }) >
      actionCost({ op: "stroke", points: [[0, 0], [1, 1]] }),
  );
  assert.equal(actionCost({ op: "clear" }), 250);
});

test("beat duration takes the longer of speech and drawing, clamped", () => {
  const short = beat("One two three.", [{ op: "clear" }]);
  assert.equal(beatDurationMs(short), speechMs(short.say));

  const busy = beat("Draw.", [
    { op: "stroke", points: Array.from({ length: 10 }, (_, i) => [i * 10, i * 10]) },
    { op: "box", at: [0, 0], w: 80, h: 40 },
    { op: "circle", at: [100, 100], r: 30 },
  ]);
  assert.ok(complexityMs(busy) > speechMs(busy.say));
  assert.equal(beatDurationMs(busy), complexityMs(busy));
  assert.ok(beatDurationMs(busy) <= MAX_BEAT_MS);
});

test("action spans cover the beat window in order without gaps", () => {
  const b = beat("Write two things.", [
    { op: "text", text: "A", at: [0, 0] },
    { op: "arrow", from: [0, 0], to: [100, 100] },
  ]);
  const duration = beatDurationMs(b);
  const spans = actionSpans(b, duration);
  assert.equal(spans.length, 2);
  assert.equal(spans[0].start, 0);
  assert.equal(spans[1].start, spans[0].end);
  assert.equal(spans[1].end, 1);
  assert.ok(spans[0].end > 0 && spans[0].end < 1);
});

test("action spans follow spoken cues in order", () => {
  const say = "alpha beta gamma delta";
  const b = beat(say, [
    { op: "box", at: [0, 0], w: 10, h: 10, cue: "alpha" },
    { op: "box", at: [0, 0], w: 10, h: 10, cue: "gamma" },
    { op: "box", at: [0, 0], w: 10, h: 10, cue: "delta" },
  ]);
  const spans = actionSpans(b, beatDurationMs(b));
  assert.equal(spans.length, 3);
  assert.equal(spans[0].start, 0);
  assert.ok(Math.abs(spans[1].start - say.indexOf("gamma") / say.length) < 1e-9);
  assert.ok(Math.abs(spans[2].start - say.indexOf("delta") / say.length) < 1e-9);
  assert.ok(spans[0].end < spans[1].end && spans[1].end < spans[2].end);
  assert.equal(spans[2].end, 1);
});

test("uncued actions interpolate by cost between neighboring cue anchors", () => {
  const say = "one two three four five six";
  const first = { op: "text", text: "A", at: [0, 0], cue: "one" };
  const middle = { op: "arrow", from: [0, 0], to: [1, 1] };
  const last = { op: "text", text: "B", at: [0, 0], cue: "six" };
  const b = beat(say, [first, middle, last]);
  const spans = actionSpans(b, beatDurationMs(b));
  const anchor = say.indexOf("six") / say.length;
  const share = actionCost(first) / (actionCost(first) + actionCost(middle));
  assert.ok(Math.abs(spans[1].start - anchor * share) < 1e-9);
  assert.equal(spans[0].start, 0);
  assert.equal(spans[1].start, spans[0].end);
  assert.equal(spans[2].start, spans[1].end);
  assert.equal(spans[2].end, 1);
});

test("action spans stay contiguous, monotonic, and sum to one", () => {
  const say = "first phrase then second phrase finally third phrase";
  const b = beat(say, [
    { op: "box", at: [0, 0], w: 10, h: 10, cue: "first phrase" },
    { op: "circle", at: [0, 0], r: 5 },
    { op: "text", text: "x", at: [0, 0], cue: "second phrase" },
    { op: "arrow", from: [0, 0], to: [1, 1], cue: "finally" },
  ]);
  const spans = actionSpans(b, beatDurationMs(b));
  let sum = 0;
  spans.forEach((span, i) => {
    assert.ok(span.end > span.start, `span ${i} has nonzero width`);
    assert.equal(span.start, i === 0 ? 0 : spans[i - 1].end);
    sum += span.end - span.start;
  });
  assert.equal(spans.at(-1).end, 1);
  assert.ok(Math.abs(sum - 1) < 1e-9);
});

test("out-of-order cues are clamped monotonic", () => {
  const say = "alpha beta gamma delta";
  const b = beat(say, [
    { op: "box", at: [0, 0], w: 10, h: 10, cue: "delta" },
    { op: "box", at: [0, 0], w: 10, h: 10, cue: "alpha" },
  ]);
  const spans = actionSpans(b, beatDurationMs(b));
  assert.ok(spans[1].start >= spans[0].end);
  assert.ok(spans[1].end > spans[1].start);
  assert.equal(spans[1].end, 1);
});

test("action spans fall back to cost proportions when cues are missing or unmatched", () => {
  const write = [
    { op: "text", text: "A", at: [0, 0] },
    { op: "arrow", from: [0, 0], to: [100, 100] },
  ];
  const plain = beat("Write two things.", write);
  const unmatched = beat("Write two things.", [
    { op: "text", text: "A", at: [0, 0], cue: "not spoken" },
    { op: "arrow", from: [0, 0], to: [100, 100], cue: "also missing" },
  ]);
  const expected = [
    { start: 0, end: actionCost(write[0]) / (actionCost(write[0]) + actionCost(write[1])) },
    { start: actionCost(write[0]) / (actionCost(write[0]) + actionCost(write[1])), end: 1 },
  ];
  assert.deepEqual(actionSpans(plain, 2000), expected);
  assert.deepEqual(actionSpans(unmatched, 2000), expected);
});

test("a single action spans the whole beat", () => {
  const cued = beat("Only one.", [{ op: "text", text: "A", at: [0, 0], cue: "one" }]);
  const plain = beat("Only one.", [{ op: "text", text: "A", at: [0, 0] }]);
  assert.deepEqual(actionSpans(cued, 2000), [{ start: 0, end: 1 }]);
  assert.deepEqual(actionSpans(plain, 2000), [{ start: 0, end: 1 }]);
});

test("audio advance waits for the writing window to finish after a short clip", () => {
  assert.equal(audioAdvanceMs(1200, 600, 0), 600);
  assert.equal(audioAdvanceMs(1200, 1200, 0), 0);
  assert.equal(audioAdvanceMs(1200, 600, 400), 600);
  assert.equal(audioAdvanceMs(1200, 1200, 400), 400);
  assert.equal(audioAdvanceMs(1200, 1800, 0), 0);
});

test("action progress maps a beat fraction onto its span", () => {
  const span = { start: 0.25, end: 0.75 };
  assert.equal(actionProgress(span, 0.1), 0);
  assert.equal(actionProgress(span, 0.25), 0);
  assert.equal(actionProgress(span, 0.5), 0.5);
  assert.equal(actionProgress(span, 0.9), 1);
});

test("speech wrapper ignores stale callbacks and falls back on blocked speech", () => {
  const spoken = [];
  class FakeUtterance {
    constructor(text) {
      this.text = text;
    }
  }
  const synth = { cancel: () => {}, speak: (u) => spoken.push(u) };
  const prevWindow = globalThis.window;
  const prevUtter = globalThis.SpeechSynthesisUtterance;
  globalThis.window = { speechSynthesis: synth };
  globalThis.SpeechSynthesisUtterance = FakeUtterance;
  try {
    assert.equal(speechAvailable(), true);

    let firstEnded = 0;
    let secondEnded = 0;
    speak("first", () => firstEnded++, 1.5);
    speak("second", () => secondEnded++);
    const [first, second] = spoken;
    assert.equal(first.rate, 1.5);
    first.onend?.();
    assert.equal(firstEnded, 0, "replaced utterance must not end the new beat");
    const endSecond = second.onend;
    endSecond();
    endSecond();
    assert.equal(secondEnded, 1, "onEnd fires once");

    let blockedEnded = 0;
    const blocked = speak("third", () => blockedEnded++);
    spoken.at(-1).onerror?.({ error: "not-allowed" });
    assert.equal(blocked.settled(), true);
    assert.equal(blockedEnded, 0, "blocked speech leaves the timer to advance");

    let cancelledEnded = 0;
    speak("fourth", () => cancelledEnded++);
    const fourth = spoken.at(-1);
    cancelSpeech();
    fourth.onend?.();
    assert.equal(cancelledEnded, 0, "cancel detaches the active utterance");

    let stoppedEnded = 0;
    let sixthEnded = 0;
    const handle = speak("fifth", () => stoppedEnded++);
    const fifth = spoken.at(-1);
    speak("sixth", () => sixthEnded++);
    const sixth = spoken.at(-1);
    handle.stop();
    fifth.onend?.();
    assert.equal(stoppedEnded, 0);
    sixth.onend?.();
    assert.equal(sixthEnded, 1, "a stale handle must not stop the new utterance");
  } finally {
    globalThis.window = prevWindow;
    globalThis.SpeechSynthesisUtterance = prevUtter;
  }
});

test("visible marks follow beat progress directly when a beat has a hold", () => {
  const b = { say: "One two three.", write: [{ op: "box", id: "a", at: [10, 10], w: 40, h: 30 }], hold: 2 };
  const marks = visibleMarks([b], 0, 0.5, false, [1200]);
  assert.equal(marks.length, 1);
  assert.ok(Math.abs(marks[0].progress - 0.5) < 1e-9);
  const held = visibleMarks([b], 0, 1, false, [1200]);
  assert.equal(held[0].progress, 1);
});

test("path point follows each segment by distance and clamps to the path", () => {
  const path = [[0, 0], [10, 0], [10, 30]];
  assert.deepEqual(pathPointAt(path, 0), [0, 0]);
  assert.deepEqual(pathPointAt(path, 0.25), [10, 0]);
  assert.deepEqual(pathPointAt(path, 0.625), [10, 15]);
  assert.deepEqual(pathPointAt(path, 2), [10, 30]);
  assert.equal(pathPointAt([], 0.5), null);
  assert.deepEqual(pathPointAt([[4, 8], [4, 8]], 0.5), [4, 8]);
});

test("focus dims only when at least one visible mark matches", () => {
  const beat = (id, focus) => ({
    say: "x",
    write: [{ op: "box", id, at: [10, 10], w: 40, h: 30 }],
    focus,
  });
  const miss = visibleMarks([beat("a", ["ghost"])], 0, 1, false, []);
  assert.equal(miss[0].dimmed, false);
  const two = visibleMarks(
    [
      { say: "one", write: [{ op: "box", id: "a", at: [10, 10], w: 40, h: 30 }] },
      { say: "two", write: [{ op: "box", id: "b", at: [80, 10], w: 40, h: 30 }], focus: ["b"] },
    ],
    1,
    1,
    false,
    [],
  );
  assert.equal(two.find((m) => m.action.id === "a").dimmed, true);
  assert.equal(two.find((m) => m.action.id === "b").dimmed, false);
});

test("moves animate from the previous position without snapping back", () => {
  const beats = [
    { say: "one", write: [{ op: "circle", id: "p", at: [40, 40], r: 5 }] },
    { say: "two", write: [{ op: "move", target: "p", to: [100, 40] }] },
    { say: "three", write: [{ op: "move", target: "p", to: [160, 40] }] },
  ];
  const atStart = visibleMoves(beats, 2, 0, false, []);
  assert.equal(atStart[0].dx, 60, "stays at the previous move destination");
  const mid = visibleMoves(beats, 2, 0.5, false, []);
  assert.ok(mid[0].dx > 60 && mid[0].dx < 120);
  const done = visibleMoves(beats, 2, 1, false, []);
  assert.equal(done[0].dx, 120);
});

test("focus frame travels between consecutive focused marks and honors reduced motion", () => {
  const beats = [
    { say: "First item.", write: [{ op: "box", id: "first", at: [40, 100], w: 40, h: 30 }], focus: ["first"] },
    { say: "Compare it to the second.", write: [{ op: "box", id: "second", at: [200, 100], w: 40, h: 30 }], focus: ["second"] },
  ];
  assert.equal(visibleFocusFrame(beats, 1, 0, false, [null, null]).x, 32);
  assert.equal(visibleFocusFrame(beats, 1, 0.5, false, [null, null]).x, 112);
  assert.equal(visibleFocusFrame(beats, 1, 1, false, [null, null]).x, 192);
  assert.equal(visibleFocusFrame(beats, 1, 0.5, true, [null, null]), null);
  assert.equal(visibleFocusFrame(beats, 0, 0.5, false, [null]), null);
});

test("clear resets move offsets and anchors for reused ids", () => {
  const beats = [
    { say: "one", write: [{ op: "circle", id: "p", at: [40, 40], r: 5 }, { op: "move", target: "p", to: [200, 200] }] },
    { say: "two", write: [{ op: "clear" }, { op: "circle", id: "p", at: [300, 100], r: 5 }] },
  ];
  const moves = visibleMoves(beats, 1, 1, false, []);
  assert.deepEqual(moves, []);
});

test("clear fades existing marks before removing them", () => {
  const beats = [
    { say: "one", write: [{ op: "box", id: "a", at: [10, 10], w: 40, h: 30 }] },
    { say: "two", write: [{ op: "clear" }, { op: "circle", id: "b", at: [100, 100], r: 20 }] },
  ];
  const half = visibleMarks(beats, 1, 0.25, false, []);
  assert.equal(half.length, 1);
  assert.ok(half[0].fade > 0 && half[0].fade < 1);
  const done = visibleMarks(beats, 1, 1, false, []);
  assert.equal(done.length, 1);
  assert.equal(done[0].action.id, "b");
});
