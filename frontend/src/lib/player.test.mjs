import assert from "node:assert/strict";
import { test } from "node:test";

import { chaptersOf, conceptsInChapter, isEpisode, topicsOf } from "./episode.ts";
import {
  beatKey,
  canSeek,
  canSeekFrom,
  doubtResume,
  initialPlayer,
  mergeEpisode,
  modeFor,
  nextRung,
  playerReducer,
  resumeCursor,
  unheardSegments,
} from "./player.ts";

const scene = (beats) => ({
  beats: Array.from({ length: beats }, (_, i) => ({ say: `b${i}`, write: [] })),
});

const episode = {
  teaching_version: 2,
  objective: "Know TTL",
  misconception: "",
  concepts: [
    { id: "c1", name: "TTL", plain: "", analogy_seed: "", must_say: "" },
    { id: "c2", name: "Expiry", plain: "", analogy_seed: "", must_say: "" },
  ],
  prior: [],
  timeline: [
    {
      kind: "segment",
      title: "A",
      prose: "",
      teaches: ["c1"],
      uses: [],
      scene: scene(2),
    },
    {
      kind: "segment",
      title: "B",
      prose: "",
      teaches: ["c2"],
      uses: ["c1"],
      scene: scene(3),
    },
    {
      kind: "check",
      assesses: ["c1"],
      question: "?",
      options: ["a", "b", "c", "d"],
    },
    { kind: "teachback", prompt: "Explain" },
  ],
};

const session = (patch = {}) => ({
  cursor: { index: 0, beat: 0 },
  furthest: 1,
  phase: "playing",
  concepts: {},
  detour: null,
  ...patch,
});

test("canSeek stops at furthest", () => {
  assert.equal(canSeek(session(), 0), true);
  assert.equal(canSeek(session(), 1), true);
  assert.equal(canSeek(session(), 2), false);
  assert.equal(canSeek(session(), -1), false);
});

test("canSeekFrom lets a segment step into the next item", () => {
  const atEnd = { index: 0, beat: 2 };
  assert.equal(canSeekFrom(session({ furthest: 0 }), atEnd, "segment", 1), true);
  assert.equal(canSeekFrom(session({ furthest: 0 }), atEnd, "segment", 2), false);
  assert.equal(canSeekFrom(session({ furthest: 0 }), atEnd, "check", 1), false);
});

test("mergeEpisode appends chunk items and keeps an existing prefix", () => {
  const next = {
    ...episode,
    timeline: [
      ...episode.timeline,
      { kind: "segment", chunk: "k2", title: "C", prose: "", teaches: ["c2"], uses: [], scene: scene(1) },
    ],
  };
  const merged = mergeEpisode(episode, {
    episode: next,
    lesson_rev: "r2",
    session: session(),
  });
  assert.equal(merged.timeline.length, episode.timeline.length + 1);
  assert.equal(merged.timeline[0], episode.timeline[0]);
  const shorter = mergeEpisode(merged, { episode, lesson_rev: "r1", session: session() });
  assert.equal(shorter.timeline.length, merged.timeline.length);
});

test("skipping a wrong check detour lands on the next item", () => {
  let state = playerReducer(initialPlayer, {
    type: "load",
    session: session({
      cursor: { index: 2, beat: 0 },
      furthest: 2,
      phase: "check",
      detour: { concept: "c1", rung: 1, return_to: { index: 2, beat: 0 } },
    }),
    kind: "check",
    returnKind: "check",
  });
  assert.equal(state.mode, "detour");
  state = playerReducer(state, { type: "detourDone" });
  state = playerReducer(state, { type: "segmentEnded", index: 2, next: "teachback" });
  assert.deepEqual(state.cursor, { index: 3, beat: 0 });
  assert.equal(state.mode, "teachback");
  assert.equal(state.detour, null);
});

test("resumeCursor backs up one beat only early in a beat", () => {
  assert.deepEqual(resumeCursor({ index: 1, beat: 2 }, 0.1), {
    index: 1,
    beat: 1,
  });
  assert.deepEqual(resumeCursor({ index: 1, beat: 2 }, 0.5), {
    index: 1,
    beat: 2,
  });
  assert.deepEqual(resumeCursor({ index: 1, beat: 0 }, 0.1), {
    index: 1,
    beat: 0,
  });
});

test("heard set needs 80% of a beat", () => {
  let state = playerReducer(initialPlayer, {
    type: "beatHeard",
    index: 0,
    beat: 0,
    progress: 0.5,
  });
  assert.equal(state.heard.has(beatKey(0, 0)), false);
  state = playerReducer(state, {
    type: "beatHeard",
    index: 0,
    beat: 0,
    progress: 0.8,
  });
  assert.equal(state.heard.has("0.0"), true);
  state = playerReducer(state, {
    type: "beatHeard",
    index: 0,
    beat: 1,
    progress: 1,
  });
  const [chapter] = chaptersOf(episode);
  assert.deepEqual(unheardSegments(state, chapter, episode), [1]);
  for (const beat of [0, 1, 2])
    state = playerReducer(state, {
      type: "beatHeard",
      index: 1,
      beat,
      progress: 1,
    });
  assert.deepEqual(unheardSegments(state, chapter, episode), []);
});

test("segment end advances into the check", () => {
  let state = playerReducer(initialPlayer, {
    type: "load",
    session: session(),
    kind: "segment",
  });
  assert.equal(state.mode, "playing");
  state = playerReducer(state, {
    type: "segmentEnded",
    index: 0,
    next: "segment",
  });
  assert.deepEqual(state.cursor, { index: 1, beat: 0 });
  state = playerReducer(state, {
    type: "segmentEnded",
    index: 1,
    next: "check",
  });
  assert.equal(state.mode, "check");
  assert.equal(playerReducer(state, { type: "segmentEnded", index: 0, next: "check" }), state, "stale end ignored");
});

test("wrong check detours, escalates, and returns to the check slot", () => {
  let state = playerReducer(initialPlayer, {
    type: "load",
    session: session({
      cursor: { index: 2, beat: 0 },
      furthest: 2,
      phase: "check",
    }),
  });
  state = playerReducer(state, {
    type: "answer",
    feedback: { correct: false, explanation: "x", choice: 1 },
  });
  assert.equal(state.mode, "feedback");
  state = playerReducer(state, {
    type: "confused",
    concept: "c1",
    reason: "wrong",
    wrongChoice: 1,
  });
  assert.equal(state.mode, "detour");
  assert.equal(state.detour.rung, 1);
  assert.equal(state.detour.returnMode, "check");
  state = playerReducer(state, { type: "detourEnded" });
  assert.equal(state.mode, "detour_check");
  state = playerReducer(state, {
    type: "confused",
    concept: "c1",
    reason: "wrong",
    rung: nextRung(1),
  });
  assert.equal(state.detour.rung, 2);
  assert.equal(state.detour.returnMode, "check", "escalation keeps the original return");
  assert.equal(state.detour.wrongChoice, 1);
  state = playerReducer(state, { type: "detourDone" });
  assert.equal(state.mode, "check");
  assert.deepEqual(state.cursor, { index: 2, beat: 0 });
  assert.equal(nextRung(3), null);
});

test("lost mid-segment resumes a beat back when early", () => {
  let state = playerReducer(initialPlayer, {
    type: "load",
    session: session(),
    kind: "segment",
  });
  state = playerReducer(state, {
    type: "beatHeard",
    index: 1,
    beat: 2,
    progress: 0.1,
  });
  state = playerReducer(state, {
    type: "confused",
    concept: "c2",
    reason: "lost",
  });
  const take = state.take;
  state = playerReducer(state, { type: "detourDone" });
  assert.equal(state.mode, "playing");
  assert.deepEqual(state.cursor, { index: 1, beat: 1 });
  assert.equal(state.take, take + 1);
});

test("load restores an open detour with its return slot", () => {
  const state = playerReducer(initialPlayer, {
    type: "load",
    session: session({
      phase: "detour",
      detour: { concept: "c1", rung: 2, return_to: { index: 2, beat: 0 } },
    }),
    returnKind: "check",
  });
  assert.equal(state.mode, "detour");
  assert.equal(state.detour.rung, 2);
  assert.equal(state.detour.returnMode, "check");
});

test("episode helpers", () => {
  assert.equal(isEpisode(episode), true);
  assert.equal(isEpisode({ teaching_version: 1, parts: [] }), false);
  assert.equal(isEpisode({ ...episode, teaching_version: 3 }), true);
  const deep = {
    ...episode,
    sublessons: [
      { title: "One", start: 0, end: 1 },
      { title: "Two", start: 1, end: 9 },
    ],
  };
  const chapters = chaptersOf(deep);
  assert.deepEqual(chapters[1], { title: "Two", start: 1, end: 4 });
  assert.deepEqual(
    conceptsInChapter(deep, chapters[0]).map((c) => c.id),
    ["c1"],
  );
  assert.deepEqual(
    conceptsInChapter(episode, chaptersOf(episode)[0]).map((c) => c.id),
    ["c1", "c2"],
  );
});

test("short item opens short mode and detours return to it", () => {
  assert.equal(modeFor("short"), "short");
  let state = playerReducer(initialPlayer, {
    type: "load",
    session: session({
      cursor: { index: 2, beat: 0 },
      furthest: 2,
      phase: "short",
    }),
    kind: "short",
  });
  assert.equal(state.mode, "short");
  state = playerReducer(state, {
    type: "confused",
    concept: "c1",
    reason: "wrong",
    missingIdea: "idea",
  });
  assert.equal(state.mode, "detour");
  assert.equal(state.detour.returnMode, "short");
  assert.equal(state.detour.missingIdea, "idea");
  state = playerReducer(state, { type: "detourDone" });
  assert.equal(state.mode, "short");
  assert.deepEqual(state.cursor, { index: 2, beat: 0 });
  state = playerReducer(state, {
    type: "segmentEnded",
    index: 2,
    next: "teachback",
  });
  assert.equal(state.mode, "teachback");
});

test("load restores a short phase without a kind", () => {
  const state = playerReducer(initialPlayer, {
    type: "load",
    session: session({
      cursor: { index: 2, beat: 0 },
      furthest: 2,
      phase: "short",
    }),
  });
  assert.equal(state.mode, "short");
});

test("load at the end of a stored prefix waits for the next chunk instead of completing", () => {
  const state = playerReducer(initialPlayer, {
    type: "load",
    session: session({
      cursor: { index: 3, beat: 0 },
      furthest: 3,
      phase: "playing",
    }),
  });
  assert.equal(state.mode, "loading");
});

test("v3 prefix timeline ending in a check without teachback", () => {
  const prefix = {
    ...episode,
    teaching_version: 3,
    timeline: episode.timeline.slice(0, 3),
    next_chunk: "k2",
  };
  assert.equal(isEpisode(prefix), true);
  assert.deepEqual(chaptersOf(prefix), [{ title: "Know TTL", start: 0, end: 3 }]);
  assert.deepEqual(
    conceptsInChapter(prefix, chaptersOf(prefix)[0]).map((c) => c.id),
    ["c1", "c2"],
  );
  const last = prefix.timeline[prefix.timeline.length - 1];
  assert.equal(last.kind, "check");
  assert.equal(modeFor(last.kind), "check");
  assert.equal(modeFor(undefined), "complete");
});

test("doubt stores the question, keeps it on escalation, and returns to the same beat", () => {
  let state = playerReducer(initialPlayer, {
    type: "load",
    session: session(),
    kind: "segment",
  });
  state = playerReducer(state, {
    type: "beatHeard",
    index: 1,
    beat: 2,
    progress: 0.1,
  });
  state = playerReducer(state, {
    type: "confused",
    concept: "c2",
    reason: "doubt",
    question: "Why expire?",
  });
  assert.equal(state.detour.reason, "doubt");
  assert.equal(state.detour.question, "Why expire?");
  assert.equal(state.detour.progress, 0.1);
  state = playerReducer(state, { type: "detourEnded" });
  state = playerReducer(state, {
    type: "confused",
    concept: "c2",
    reason: "doubt",
    rung: nextRung(1),
  });
  assert.equal(state.detour.rung, 2);
  assert.equal(state.detour.question, "Why expire?", "escalation keeps the question");
  state = playerReducer(state, { type: "detourDone" });
  assert.equal(state.mode, "playing");
  assert.deepEqual(state.cursor, { index: 1, beat: 2 });
});

test("doubtResume resumes the same beat early, the next beat late, and ends the segment on the last beat", () => {
  const at = { index: 1, beat: 1 };
  assert.deepEqual(doubtResume(at, 0.5, 3), { cursor: { index: 1, beat: 1 } });
  assert.deepEqual(doubtResume(at, 0.8, 3), { cursor: { index: 1, beat: 2 } });
  assert.equal(doubtResume({ index: 1, beat: 2 }, 0.9, 3), "segmentEnd");
});

test("detourDone accepts an explicit cursor override", () => {
  let state = playerReducer(initialPlayer, { type: "load", session: session(), kind: "segment" });
  state = playerReducer(state, { type: "confused", concept: "c1", reason: "doubt", question: "Why?" });
  state = playerReducer(state, { type: "detourDone", cursor: { index: 1, beat: 3 } });
  assert.equal(state.mode, "playing");
  assert.deepEqual(state.cursor, { index: 1, beat: 3 });
});

test("topicsOf maps v3 chunks to ordered topics and marks the current one", () => {
  const v3 = {
    ...episode,
    teaching_version: 3,
    chunks: [
      { id: "k1", title: "A cached answer", teaches: ["c1"], assesses: ["c1"] },
      { id: "k2", title: "When it expires", teaches: ["c2"], assesses: ["c2"] },
      { id: "k3", title: "Refreshing", teaches: [], assesses: [] },
    ],
    timeline: [
      { ...episode.timeline[0], chunk: "k1" },
      { ...episode.timeline[2], chunk: "k1" },
      { ...episode.timeline[1], chunk: "k2" },
    ],
  };
  const statuses = (index) => topicsOf(v3, index).map((topic) => topic.status);
  assert.deepEqual(
    topicsOf(v3, 0).map((topic) => topic.title),
    ["A cached answer", "When it expires", "Refreshing"],
  );
  assert.deepEqual(statuses(1), ["current", "upcoming", "upcoming"]);
  assert.deepEqual(statuses(2), ["done", "current", "upcoming"]);
  assert.deepEqual(statuses(9), ["done", "current", "upcoming"], "past the prefix stays on the last loaded topic");
  const withTeachback = { ...v3, timeline: [...v3.timeline, { kind: "teachback", prompt: "Explain" }] };
  assert.deepEqual(
    topicsOf(withTeachback, 3).map((topic) => topic.status),
    ["done", "current", "upcoming"],
    "teachback stays on the last topic",
  );
});

test("topicsOf falls back to v2 segment titles", () => {
  assert.deepEqual(
    topicsOf(episode, 2).map((topic) => [topic.title, topic.status]),
    [
      ["A", "done"],
      ["B", "current"],
    ],
  );
});

test("detourReplay returns an ended detour to playback and keeps its data", () => {
  let state = playerReducer(initialPlayer, { type: "load", session: session(), kind: "segment" });
  state = playerReducer(state, { type: "confused", concept: "c1", reason: "doubt", question: "Why?" });
  const data = { scene: scene(2) };
  state = playerReducer(state, { type: "detourReady", data });
  state = playerReducer(state, { type: "detourEnded" });
  assert.equal(state.mode, "detour_check");
  const take = state.take;
  state = playerReducer(state, { type: "detourReplay" });
  assert.equal(state.mode, "detour");
  assert.equal(state.detour.data, data);
  assert.equal(state.detour.question, "Why?");
  assert.equal(state.take, take);
});
