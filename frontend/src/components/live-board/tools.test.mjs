import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";

const toolsUrl = new URL("./tools.ts", import.meta.url).href;
const sceneUrl = new URL("./simulation/scene.ts", import.meta.url).href;
const stub = (source) => `data:text/javascript,${encodeURIComponent(source)}`;
const stubs = {
  "./camera": "export const viewportBounds = () => ({ x: 0, y: 0, w: 1200, h: 700 }); export const panTo = () => {}; export const followIfOutside = () => false;",
  "./flow": "export const controlFlow = (board, direction, path) => (globalThis.flowCalls?.push([direction, path]), { direction, paused: false });",
};
const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (context.parentURL === toolsUrl) {
      if (specifier in stubs) return next(stub(stubs[specifier]), context);
      if (specifier === "./board") return next(new URL("./board.ts", toolsUrl).href, context);
      if (specifier === "./simulation/scene") return next(sceneUrl, context);
      if (specifier.startsWith("@/lib/")) return next(new URL(`../../lib/${specifier.slice(6)}.ts`, toolsUrl).href, context);
    }
    if (context.parentURL === sceneUrl) {
      if (specifier === "./sandbox") return next(stub("export const checkProgram = async () => {};"), context);
      if (specifier === "./stages") return next(new URL("./stages.ts", sceneUrl).href, context);
    }
    return next(specifier, context);
  },
});
const { executeTool, describeBoard } = await import(toolsUrl);
const { Board } = await import("./board.ts");
hooks.deregister();

const shape = (id, x = 100, y = 100) => ({ id, kind: "rect", label: id, x, y, width: 180, height: 110 });

test("draw_shape is listed by describeBoard and a reused id rewrites in place", async () => {
  const board = new Board();
  assert.deepEqual(await executeTool(board, "draw_shape", shape("a")), { shape_id: "a" });
  assert.match(describeBoard(board), /^a rectangle "a" at 100,100 size 180x110$/m);
  await executeTool(board, "draw_shape", { ...shape("a"), kind: "ellipse", label: "b" });
  assert.equal(board.nodes.length, 1);
  assert.deepEqual(board.node("a").data.kind, "ellipse");
  assert.match(describeBoard(board), /^a ellipse "b"/m);
});

test("draw_arrow errors on a missing end and connects existing ones", async () => {
  const board = new Board();
  await executeTool(board, "draw_shape", shape("a"));
  assert.deepEqual(await executeTool(board, "draw_arrow", { id: "e", from_id: "a", to_id: "z" }), { error: "no shape with id z" });
  await executeTool(board, "draw_shape", shape("b", 500));
  assert.deepEqual(await executeTool(board, "draw_arrow", { id: "e", from_id: "a", to_id: "b", label: "go" }), { shape_id: "e" });
  assert.deepEqual(board.edge("e"), { id: "e", type: "arrow", source: "a", target: "b", data: { label: "go", color: "grey", pulse: 0 } });
});

test("a new shape on an occupied spot settles clear", async () => {
  const board = new Board();
  await executeTool(board, "draw_shape", shape("a"));
  await executeTool(board, "draw_shape", shape("b"));
  const [a, b] = board.nodes.map((node) => board.bounds(node));
  assert.ok(b.x >= a.x + a.w || b.y >= a.y + a.h || b.x + b.w <= a.x || b.y + b.h <= a.y, JSON.stringify(b));
});

test("highlight pulses nodes and arrows; clear_canvas empties and resets flow", async () => {
  const board = new Board();
  await executeTool(board, "draw_shape", shape("a"));
  await executeTool(board, "draw_shape", shape("b", 500));
  await executeTool(board, "draw_arrow", { id: "e", from_id: "a", to_id: "b" });
  assert.deepEqual(await executeTool(board, "highlight", { id: "a", color: "red" }), { ok: true });
  assert.ok(board.node("a").data.pulse > 0);
  assert.equal(board.node("a").data.color, "red");
  await executeTool(board, "highlight", { id: "e" });
  assert.ok(board.edge("e").data.pulse > 0);
  globalThis.flowCalls = [];
  assert.deepEqual(await executeTool(board, "clear_canvas", {}), { ok: true });
  assert.deepEqual([board.nodes, board.edges], [[], []]);
  assert.deepEqual(globalThis.flowCalls, [["forward", null]]);
});

test("show_stage holds a clamped stage on the named or latest staged simulation", async () => {
  const board = new Board();
  const sim = (id, stages) => ({ id, type: "simulation", position: { x: 0, y: 0 }, width: 900, height: 480, data: { stages, held: null, start: 0, offset: 3 } });
  assert.deepEqual(await executeTool(board, "show_stage", { stage: 1 }), { error: "No staged simulation on this page." });
  board.put(sim("a", ["one", "two", "three"]));
  board.put(sim("b", ["one", "two"]));
  assert.deepEqual(await executeTool(board, "show_stage", { id: "a", stage: 9 }), { shape_id: "a", stage: 2 });
  assert.deepEqual(await executeTool(board, "show_stage", { id: "zzz", stage: -4 }), { shape_id: "b", stage: 0 });
  assert.deepEqual(await executeTool(board, "show_stage", { stage: 1.4 }), { shape_id: "b", stage: 1 });
  assert.equal(board.node("a").data.held, 2);
  assert.equal(board.node("a").data.offset, 0);
  assert.ok(board.node("a").data.start > 0);
  assert.deepEqual(await executeTool(board, "show_stage", { stage: "two" }), { error: "show_stage needs a numeric stage." });
});
