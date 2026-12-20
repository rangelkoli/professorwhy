import assert from "node:assert/strict";
import { mock, test } from "node:test";

import {
  beatPlayer,
  narration,
  nearestColor,
  readingMs,
  sseParser,
  summarizeBoard,
  takeSpeech,
  transition,
  vadStep,
} from "./live.ts";

test("sseParser joins an event split across chunks", () => {
  const feed = sseParser();
  assert.deepEqual(feed('data: {"type":"te'), []);
  assert.deepEqual(feed('xt","delta":"Hel'), []);
  assert.deepEqual(feed('lo"}\n'), []);
  assert.deepEqual(feed("\n"), [{ type: "text", delta: "Hello" }]);
});

test("sseParser returns every event in a multi-event chunk, in order", () => {
  const feed = sseParser();
  const events = feed(
    'data: {"type":"text","delta":"A"}\n\n' +
      'data: {"type":"tool_call","id":"c1","name":"draw_shape","args":{"id":"sun"}}\r\n\r\n' +
      'data: {"type":"done","messages":[{"role":"assistant","content":"A"}],"model":"m","first_token_ms":120,"total_ms":900}\n\n' +
      'data: {"type":"te',
  );
  assert.deepEqual(
    events.map((e) => e.type),
    ["text", "tool_call", "done"],
  );
  assert.deepEqual(events[1].args, { id: "sun" });
  assert.equal(events[2].first_token_ms, 120);
  assert.deepEqual(feed('xt","delta":"B"}\n\n'), [{ type: "text", delta: "B" }]);
});

test("sseParser drops malformed and unknown events instead of throwing", () => {
  const feed = sseParser();
  assert.deepEqual(feed('data: not json\n\ndata: {"type":"ping"}\n\n: comment\n\n'), []);
  assert.deepEqual(feed('data: {"type":"error","message":"boom"}\n\n'), [{ type: "error", message: "boom" }]);
});

test("takeSpeech releases whole sentences and keeps the tail", () => {
  assert.deepEqual(takeSpeech("Pi is 3."), { sentences: [], rest: "Pi is 3." });
  assert.deepEqual(takeSpeech("Pi is 3.14 roughly. Next **bold** part"), {
    sentences: ["Pi is 3.14 roughly."],
    rest: "Next **bold** part",
  });
  assert.deepEqual(takeSpeech("Next **bold** part", true), { sentences: ["Next bold part"], rest: "" });
  assert.deepEqual(takeSpeech("See e.g. this one. Done? Yes! "), {
    sentences: ["See e.g. this one.", "Done?", "Yes!"],
    rest: "",
  });
});

test("transition walks a voice turn and barges in", () => {
  let s = "idle";
  for (const [event, expected] of [
    ["start", "listening"],
    ["utterance", "transcribing"],
    ["transcribed", "thinking"],
    ["audio", "speaking"],
    ["voice", "listening"],
    ["utterance", "transcribing"],
    ["transcribed", "thinking"],
    ["voice", "listening"],
  ]) {
    s = transition(s, event, true);
    assert.equal(s, expected, event);
  }
  assert.equal(transition("speaking", "drained", true), "listening");
  assert.equal(transition("speaking", "drained", false), "idle");
  assert.equal(transition("idle", "utterance", true), null);
  assert.equal(transition("listening", "voice", true), null);
});

test("submit is accepted from every state, so a lesson reteach turn can cut in mid-turn", () => {
  for (const state of ["idle", "listening", "transcribing", "thinking", "speaking"]) {
    assert.equal(transition(state, "submit", false), "thinking", state);
  }
});

test("vadStep needs sustained voice to start and 700ms of silence to end", () => {
  let vad = { voicedMs: 0, silentMs: 0, speaking: false };
  let step = vadStep(vad, 0.1, 100, 0.02);
  assert.equal(step.onset, false);
  step = vadStep(step.vad, 0.1, 100, 0.02);
  assert.equal(step.onset, true);
  vad = step.vad;
  for (let i = 0; i < 6; i++) {
    step = vadStep(vad, 0, 100, 0.02);
    assert.equal(step.end, false);
    vad = step.vad;
  }
  step = vadStep(vad, 0, 100, 0.02);
  assert.equal(step.end, true);
  assert.equal(step.vad.speaking, false);
});

test("nearestColor maps CSS colors onto the board palette", () => {
  assert.equal(nearestColor("#2563eb"), "blue");
  assert.equal(nearestColor("#e03131"), "red");
  assert.equal(nearestColor("#0f0"), "light-green");
  assert.equal(nearestColor("violet"), "violet");
  assert.equal(nearestColor("rebeccapurple"), "blue");
  assert.equal(nearestColor(undefined, "black"), "black");
});

test("summarizeBoard lists elements and respects the cap", () => {
  const items = [{ id: "sun", kind: "ellipse", label: "The\nSun", x: 10.4, y: 20, w: 100, h: 100 }];
  assert.equal(
    summarizeBoard(items),
    'sun ellipse "The Sun" at 10,20 size 100x100\nFree space: left at -1190,20 size 1200x700; right at 110,20 size 1200x700; above at 10,-680 size 1200x700; below at 10,120 size 1200x700',
  );
  assert.equal(
    summarizeBoard(items, 10),
    "Free space: left at -1190,20 size 1200x700; right at 110,20 size 1200x700; above at 10,-680 size 1200x700; below at 10,120 size 1200x700",
  );
  assert.equal(summarizeBoard([]), "");
});

const say = (text, step = 0) => ({ kind: "say", text, step });
const act = (name, step = 0) => ({ kind: "do", name, args: {}, step });
const call = (name) => ({ type: "tool_call", id: name, name, args: {} });
const text = (delta) => ({ type: "text", delta });

test("narration puts a tool call before the sentence still streaming when it arrived", () => {
  const n = narration();
  assert.deepEqual(n.feed(text("Hi there. Let me draw")), [say("Hi there.")]);
  assert.deepEqual(n.feed(call("sun")), [act("sun")]);
  assert.deepEqual(n.feed(text(" the sun. Then")), [say("Let me draw the sun.")]);
  assert.deepEqual(n.end(), [say("Then", 1)]);
});

test("narration spaces text across a step boundary", () => {
  const n = narration();
  const beats = [...n.feed(text("Here is the list.")), ...n.feed(call("list")), ...n.feed(text("Now look.")), ...n.end()];
  assert.deepEqual(beats, [act("list"), say("Here is the list."), say("Now look.", 1)]);
  assert.equal(n.text, "Here is the list. Now look.");
});

function fakeStage() {
  const log = [];
  const pending = [];
  return {
    log,
    pending,
    stage: {
      act: (name) => log.push(`do ${name}`),
      say(sentence, done) {
        log.push(`say ${sentence}`);
        pending.push(done);
        return { stop: () => log.push(`stop ${sentence}`) };
      },
      drained: () => log.push("drained"),
    },
  };
}

test("beatPlayer runs actions before the sentence that follows and waits for each sentence", () => {
  const { log, pending, stage } = fakeStage();
  const player = beatPlayer(stage);
  player.push([act("a"), say("One."), act("b", 1), say("Two.", 1)]);
  assert.deepEqual(log, ["do a", "say One."]);
  player.push([act("c", 2)]);
  player.finish();
  pending.shift()(true);
  assert.deepEqual(log, ["do a", "say One.", "do b", "say Two."]);
  pending.shift()(true);
  assert.deepEqual(log.slice(4), ["do c", "drained"]);
});

test("beatPlayer runs an action ahead of its own step's sentences that have not started", () => {
  const { log, pending, stage } = fakeStage();
  const player = beatPlayer(stage);
  player.push([say("Before.")]);
  player.push([say("First.", 1), say("Second.", 1)]);
  player.push([act("show", 1)]);
  pending.shift()(true);
  assert.deepEqual(log, ["say Before.", "do show", "say First."]);
});

test("beatPlayer runs an action after its step's sentence that is already playing", () => {
  const { log, pending, stage } = fakeStage();
  const player = beatPlayer(stage);
  player.push([say("First."), say("Second.")]);
  player.push([act("show")]);
  pending.shift()(true);
  assert.deepEqual(log, ["say First.", "do show", "say Second."]);
});

test("narration tags each step and a tool call leads its step's sentences", () => {
  const n = narration();
  const { log, pending, stage } = fakeStage();
  const player = beatPlayer(stage);
  for (const event of [text("Watch."), call("run"), text("Stage one moves. Then it stops."), call("show")]) player.push(n.feed(event));
  player.push(n.end());
  while (pending.length) pending.shift()(true);
  assert.deepEqual(log, ["do run", "say Watch.", "do show", "say Stage one moves.", "say Then it stops."]);
});

test("beatPlayer runs an action at once when nothing is speaking", () => {
  const { log, stage } = fakeStage();
  beatPlayer(stage).push([act("a")]);
  assert.deepEqual(log, ["do a"]);
});

test("beatPlayer stop drops every queued beat", () => {
  const { log, pending, stage } = fakeStage();
  const player = beatPlayer(stage);
  player.push([say("One."), act("late", 1), say("Two.", 1)]);
  player.finish();
  player.stop();
  pending.shift()(true);
  player.push([act("later")]);
  assert.deepEqual(log, ["say One.", "stop One."]);
});

test("beatPlayer advances after a reading-time delay when speech fails", () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    const { log, pending, stage } = fakeStage();
    const player = beatPlayer(stage);
    player.push([say("No audio here."), act("a", 1)]);
    player.finish();
    pending.shift()(false);
    mock.timers.tick(readingMs("No audio here.") - 1);
    assert.deepEqual(log, ["say No audio here."]);
    mock.timers.tick(1);
    assert.deepEqual(log, ["say No audio here.", "do a", "drained"]);
  } finally {
    mock.timers.reset();
  }
});

test("readingMs is about 60 ms a character, clamped", () => {
  assert.equal(readingMs("x".repeat(50)), 3000);
  assert.ok(readingMs("Hi.") >= 1000);
  assert.ok(readingMs("x".repeat(1000)) <= 8000);
});
