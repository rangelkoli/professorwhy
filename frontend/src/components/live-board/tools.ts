import { admitsShape, newTurn, overlaps, place, type Rect, type TurnDrawing } from "@/lib/layout";
import { nearestColor, summarizeBoard } from "@/lib/live";

import { TEXT_SIZE, type Board, type BoardNode, type ShapeKind, type TextSize } from "./board";
import { followIfOutside, panTo, viewportBounds } from "./camera";
import { controlFlow } from "./flow";
import { runSimulation, showStage } from "./simulation/scene";

type Args = Record<string, unknown>;
type Result = Record<string, unknown>;
type Tool = (board: Board, args: Args, signal?: AbortSignal) => Result | Promise<Result>;

const KINDS: ShapeKind[] = ["rect", "ellipse", "diamond", "triangle"];

const num = (n: unknown, fallback: number, lo = -10_000, hi = 10_000) =>
  typeof n === "number" && Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : fallback;
const coordinate = (n: unknown, fallback = 0) => (typeof n === "number" && Number.isFinite(n) ? n : fallback);
const text = (s: unknown) => (typeof s === "string" ? s : "");

/** The model names elements with its own short ids, stored verbatim. */
const modelId = (id: unknown) => text(id).trim() || crypto.randomUUID().slice(0, 8);

// Rewriting an element in place keeps its pulse, so the node does not replay the animation.
const pulseOf = (node: BoardNode | undefined) => (node && "pulse" in node.data ? node.data.pulse : 0);

const shapeBox = (args: Args): Rect => ({
  x: coordinate(args.x),
  y: coordinate(args.y),
  w: num(args.width, 180, 10, 2400),
  h: num(args.height, 110, 10, 1600),
});

// ponytail: average glyph width of 0.6em, so wide glyphs or long words can overflow; measure in the DOM if that shows.
export function textBox(value: string, size: TextSize) {
  const font = TEXT_SIZE[size];
  const lines = value.split("\n");
  const longest = Math.max(1, ...lines.map((line) => line.length));
  return { width: Math.ceil(longest * font * 0.6 + 16), height: Math.ceil(lines.length * font * 1.35 + 8) };
}

/** A node's box, or for an arrow the box between its ends' centers. */
function boundsOf(board: Board, id: string): Rect | undefined {
  const node = board.node(id);
  if (node) return board.bounds(node);
  const edge = board.edge(id);
  const ends = edge && [board.node(edge.source), board.node(edge.target)];
  if (!ends?.[0] || !ends[1]) return undefined;
  const [a, b] = ends.map((end) => {
    const { x, y, w, h } = board.bounds(end!);
    return { x: x + w / 2, y: y + h / 2 };
  });
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) };
}

// One entry per tool the backend can call. Contract args are adapted here and nowhere else.
export const TOOLS: Record<string, Tool> = {
  pan_to(board, args) {
    if (!Number.isFinite(args.x) || !Number.isFinite(args.y)) return { error: "pan_to needs finite x and y coordinates" };
    panTo(board, { x: args.x as number, y: args.y as number });
    return { ok: true, x: args.x, y: args.y };
  },

  draw_shape(board, args) {
    const id = modelId(args.id);
    const { x, y, w, h } = shapeBox(args);
    board.put({
      id,
      type: "shape",
      position: { x, y },
      width: w,
      height: h,
      data: {
        kind: KINDS.find((kind) => kind === args.kind) ?? "rect",
        label: text(args.label),
        color: nearestColor(args.color),
        fill: "semi",
        pulse: args.animation === "pulse" ? Date.now() : pulseOf(board.node(id)),
        fadeIn: args.animation === "fade_in",
      },
    });
    return { shape_id: id };
  },

  draw_text(board, args) {
    const id = modelId(args.id);
    const value = text(args.text);
    const size = (Object.keys(TEXT_SIZE) as TextSize[]).find((s) => s === args.size) ?? "m";
    board.put({
      id,
      type: "text",
      position: { x: coordinate(args.x), y: coordinate(args.y) },
      ...textBox(value, size),
      data: { text: value, size, color: nearestColor(args.color, "black"), align: "start", pulse: pulseOf(board.node(id)) },
    });
    return { shape_id: id };
  },

  draw_arrow(board, args) {
    const id = modelId(args.id);
    const source = modelId(args.from_id);
    const target = modelId(args.to_id);
    const missing = [source, target].filter((end) => !board.node(end));
    if (missing.length) return { error: `no shape with id ${missing.join(", ")}` };
    board.putEdge({
      id,
      type: "arrow",
      source,
      target,
      data: { label: text(args.label), color: nearestColor(args.color, "grey"), pulse: 0 },
    });
    return { shape_id: id };
  },

  animate_flow(board, args) {
    const path = Array.isArray(args.path_ids) ? args.path_ids.map(modelId) : [];
    if (path.length < 2) return { error: "animate_flow needs at least two path_ids" };
    return controlFlow(board, args.direction === "backward" ? "backward" : "forward", path);
  },

  highlight(board, args) {
    const id = modelId(args.id);
    const node = board.node(id);
    const color = typeof args.color === "string" && node?.type !== "ui" ? { color: nearestColor(args.color) } : {};
    if (node?.type === "simulation") return { ok: true };
    if (node) board.update(id, (n) => ({ ...n, data: { ...n.data, ...color, pulse: Date.now() } }) as BoardNode);
    else if (board.edge(id)) board.updateEdge(id, (e) => ({ ...e, data: { ...e.data!, ...color, pulse: Date.now() } }));
    else return { error: `no shape with id ${id}` };
    return { ok: true };
  },

  run_simulation(board, args, signal) {
    return runSimulation(board, { ...args, shape_id: modelId(args.id) }, signal);
  },

  show_stage(board, args) {
    return showStage(board, text(args.id).trim(), args.stage);
  },

  async show_ui(board, args, signal) {
    const id = modelId(args.id);
    const before = board.node(id);
    const { mergeCard } = await import("./ui-card");
    const previous = board.node(id);
    if (signal?.aborted || board.disposed || previous?.data !== before?.data) {
      return { error: "The board changed while preparing this card. Try again." };
    }
    const card = previous?.type === "ui" ? previous : undefined;
    const merged = mergeCard(card?.data.source, text(args.ui));
    if ("error" in merged) return merged;
    board.put({
      id,
      type: "ui",
      position: { x: coordinate(args.x, previous?.position.x), y: coordinate(args.y, previous?.position.y) },
      width: num(args.width, card?.width ?? 560, 280, 1600),
      height: num(args.height, card?.height ?? 320, 80, 1600),
      data: { ...merged, pulse: pulseOf(card) },
    });
    return { shape_id: id };
  },

  clear_canvas(board) {
    board.clear();
    controlFlow(board, "forward", null);
    return { ok: true };
  },
};
TOOLS.clear_board = TOOLS.clear_canvas;

// Updated shapes may swap positions. Text must stay clear even when a longer label replaces it.
function settle(board: Board, id: string, isNew: boolean) {
  const node = board.node(id);
  if (!node) return;
  const bounds = board.bounds(node);
  const others = board.nodes.filter((other) => other.id !== id);
  const rects = (nodes: BoardNode[]) => nodes.map((other) => board.bounds(other));
  const isSimulation = node.type === "simulation";
  const obstacles = rects(others);
  const mustClear =
    (isNew && !isSimulation) || node.type === "text" ? obstacles : rects(others.filter((other) => other.type === "simulation"));
  const spot = place(bounds, obstacles, mustClear);
  if (spot.x !== bounds.x || spot.y !== bounds.y) board.update(id, (n) => ({ ...n, position: spot }));
  if (!isSimulation) return;
  const card = { ...bounds, ...spot };
  for (const other of others) {
    if (other.type !== "simulation" && overlaps(board.bounds(other), card)) settle(board, other.id, true);
  }
}

// Tools run one at a time in call order, so a simulation still compiling already owns its box
// when the next shape is placed. The queue is per board.
const pending = new WeakMap<Board, Promise<unknown>>();

export function executeTool(board: Board, name: string, args: Args, signal?: AbortSignal): Promise<Result> {
  const previous = pending.get(board) ?? Promise.resolve();
  const run = previous.then(() => runTool(board, name, args, signal));
  pending.set(
    board,
    run.then(
      () => undefined,
      () => undefined,
    ),
  );
  return run;
}

// Each turn aborts through its own signal, so the signal identifies the turn; turns are per board.
const turns = new WeakMap<Board, WeakMap<AbortSignal, TurnDrawing>>();

/**
 * A simulation is the turn's diagram: the static shapes, arrows and flow this turn drew before it
 * show the same idea, so they go. Text stays, and so does everything from earlier turns.
 */
function supersede(board: Board, turn: TurnDrawing) {
  if (turn.diagram.length) board.remove(turn.diagram);
  if (turn.flow) controlFlow(board, "forward", []);
  turn.diagram = [];
  turn.flow = false;
}

async function runTool(board: Board, name: string, args: Args, signal?: AbortSignal): Promise<Result> {
  const tool = TOOLS[name];
  if (!tool) return { error: `unknown tool ${name}` };
  let turn: TurnDrawing | undefined;
  if (signal) {
    let bySignal = turns.get(board);
    if (!bySignal) turns.set(board, (bySignal = new WeakMap()));
    turn = bySignal.get(signal);
    if (!turn) bySignal.set(signal, (turn = newTurn()));
  }
  if (name === "draw_shape" && turn && !admitsShape(turn, shapeBox(args))) {
    return { error: "the simulation already shows this; only small notes beside it" };
  }
  try {
    const before = new Set([...board.nodes, ...board.edges].map(({ id }) => id));
    const result = await tool(board, args, signal);
    if (turn && name === "animate_flow" && !result.error) turn.flow = true;
    if (name === "highlight" && !result.error) {
      const bounds = boundsOf(board, modelId(args.id));
      if (bounds) followIfOutside(board, bounds);
    }
    // Every tool that draws reports the element it drew as shape_id.
    if (typeof result.shape_id === "string") {
      const id = result.shape_id;
      if (turn && name === "run_simulation") supersede(board, turn);
      if (turn && !before.has(id) && (name === "draw_shape" || name === "draw_arrow")) turn.diagram.push(id);
      settle(board, id, !before.has(id));
      const bounds = boundsOf(board, id);
      if (bounds) followIfOutside(board, bounds);
      if (turn && name === "run_simulation" && bounds) turn.simulation = bounds;
    }
    return result;
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
}

/** What the model needs to reuse ids and avoid overlaps on its next turn. */
export function describeBoard(board: Board): string {
  const nodes = board.nodes.map((node) => ({
    id: node.id,
    kind: node.type === "shape" ? (node.data.kind === "rect" ? "rectangle" : node.data.kind) : node.type,
    label: node.type === "shape" ? node.data.label : node.type === "text" ? node.data.text : node.data.title,
    ...board.bounds(node),
  }));
  const arrows = board.edges.flatMap((edge) => {
    const bounds = boundsOf(board, edge.id);
    return bounds ? [{ id: edge.id, kind: "arrow", label: edge.data?.label ?? "", ...bounds }] : [];
  });
  const summary = summarizeBoard([...nodes, ...arrows]);
  const viewport = viewportBounds(board);
  const viewportSummary = `at ${Math.round(viewport.x)},${Math.round(viewport.y)} size ${Math.round(viewport.w)}x${Math.round(viewport.h)}`;
  return [summary, `Viewport: ${viewportSummary}`].filter(Boolean).join("\n");
}
