/**
 * A lesson figure as data. The model writes the tree, this module turns it into geometry.
 * Free of React and the DOM so the placement rules can be tested under node.
 */

export type Tone = 1 | 2 | 3 | 4 | 5 | "muted";
export type Point = readonly [number, number];

export type Motion =
  | { kind: "along"; from: string; to: string; dur: number; at?: number; loop?: boolean }
  | { kind: "swap"; with: string; at: number; dur?: number }
  | { kind: "pulse"; period: number; at?: number; dur?: number }
  | { kind: "draw"; at?: number; dur?: number; loop?: boolean }
  | { kind: "grow"; at?: number; dur?: number; loop?: boolean };

export type MotionField = Motion | Motion[];

type Timed = { step?: number };

export type NodeLeaf = Timed & {
  t: "node";
  id: string;
  label: string;
  shape?: "box" | "pill" | "circle";
  tone?: Tone;
  motion?: MotionField;
  at?: Point;
};

export type TextLeaf = Timed & { t: "text"; text: string; at?: Point; small?: boolean };

export type DotLeaf = Timed & { t: "dot"; id: string; tone?: Tone; motion?: MotionField; at?: Point };

export type ChartLeaf = Timed & {
  t: "chart";
  w: number;
  h: number;
  at?: Point;
  motion?: MotionField;
  data: { label: string; value: number }[];
};

type ShapeBase = Timed & { t: "shape"; tone?: Tone; fill?: boolean; alpha?: number; weight?: number };

export type ShapeLeaf = ShapeBase &
  (
    | { shape: "line"; at: Point; to: Point; arrow?: boolean }
    | { shape: "rect"; at: Point; w: number; h: number; rx?: number }
    | { shape: "circle"; at: Point; r: number; dash?: boolean }
    | { shape: "ellipse"; at: Point; rx: number; ry: number }
    | { shape: "polygon"; points: Point[] }
    | { shape: "path"; d: string }
  );

export type Leaf = NodeLeaf | TextLeaf | DotLeaf | ChartLeaf | ShapeLeaf;

/** One node above the subtrees it breaks into. Kids are trees or bare nodes; both need ids for edges. */
export type TreeNode = Timed & {
  t: "tree";
  node: NodeLeaf;
  kids?: TreeKid[];
  gap?: number;
  level?: number;
};

export type TreeKid = TreeNode | NodeLeaf;

export type Container =
  | TreeNode
  | (Timed &
      (
        | { t: "row" | "column" | "overlay"; gap?: number; kids: Child[] }
        | { t: "grid"; cols?: number; gap?: number; kids: Child[] }
        | { t: "ring"; r?: number; kids: Child[] }
        | { t: "free"; w: number; h: number; kids: Child[] }
      ));

export type Child = Container | Leaf;

export type Edge = Timed & {
  from: string;
  to: string;
  label?: string;
  kind?: "arrow" | "line";
  curve?: boolean;
  motion?: MotionField;
};

export type LayoutScene = { title?: string; root: Container; edges?: Edge[] };

export type IconName =
  | "database"
  | "browser"
  | "server"
  | "clock"
  | "lock"
  | "key"
  | "cache"
  | "cloud"
  | "user"
  | "file"
  | "network"
  | "gear";

export const ICON_NAMES: IconName[] = [
  "database",
  "browser",
  "server",
  "clock",
  "lock",
  "key",
  "cache",
  "cloud",
  "user",
  "file",
  "network",
  "gear",
];

type Cued = { cue?: string; id?: string };

export type BoardAction =
  | ({ op: "text"; text: string; at: Point; tone?: Tone; small?: boolean } & Cued)
  | ({ op: "stroke"; points: Point[]; tone?: Tone; arrow?: boolean; label?: string } & Cued)
  | ({
      op: "arrow";
      from: Point;
      to: Point;
      tone?: Tone;
      curve?: boolean;
      bend?: number;
      label?: string;
      labelAt?: Point;
    } & Cued)
  | ({
      op: "box";
      at: Point;
      w: number;
      h: number;
      label?: string;
      note?: string;
      tone?: Tone;
      icon?: IconName;
    } & Cued)
  | ({ op: "circle"; at: Point; r: number; label?: string; tone?: Tone } & Cued)
  | ({
      op: "icon";
      name: IconName;
      at: Point;
      size?: number;
      label?: string;
      note?: string;
      tone?: Tone;
    } & Cued)
  | ({ op: "move"; target: string; to: Point } & Cued)
  | { op: "clear" };

export type MotionSimulationTrack = {
  label: string;
  object: "cart" | "ball" | "block";
  speed: number;
  acceleration: number;
};

export type ChangeSimulationTrack = { label: string; start: number; end: number };

export type BeatSimulation =
  | { kind: "motion"; seconds: number; tracks: MotionSimulationTrack[] }
  | { kind: "change"; unit: string; tracks: ChangeSimulationTrack[] }
  | { kind: "transfer"; label: string; stops: string[] };

export const MAX_SIMULATION_AMOUNT = 1e9;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const isFiniteNumber = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);
const isSimulationLabel = (value: unknown, max: number) =>
  typeof value === "string" && value.trim().length > 0 && value.length <= max;

export function isBeatSimulation(value: unknown): value is BeatSimulation {
  if (!isRecord(value)) return false;

  if (value.kind === "motion") {
    if (!isFiniteNumber(value.seconds) || value.seconds < 0.1 || value.seconds > 60) return false;
    const seconds = value.seconds;
    if (!Array.isArray(value.tracks) || value.tracks.length < 1 || value.tracks.length > 2) return false;
    const tracks = Array.from(value.tracks);
    const valid = tracks.every((track): track is MotionSimulationTrack => {
      if (!isRecord(track) || !isSimulationLabel(track.label, 16)) return false;
      if (track.object !== "cart" && track.object !== "ball" && track.object !== "block") return false;
      if (!isFiniteNumber(track.speed) || track.speed < 0 || track.speed > MAX_SIMULATION_AMOUNT) return false;
      if (!isFiniteNumber(track.acceleration) || track.acceleration < 0 || track.acceleration > MAX_SIMULATION_AMOUNT) return false;
      const distance = track.speed * seconds + 0.5 * track.acceleration * seconds * seconds;
      const speed = track.speed + track.acceleration * seconds;
      return Number.isFinite(distance) && Number.isFinite(speed);
    });
    return valid && tracks.some((track) => track.speed > 0 || track.acceleration > 0);
  }

  if (value.kind === "change") {
    if (!isSimulationLabel(value.unit, 8)) return false;
    if (!Array.isArray(value.tracks) || value.tracks.length < 1 || value.tracks.length > 2) return false;
    const tracks = Array.from(value.tracks);
    const valid = tracks.every(
      (track): track is ChangeSimulationTrack =>
        isRecord(track) &&
        isSimulationLabel(track.label, 16) &&
        isFiniteNumber(track.start) &&
        track.start >= 0 &&
        track.start <= MAX_SIMULATION_AMOUNT &&
        isFiniteNumber(track.end) &&
        track.end >= 0 &&
        track.end <= MAX_SIMULATION_AMOUNT,
    );
    return valid && tracks.some((track) => track.start !== track.end);
  }

  if (value.kind === "transfer") {
    const stops = value.stops;
    return (
      isSimulationLabel(value.label, 16) &&
      Array.isArray(stops) &&
      stops.length >= 2 &&
      stops.length <= 4 &&
      Array.from(stops).every((stop) => isSimulationLabel(stop, 16)) &&
      stops.every((stop, index) => index === 0 || stop.trim() !== stops[index - 1].trim())
    );
  }

  return false;
}

export type Beat = {
  say: string;
  write: BoardAction[];
  focus?: string[];
  simulation?: BeatSimulation;
  hold?: number;
  audio?: string;
};

export type BoardScene = { title?: string; beats: Beat[] };

export type PatternName =
  | "flow"
  | "compare"
  | "cycle"
  | "trace"
  | "transform"
  | "cause"
  | "plot"
  | "hierarchy"
  | "timeline"
  | "build"
  | "state"
  | "network"
  | "quadrant"
  | "steps";

export const PATTERN_NAMES: PatternName[] = [
  "flow",
  "compare",
  "cycle",
  "trace",
  "transform",
  "cause",
  "plot",
  "hierarchy",
  "timeline",
  "build",
  "state",
  "network",
  "quadrant",
  "steps",
];

export type PatternVariant =
  | "horizontal"
  | "vertical"
  | "snake"
  | "split"
  | "table"
  | "ring"
  | "loop"
  | "array"
  | "stack"
  | "matrix"
  | "side"
  | "stacked"
  | "chain"
  | "fan"
  | "bars"
  | "line"
  | "horizontalBars"
  | "tree"
  | "columns"
  | "pyramid";

export type PatternItem = {
  id: string;
  label: string;
  tone?: Tone;
  note?: string;
  icon?: IconName;
};

export type PatternTreeItem = PatternItem & { children?: PatternTreeItem[] };

export type PatternSide = { title?: string; items: PatternItem[] };

export type PatternTransition = {
  id: string;
  from: string;
  to: string;
  label?: string;
};

export type QuadrantItem = PatternItem & { x: number; y: number };

export type PatternData =
  | { items: PatternItem[] }
  | { left: Required<PatternSide>; right: Required<PatternSide> }
  | { items: PatternItem[]; pointerLabel?: string }
  | { before: PatternSide; after: PatternSide; label?: string }
  | { trigger: PatternItem; mechanism: PatternItem[]; effect: PatternItem }
  | {
      kind?: "bars" | "line";
      values: { label: string; value: number }[];
      yLabel?: string;
      threshold?: number;
      thresholdLabel?: string;
    }
  | { root: PatternTreeItem }
  | { events: PatternItem[] }
  | { layers: PatternItem[] }
  | { states: PatternItem[]; transitions: PatternTransition[] }
  | { nodes: PatternItem[]; edges: PatternTransition[] }
  | {
      xLabel: string;
      yLabel: string;
      items: QuadrantItem[];
      quadrants?: [string, string, string, string];
    }
  | { steps: PatternItem[] };

export type PatternBeat = {
  say: string;
  reveal?: string[];
  focus?: string[];
  simulation?: BeatSimulation;
  hold?: number;
  audio?: string;
};

export type PatternScene = {
  title: string;
  pattern: PatternName;
  variant?: PatternVariant;
  data: PatternData;
  beats: PatternBeat[];
};

/** A lesson scene is a legacy layout tree, a raw board script, or a semantic concept pattern. */
export type Scene = LayoutScene | BoardScene | PatternScene;

export const isPatternScene = (scene: Scene): scene is PatternScene =>
  "pattern" in scene && typeof scene.pattern === "string";

export const hasBeats = (scene: Scene): scene is BoardScene | PatternScene =>
  "beats" in scene && Array.isArray(scene.beats);

/** A tiny two-beat board that writes a prompt title and label, used as a visual header before recall. */
export function promptScene(title: string, label: string): BoardScene {
  const write = (value: string, y: number, small = false): BoardAction => ({
    op: "text",
    text: value,
    at: [260 - value.length * (small ? 3.48 : 4.64), y],
    ...(small ? { small: true } : { tone: 1 }),
  });
  return {
    title,
    beats: [
      { say: title, write: [write(title, 148)] },
      { say: label, write: [write(label, 190, true)] },
    ],
  };
}

export type TextMeasure = (text: string, size: number) => number;

/** Width of a 12px sans label when no canvas is available, for tests and server-side checks. */
export const estimateText: TextMeasure = (text, size) => text.length * size * 0.55;

export const STEP_SECONDS = 0.7;
export const MOTION_DUR = { along: 2, swap: 0.42, draw: 1.2, grow: 0.8 } as const;

export const motionsOf = (field?: MotionField): Motion[] =>
  field === undefined ? [] : Array.isArray(field) ? field : [field];

export const motionDur = (m: Motion): number => {
  if (m.kind === "pulse") return m.dur ?? 0;
  return m.dur ?? MOTION_DUR[m.kind];
};

/** Rank of each distinct step value in ascending order, so steps 0/1 or 3/4 reveal one after another. */
export const stepRanks = (steps: (number | undefined)[]): Map<number, number> => {
  const distinct = [...new Set(steps.filter((s): s is number => s !== undefined))].sort((a, b) => a - b);
  return new Map(distinct.map((s, rank) => [s, rank]));
};

/** Seconds from the start of the scene until the step at `rank` is revealed. Unstepped elements start at 0. */
export const revealTime = (rank: number): number => Math.max(0, rank) * STEP_SECONDS;

export const motionStart = (rank: number, m: Motion): number => revealTime(rank) + (m.at ?? 0);

/** Seconds until a motion reaches its held state, or Infinity when it repeats or beats forever. */
export const motionEnd = (rank: number, m: Motion): number => {
  const start = motionStart(rank, m);
  if (m.kind === "pulse") return m.dur === undefined ? Infinity : start + m.dur;
  if (m.kind === "swap") return start + motionDur(m);
  if (m.loop) return Infinity;
  return start + motionDur(m);
};

const FONT = 12;
const SMALL = 10;
const NODE_H = 34;
const DOT = 10;
const PAD = 14;
const MIN_W = 120;
const MIN_H = 80;

export type Box = {
  x: number;
  y: number;
  w: number;
  h: number;
  shape?: "box" | "pill" | "circle";
};

export type PlacedLeaf = { leaf: Leaf; x: number; y: number; w: number; h: number; step?: number };

export type PlacedEdge = {
  from: string;
  to: string;
  d: string;
  label?: string;
  labelAt?: Point;
  marker: boolean;
  step?: number;
  motion?: MotionField;
};

export type Pad = { top: number; right: number; bottom: number; left: number };

export type Placed = {
  width: number;
  height: number;
  /** Room around the root so edge curves and labels stay on the canvas. */
  pad: Pad;
  leaves: PlacedLeaf[];
  boxes: Record<string, Box>;
  edges: PlacedEdge[];
};

type Size = { w: number; h: number };

const isLeaf = (n: Child): n is Leaf =>
  n.t === "node" || n.t === "text" || n.t === "dot" || n.t === "chart" || n.t === "shape";

function bounds(points: readonly Point[]) {
  if (!points.length) return { x: 0, y: 0, w: 0, h: 0 };
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

/** Top-left corner of a line or polygon in its own coordinates; the drawing subtracts it from the placed box. */
export function shapeOrigin(n: ShapeLeaf): Point {
  if (n.shape === "polygon") return [bounds(n.points).x, bounds(n.points).y];
  if (n.shape === "line") return [Math.min(n.at[0], n.to[0]), Math.min(n.at[1], n.to[1])];
  return [0, 0];
}

function shapeSize(n: ShapeLeaf): Size {
  switch (n.shape) {
    case "polygon":
      return bounds(n.points);
    case "line":
      return bounds([n.at, n.to]);
    case "circle":
      return { w: n.r * 2, h: n.r * 2 };
    case "ellipse":
      return { w: n.rx * 2, h: n.ry * 2 };
    case "rect":
      return { w: n.w, h: n.h };
    default:
      return { w: 0, h: 0 };
  }
}

function sizeOf(n: Child, measure: TextMeasure, cache: Map<Child, Size>): Size {
  const hit = cache.get(n);
  if (hit) return hit;

  let s: Size;
  if (n.t === "node") {
    const w = Math.max(62, measure(n.label, FONT) + 26);
    s = { w, h: n.shape === "circle" ? w : NODE_H };
  }
  else if (n.t === "text") s = { w: measure(n.text, n.small ? SMALL : FONT), h: n.small ? 12 : 14 };
  else if (n.t === "dot") s = { w: DOT, h: DOT };
  else if (n.t === "chart") s = { w: n.w, h: n.h };
  else if (n.t === "shape") s = shapeSize(n);
  else s = containerSize(n, measure, cache);

  cache.set(n, s);
  return s;
}

function containerSize(n: Container, measure: TextMeasure, cache: Map<Child, Size>): Size {
  if (n.t === "tree") {
    const nodeSize = sizeOf(n.node, measure, cache);
    const kidSizes = (n.kids ?? []).map((kid) => sizeOf(kid, measure, cache));
    const gap = n.gap ?? 26;
    const row = kidSizes.reduce((sum, s) => sum + s.w, 0) + gap * Math.max(0, kidSizes.length - 1);
    return {
      w: Math.max(nodeSize.w, row),
      h: nodeSize.h + (kidSizes.length ? (n.level ?? 40) + Math.max(...kidSizes.map((s) => s.h)) : 0),
    };
  }

  const sizes = n.kids.map((kid) => sizeOf(kid, measure, cache));
  const total = (pick: (s: Size) => number) => sizes.reduce((sum, s) => sum + pick(s), 0);
  const most = (pick: (s: Size) => number) => Math.max(0, ...sizes.map(pick));
  const spans = (gap: number) => gap * Math.max(0, sizes.length - 1);

  switch (n.t) {
    case "row":
      return { w: total((s) => s.w) + spans(n.gap ?? 22), h: most((s) => s.h) };
    case "column":
      return { w: most((s) => s.w), h: total((s) => s.h) + spans(n.gap ?? 14) };
    case "grid": {
      const cols = n.cols ?? 2;
      const gap = n.gap ?? 14;
      const rows = Math.ceil(sizes.length / cols);
      return {
        w: cols * most((s) => s.w) + gap * Math.max(0, cols - 1),
        h: rows * most((s) => s.h) + gap * Math.max(0, rows - 1),
      };
    }
    case "ring": {
      const r = n.r ?? 92;
      return { w: 2 * (r + most((s) => s.w) / 2), h: 2 * (r + most((s) => s.h) / 2) };
    }
    case "overlay":
      return { w: most((s) => s.w), h: most((s) => s.h) };
    default:
      return { w: n.w, h: n.h };
  }
}

function place(
  n: Child,
  x: number,
  y: number,
  out: Placed,
  measure: TextMeasure,
  cache: Map<Child, Size>,
  inherited?: number,
) {
  const s = sizeOf(n, measure, cache);
  const step = n.step ?? inherited;

  if (isLeaf(n)) {
    out.leaves.push({ leaf: n, x, y, w: s.w, h: s.h, step });
    if (n.t === "node") out.boxes[n.id] = { x, y, w: s.w, h: s.h, shape: n.shape ?? "box" };
    if (n.t === "dot") out.boxes[n.id] = { x, y, w: s.w, h: s.h, shape: "circle" };
    return;
  }

  if (n.t === "tree") {
    const nodeSize = sizeOf(n.node, measure, cache);
    const kids = n.kids ?? [];
    const kidSizes = kids.map((kid) => sizeOf(kid, measure, cache));
    const gap = n.gap ?? 26;
    const level = n.level ?? 40;
    const row = kidSizes.reduce((sum, ks) => sum + ks.w, 0) + gap * Math.max(0, kidSizes.length - 1);

    place(n.node, x + (s.w - nodeSize.w) / 2, y, out, measure, cache, step);
    let cx = x + (s.w - row) / 2;
    kids.forEach((kid, i) => {
      place(kid, cx, y + nodeSize.h + level, out, measure, cache, step);
      cx += kidSizes[i].w + gap;
    });
    return;
  }

  const kids = n.kids;
  switch (n.t) {
    case "row": {
      const gap = n.gap ?? 22;
      let cx = x;
      for (const kid of kids) {
        const ks = sizeOf(kid, measure, cache);
        place(kid, cx, y + (s.h - ks.h) / 2, out, measure, cache, step);
        cx += ks.w + gap;
      }
      break;
    }
    case "column": {
      const gap = n.gap ?? 14;
      let cy = y;
      for (const kid of kids) {
        const ks = sizeOf(kid, measure, cache);
        place(kid, x + (s.w - ks.w) / 2, cy, out, measure, cache, step);
        cy += ks.h + gap;
      }
      break;
    }
    case "grid": {
      const cols = n.cols ?? 2;
      const gap = n.gap ?? 14;
      const cw = Math.max(0, ...kids.map((kid) => sizeOf(kid, measure, cache).w));
      const ch = Math.max(0, ...kids.map((kid) => sizeOf(kid, measure, cache).h));
      kids.forEach((kid, i) => {
        const ks = sizeOf(kid, measure, cache);
        const col = i % cols;
        const row = Math.floor(i / cols);
        place(
          kid,
          x + col * (cw + gap) + (cw - ks.w) / 2,
          y + row * (ch + gap) + (ch - ks.h) / 2,
          out,
          measure,
          cache,
          step,
        );
      });
      break;
    }
    case "ring": {
      const r = n.r ?? 92;
      const cx = x + s.w / 2;
      const cy = y + s.h / 2;
      kids.forEach((kid, i) => {
        const ks = sizeOf(kid, measure, cache);
        const angle = -Math.PI / 2 + (i * 2 * Math.PI) / kids.length;
        place(
          kid,
          cx + r * Math.cos(angle) - ks.w / 2,
          cy + r * Math.sin(angle) - ks.h / 2,
          out,
          measure,
          cache,
          step,
        );
      });
      break;
    }
    case "overlay": {
      for (const kid of kids) {
        const ks = sizeOf(kid, measure, cache);
        place(kid, x + (s.w - ks.w) / 2, y + (s.h - ks.h) / 2, out, measure, cache, step);
      }
      break;
    }
    case "free": {
      for (const kid of kids) {
        const ks = sizeOf(kid, measure, cache);
        // Lines and polygons are drawn in the container's own coordinates, so their box sits where their points are.
        if (kid.t === "shape" && (kid.shape === "line" || kid.shape === "polygon")) {
          const [ox, oy] = shapeOrigin(kid);
          place(kid, x + ox, y + oy, out, measure, cache, step);
          continue;
        }
        // Everything else, nodes and dots included, is centred on its `at`.
        const at = "at" in kid && kid.at ? kid.at : ([0, 0] as const);
        place(kid, x + at[0] - ks.w / 2, y + at[1] - ks.h / 2, out, measure, cache, step);
      }
      break;
    }
  }
}

function boundary(box: Box, toward: { x: number; y: number }) {
  const cx = box.x + box.w / 2;
  const cy = box.y + box.h / 2;
  const dx = toward.x - cx;
  const dy = toward.y - cy;

  if (box.shape === "circle") {
    const r = box.w / 2;
    const len = Math.hypot(dx, dy) || 1;
    return { x: cx + (dx / len) * r, y: cy + (dy / len) * r };
  }

  const scale = Math.min((box.w / 2) / Math.abs(dx || 1e-6), (box.h / 2) / Math.abs(dy || 1e-6));
  return { x: cx + dx * scale, y: cy + dy * scale };
}

/** Centre of the box `t` of the way from one box's centre to the other's, for motion with no edge to ride. */
export function between(a: Box, b: Box, t: number): Point {
  const ax = a.x + a.w / 2;
  const ay = a.y + a.h / 2;
  return [ax + (b.x + b.w / 2 - ax) * t, ay + (b.y + b.h / 2 - ay) * t];
}

/** Routes every edge and reports each point a route or label uses, so layout can size the canvas around them. */
function routeEdges(scene: LayoutScene, out: Placed, measure: TextMeasure) {
  const mid = { x: out.width / 2, y: out.height / 2 };
  const routed: PlacedEdge[] = [];
  const points: Point[] = [];
  const push = (edge: PlacedEdge, ...used: Point[]) => {
    routed.push(edge);
    points.push(...used);
    if (edge.label && edge.labelAt) {
      const [lx, ly] = edge.labelAt;
      const half = measure(edge.label, SMALL) / 2;
      points.push([lx - half, ly - 7], [lx + half, ly + 7]);
    }
  };

  for (const edge of scene.edges ?? []) {
    const a = out.boxes[edge.from];
    const b = out.boxes[edge.to];
    if (!a || !b) continue;

    const marker = edge.kind !== "line";
    const base = {
      from: edge.from,
      to: edge.to,
      marker,
      label: edge.label,
      step: edge.step,
      ...(edge.motion !== undefined ? { motion: edge.motion } : {}),
    };

    if (edge.from === edge.to) {
      const cx = a.x + a.w / 2;
      const top = a.y;
      push(
        {
          ...base,
          d: `M ${cx - 12} ${top} C ${cx - 34} ${top - 34}, ${cx + 34} ${top - 34}, ${cx + 12} ${top}`,
          labelAt: [cx, top - 34],
        },
        [cx - 12, top],
        [cx - 34, top - 34],
        [cx + 34, top - 34],
        [cx + 12, top],
      );
      continue;
    }

    const ca = { x: a.x + a.w / 2, y: a.y + a.h / 2 };
    const cb = { x: b.x + b.w / 2, y: b.y + b.h / 2 };

    // Side by side, with the room between them and anything standing in the way.
    const left = a.x <= b.x ? a : b;
    const right = a.x <= b.x ? b : a;
    const room = right.x - (left.x + left.w);
    const row = Math.abs(cb.y - ca.y) < 4;
    const through =
      row &&
      Object.values(out.boxes).some(
        (box) => box !== a && box !== b && box.x > left.x + left.w - 1 && box.x + box.w < right.x + 1,
      );

    // A backward arrow, or one through a box between its ends, would cut through everything in between,
    // so it drops below the row. A descending edge may still head left: its straight line runs down the
    // gap between two levels, as a tree's parent-to-left-child arrow does.
    const descending = b.y >= a.y + a.h - 4;
    if (!descending && (cb.x < ca.x - 4 || through)) {
      const dip = Math.max(a.y + a.h, b.y + b.h) + 34;
      const sx = ca.x;
      const sy = a.y + a.h;
      const tx = cb.x;
      const ty = b.y + b.h;
      push(
        {
          ...base,
          d: `M ${sx} ${sy} C ${sx} ${dip}, ${tx} ${dip}, ${tx} ${ty}`,
          labelAt: [(sx + tx) / 2, dip - 8],
        },
        [sx, sy],
        [sx, dip],
        [tx, dip],
        [tx, ty],
      );
      continue;
    }

    const p1 = boundary(a, cb);
    const p2 = boundary(b, ca);

    if (edge.curve) {
      const mx = (p1.x + p2.x) / 2;
      const my = (p1.y + p2.y) / 2;
      const vx = mx - mid.x;
      const vy = my - mid.y;
      const len = Math.hypot(vx, vy) || 1;
      const ctrl: Point = [mx + (vx / len) * 38, my + (vy / len) * 38];
      push(
        { ...base, d: `M ${p1.x} ${p1.y} Q ${ctrl[0]} ${ctrl[1]} ${p2.x} ${p2.y}`, labelAt: ctrl },
        [p1.x, p1.y],
        ctrl,
        [p2.x, p2.y],
      );
      continue;
    }

    const dx = p2.x - p1.x;
    const dy = p2.y - p1.y;
    const len = Math.hypot(dx, dy) || 1;
    // A label with no room between the two boxes goes under the row, where it has the width of the figure.
    const crowded = row && edge.label !== undefined && measure(edge.label, SMALL) > room;
    push(
      {
        ...base,
        d: `M ${p1.x} ${p1.y} L ${p2.x} ${p2.y}`,
        labelAt: crowded
          ? [(p1.x + p2.x) / 2, Math.max(a.y + a.h, b.y + b.h) + 14]
          : [
              (p1.x + p2.x) / 2 - (dy / len) * 11,
              (p1.y + p2.y) / 2 + (dx / len) * 11,
            ],
      },
      [p1.x, p1.y],
      [p2.x, p2.y],
    );
  }

  return { edges: routed, points };
}

/** The arrows a tree draws for itself, parent to each child, so a model only lists the extra ones. */
function treeEdges(root: Child, out: Edge[]) {
  const walk = (n: Child, inherited?: number) => {
    if (n.t === "tree") {
      const step = n.step ?? inherited;
      for (const kid of n.kids ?? []) {
        const kidNode = kid.t === "tree" ? kid.node : kid;
        out.push({ from: n.node.id, to: kidNode.id, step: kidNode.step ?? kid.step ?? step });
        walk(kid, step);
      }
      return;
    }
    if (!isLeaf(n)) for (const kid of n.kids) walk(kid, n.step ?? inherited);
  };
  walk(root);
}

export function layout(scene: LayoutScene, measure: TextMeasure = estimateText): Placed {
  const cache = new Map<Child, Size>();
  const pad: Pad = { top: PAD, right: PAD, bottom: PAD, left: PAD };
  const out: Placed = { width: 0, height: 0, pad, leaves: [], boxes: {}, edges: [] };
  const size = sizeOf(scene.root, measure, cache);
  out.width = size.w;
  out.height = size.h;
  place(scene.root, 0, 0, out, measure, cache);

  const edges = [...(scene.edges ?? [])];
  const listed = new Set(edges.map((edge) => `${edge.from}\0${edge.to}`));
  const drawn: Edge[] = [];
  treeEdges(scene.root, drawn);
  for (const edge of drawn) {
    if (!listed.has(`${edge.from}\0${edge.to}`)) edges.push(edge);
  }

  const { edges: routed, points } = routeEdges({ ...scene, edges }, out, measure);
  out.edges = routed;

  for (const [px, py] of points) {
    pad.left = Math.max(pad.left, -px);
    pad.top = Math.max(pad.top, -py);
    pad.right = Math.max(pad.right, px - out.width);
    pad.bottom = Math.max(pad.bottom, py - out.height);
  }

  // A tiny figure still gets a readable canvas; the spare room is split so the content stays centred.
  const spareW = Math.max(0, MIN_W - (out.width + pad.left + pad.right)) / 2;
  const spareH = Math.max(0, MIN_H - (out.height + pad.top + pad.bottom)) / 2;
  pad.left += spareW;
  pad.right += spareW;
  pad.top += spareH;
  pad.bottom += spareH;
  return out;
}
