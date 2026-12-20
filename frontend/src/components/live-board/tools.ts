import { createShapeId, toRichText, type Editor, type TLShape, type TLShapeId, type TLShapePartial } from "tldraw";

import { admitsShape, newTurn, overlaps, place, type Rect, type TurnDrawing } from "@/lib/layout";
import { nearestColor, summarizeBoard } from "@/lib/live";

import { followIfOutside, panTo, viewportBounds } from "./camera";
import { controlFlow } from "./flow";
import { runSimulation } from "./simulation/scene";

type Args = Record<string, unknown>;
type Result = Record<string, unknown>;
type Tool = (editor: Editor, args: Args, signal?: AbortSignal) => Result | Promise<Result>;

const KINDS: Record<string, "rectangle" | "ellipse" | "diamond" | "triangle"> = {
  rect: "rectangle",
  ellipse: "ellipse",
  diamond: "diamond",
  triangle: "triangle",
};
const SIZES = ["s", "m", "l", "xl"] as const;

const num = (n: unknown, fallback: number, lo = -10_000, hi = 10_000) =>
  typeof n === "number" && Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : fallback;
const coordinate = (n: unknown, fallback = 0) => (typeof n === "number" && Number.isFinite(n) ? n : fallback);
const text = (s: unknown) => (typeof s === "string" ? s : "");

/** The model names elements with its own short ids; tldraw stores them as `shape:<id>`. */
const shapeId = (id: unknown): TLShapeId => createShapeId(text(id).trim() || undefined);
const modelId = (id: TLShapeId) => id.replace(/^shape:/, "");

const shapeBox = (args: Args): Rect => ({
  x: coordinate(args.x),
  y: coordinate(args.y),
  w: num(args.width, 180, 10, 2400),
  h: num(args.height, 110, 10, 1600),
});

// Per editor, so two mounted boards never cancel each other's animations.
const running = new WeakMap<Editor, Map<TLShapeId, number>>();

function cancelAnimation(editor: Editor, id: TLShapeId) {
  const frames = running.get(editor);
  const frame = frames?.get(id);
  if (frame) cancelAnimationFrame(frame);
  frames?.delete(id);
}

/** Calls `step(t)` with t from 0 to 1 over `ms`, then forgets the shape. */
function animate(editor: Editor, id: TLShapeId, ms: number, step: (t: number) => void) {
  cancelAnimation(editor, id);
  const frames = running.get(editor) ?? new Map<TLShapeId, number>();
  running.set(editor, frames);
  const start = performance.now();
  const tick = (now: number) => {
    // rAF timestamps can precede the performance.now() taken at start.
    const t = Math.min(1, Math.max(0, (now - start) / ms));
    step(t);
    if (t < 1) frames.set(id, requestAnimationFrame(tick));
    else frames.delete(id);
  };
  frames.set(id, requestAnimationFrame(tick));
}

// Animation frames bypass the undo stack so a pulse is not an undoable edit.
function quietly(editor: Editor, partial: TLShapePartial) {
  if (editor.getShape(partial.id)) editor.run(() => editor.updateShape(partial), { history: "ignore" });
}

const ANIMATIONS: Record<string, (editor: Editor, id: TLShapeId, type: TLShape["type"]) => void> = {
  pulse: (editor, id, type) =>
    animate(editor, id, 1800, (t) =>
      quietly(editor, { id, type, props: { scale: 1 + 0.18 * Math.sin(t * Math.PI * 6) ** 2 } } as TLShapePartial),
    ),
  fade_in: (editor, id, type) => animate(editor, id, 450, (t) => quietly(editor, { id, type, opacity: t })),
};

/** Creates the shape, or rewrites it in place when the model reuses an id. */
function upsert(editor: Editor, shape: TLShapePartial) {
  const existing = editor.getShape(shape.id);
  cancelAnimation(editor, shape.id);
  if (existing?.type === shape.type) {
    editor.updateShape({ opacity: 1, ...shape });
    return;
  }
  if (existing) editor.deleteShapes([shape.id]);
  editor.createShape(shape);
}

// One entry per tool the backend can call. Contract args are adapted here and nowhere else.
export const TOOLS: Record<string, Tool> = {
  pan_to(editor, args) {
    if (!Number.isFinite(args.x) || !Number.isFinite(args.y)) return { error: "pan_to needs finite x and y coordinates" };
    panTo(editor, { x: args.x as number, y: args.y as number });
    return { ok: true, x: args.x, y: args.y };
  },

  draw_shape(editor, args) {
    const id = shapeId(args.id);
    const animation = ANIMATIONS[text(args.animation)];
    const { x, y, w, h } = shapeBox(args);
    upsert(editor, {
      id,
      type: "geo",
      x,
      y,
      opacity: animation === ANIMATIONS.fade_in ? 0 : 1,
      props: {
        geo: KINDS[text(args.kind)] ?? "rectangle",
        w,
        h,
        color: nearestColor(args.color),
        fill: "semi",
        richText: toRichText(text(args.label)),
        scale: 1,
      },
    });
    animation?.(editor, id, "geo");
    return { shape_id: modelId(id) };
  },

  draw_text(editor, args) {
    const id = shapeId(args.id);
    upsert(editor, {
      id,
      type: "text",
      x: coordinate(args.x),
      y: coordinate(args.y),
      props: {
        richText: toRichText(text(args.text)),
        size: SIZES.find((size) => size === args.size) ?? "m",
        color: nearestColor(args.color, "black"),
        autoSize: true,
      },
    });
    return { shape_id: modelId(id) };
  },

  draw_arrow(editor, args) {
    const id = shapeId(args.id);
    const from = shapeId(args.from_id);
    const to = shapeId(args.to_id);
    const missing = [from, to].filter((end) => !editor.getShape(end)).map(modelId);
    if (missing.length) return { error: `no shape with id ${missing.join(", ")}` };
    cancelAnimation(editor, id);
    if (editor.getShape(id)) editor.deleteShapes([id]);
    editor.createShape({
      id,
      type: "arrow",
      props: { color: nearestColor(args.color, "grey"), richText: toRichText(text(args.label)) },
    });
    editor.createBindings([
      { type: "arrow", fromId: id, toId: from, props: { terminal: "start" } },
      { type: "arrow", fromId: id, toId: to, props: { terminal: "end" } },
    ]);
    return { shape_id: modelId(id) };
  },

  animate_flow(editor, args) {
    const path = Array.isArray(args.path_ids) ? args.path_ids.map(shapeId) : [];
    if (path.length < 2) return { error: "animate_flow needs at least two path_ids" };
    return controlFlow(editor, args.direction === "backward" ? "backward" : "forward", path);
  },

  highlight(editor, args) {
    const id = shapeId(args.id);
    const shape = editor.getShape(id);
    if (!shape) return { error: `no shape with id ${modelId(id)}` };
    if (shape.type === "simulation") return { ok: true };
    if (typeof args.color === "string" && "color" in shape.props) {
      editor.updateShape({ id, type: shape.type, props: { color: nearestColor(args.color) } } as TLShapePartial);
    }
    ANIMATIONS.pulse(editor, id, shape.type);
    return { ok: true };
  },

  run_simulation(editor, args, signal) {
    return runSimulation(editor, { ...args, shape_id: shapeId(args.id) }, signal);
  },

  clear_canvas(editor) {
    const ids = [...editor.getCurrentPageShapeIds()];
    ids.forEach((id) => cancelAnimation(editor, id));
    editor.deleteShapes(ids);
    controlFlow(editor, "forward", null);
    return { ok: true };
  },
};
TOOLS.clear_board = TOOLS.clear_canvas;

// Updated shapes may swap positions. Text must stay clear even when a longer label replaces it.
function settle(editor: Editor, id: TLShapeId, isNew: boolean) {
  const shape = editor.getShape(id);
  const bounds = shape && shape.type !== "arrow" ? editor.getShapePageBounds(shape) : undefined;
  if (!shape || !bounds) return;
  const others = editor.getCurrentPageShapes().filter((other) => other.id !== id && other.type !== "arrow");
  const rects = (shapes: TLShape[]) => shapes.flatMap((other) => editor.getShapePageBounds(other) ?? []);
  const isSimulation = shape.type === "simulation";
  const obstacles = rects(others);
  const mustClear =
    (isNew && !isSimulation) || shape.type === "text"
      ? obstacles
      : rects(others.filter((other) => other.type === "simulation"));
  const spot = place(bounds, obstacles, mustClear);
  if (spot.x !== bounds.x || spot.y !== bounds.y) {
    editor.updateShape({ id, type: shape.type, x: shape.x + spot.x - bounds.x, y: shape.y + spot.y - bounds.y });
  }
  if (!isSimulation) return;
  const card = { ...bounds, ...spot };
  for (const other of others) {
    const box = editor.getShapePageBounds(other);
    if (other.type !== "simulation" && box && overlaps(box, card)) settle(editor, other.id, true);
  }
}

// Tools run one at a time in call order, so a simulation still compiling already owns its box
// when the next shape is placed. The queue is per editor.
const pending = new WeakMap<Editor, Promise<unknown>>();

export function executeTool(editor: Editor, name: string, args: Args, signal?: AbortSignal): Promise<Result> {
  const previous = pending.get(editor) ?? Promise.resolve();
  const run = previous.then(() => runTool(editor, name, args, signal));
  pending.set(
    editor,
    run.then(
      () => undefined,
      () => undefined,
    ),
  );
  return run;
}

// Each turn aborts through its own signal, so the signal identifies the turn; turns are per editor.
const turns = new WeakMap<Editor, WeakMap<AbortSignal, TurnDrawing>>();

/**
 * A simulation is the turn's diagram: the static shapes, arrows and flow this turn drew before it
 * show the same idea, so they go. Text stays, and so does everything from earlier turns.
 */
function supersede(editor: Editor, turn: TurnDrawing) {
  editor.deleteShapes(turn.diagram.map(shapeId).filter((id) => editor.getShape(id)));
  if (turn.flow) controlFlow(editor, "forward", []);
  turn.diagram = [];
  turn.flow = false;
}

async function runTool(editor: Editor, name: string, args: Args, signal?: AbortSignal): Promise<Result> {
  const tool = TOOLS[name];
  if (!tool) return { error: `unknown tool ${name}` };
  let turn: TurnDrawing | undefined;
  if (signal) {
    let bySignal = turns.get(editor);
    if (!bySignal) turns.set(editor, (bySignal = new WeakMap()));
    turn = bySignal.get(signal);
    if (!turn) bySignal.set(signal, (turn = newTurn()));
  }
  if (name === "draw_shape" && turn && !admitsShape(turn, shapeBox(args))) {
    return { error: "the simulation already shows this; only small notes beside it" };
  }
  try {
    const before = new Set(editor.getCurrentPageShapeIds());
    const result = await tool(editor, args, signal);
    if (turn && name === "animate_flow" && !result.error) turn.flow = true;
    if (name === "highlight" && !result.error) {
      const highlighted = editor.getShape(shapeId(args.id));
      const bounds = highlighted && editor.getShapePageBounds(highlighted);
      if (bounds) followIfOutside(editor, bounds);
    }
    // Every tool that draws reports the shape it drew as shape_id.
    if (typeof result.shape_id === "string") {
      const id = shapeId(result.shape_id.replace(/^shape:/, ""));
      if (turn && name === "run_simulation") supersede(editor, turn);
      if (turn && !before.has(id) && (name === "draw_shape" || name === "draw_arrow")) turn.diagram.push(modelId(id));
      settle(editor, id, !before.has(id));
      const shape = editor.getShape(id);
      const bounds = shape && editor.getShapePageBounds(shape);
      if (bounds) followIfOutside(editor, bounds);
      if (turn && name === "run_simulation" && bounds) turn.simulation = { x: bounds.x, y: bounds.y, w: bounds.w, h: bounds.h };
    }
    return result;
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
}

/** What the model needs to reuse ids and avoid overlaps on its next turn. */
export function describeBoard(editor: Editor): string {
  const items = editor.getCurrentPageShapesSorted().map((shape) => {
    const bounds = editor.getShapePageBounds(shape);
    const kind = shape.type === "geo" && "geo" in shape.props ? String(shape.props.geo) : shape.type;
    return {
      id: modelId(shape.id),
      kind,
      label: editor.getShapeUtil(shape).getText(shape) ?? ("title" in shape.props ? String(shape.props.title) : ""),
      x: bounds?.x ?? shape.x,
      y: bounds?.y ?? shape.y,
      w: bounds?.w ?? 0,
      h: bounds?.h ?? 0,
    };
  });
  const summary = summarizeBoard(items);
  const viewport = viewportBounds(editor);
  const viewportSummary = `at ${Math.round(viewport.x)},${Math.round(viewport.y)} size ${Math.round(viewport.w)}x${Math.round(viewport.h)}`;
  return [summary, `Viewport: ${viewportSummary}`].filter(Boolean).join("\n");
}
