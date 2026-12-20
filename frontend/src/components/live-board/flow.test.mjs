import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";

registerHooks({
  resolve(specifier, context, next) {
    if (specifier === "./board") return next("./board.ts", context);
    return next(specifier, context);
  },
});

const { readRoutes, controlFlow } = await import("./flow.ts");
const { Board } = await import("./board.ts");

const shape = (id, extra = {}) => ({ id, type: "shape", position: { x: 0, y: 0 }, width: 10, height: 10, data: {}, ...extra });
const arrow = (source, target, color = "black") => ({ id: `${source}-${target}`, type: "arrow", source, target, data: { label: "", color, pulse: 0 } });
const playback = (path = null) => ({ direction: "forward", paused: false, restart: 0, path });
const ids = (steps) => steps.map((step) => step.map((route) => route.id));

test("routes fire in dependency layers", () => {
  const nodes = ["a", "b", "c", "d"].map((id) => shape(id));
  const edges = [arrow("b", "c"), arrow("a", "b"), arrow("a", "d", "light-red")];
  const steps = readRoutes({ nodes, edges, playback: playback() });
  assert.deepEqual(ids(steps), [["a-b", "a-d"], ["b-c"]]);
  assert.equal(steps[0][1].red, true);
});

test("a cycle with no root breaks at its first arrow", () => {
  const nodes = ["a", "b"].map((id) => shape(id));
  assert.deepEqual(ids(readRoutes({ nodes, edges: [arrow("a", "b"), arrow("b", "a")], playback: playback() })), [["a-b"], ["b-a"]]);
});

test("skips non-shape ends, hidden elements, and arrows off the path", () => {
  const nodes = [shape("a"), shape("b"), shape("c"), shape("t", { type: "text" }), shape("h", { style: { opacity: 0 } })];
  const edges = [arrow("a", "b"), arrow("b", "c"), arrow("a", "t"), arrow("a", "h")];
  assert.deepEqual(ids(readRoutes({ nodes, edges, playback: playback(["c", "b"]) })), [["b-c"]]);
  assert.deepEqual(readRoutes({ nodes, edges, playback: playback([]) }), []);
});

test("controlFlow toggles pause, replays unpaused, and keeps the path when omitted", () => {
  const board = new Board();
  assert.deepEqual(controlFlow(board, "backward", ["a", "b"]), { direction: "backward", paused: false });
  controlFlow(board, "pause");
  assert.deepEqual(board.playback, { direction: "backward", paused: true, restart: 1, path: ["a", "b"] });
  controlFlow(board, "replay", null);
  assert.deepEqual(board.playback, { direction: "backward", paused: false, restart: 2, path: null });
});
