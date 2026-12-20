import type { Beat, BoardAction, Point } from "./scene.ts";

/** Board coordinate space. Matches the backend bounds. */
export const BOARD_W = 520;
export const BOARD_H = 360;

export const SPEAKING_RATE_WPS = 2.5;
export const MIN_BEAT_MS = 1200;
export const MAX_BEAT_MS = 20_000;

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

export const wordCount = (say: string) => say.trim().split(/\s+/).filter(Boolean).length;

/** Estimated seconds a beat's sentence takes to speak. */
export const speechMs = (say: string): number =>
  clamp((wordCount(say) / SPEAKING_RATE_WPS) * 1000, MIN_BEAT_MS, MAX_BEAT_MS);

/** Rough drawing time for one mark, so a busy beat is not written in a blink. */
export const actionCost = (action: BoardAction): number => {
  switch (action.op) {
    case "text":
      return 250 + 30 * action.text.length;
    case "stroke":
      return 200 + 90 * action.points.length;
    case "arrow":
      return 500;
    case "box":
      return 600;
    case "circle":
      return 550;
    case "icon":
      return 450;
    case "move":
      return 350;
    case "clear":
      return 250;
  }
};

export const complexityMs = (beat: Beat): number =>
  beat.write.reduce((sum, action) => sum + actionCost(action), 0);

/** The beat's writing window: its spoken length, bounded below by how much it draws. */
export const beatWriteMs = (beat: Beat): number =>
  clamp(Math.max(speechMs(beat.say), complexityMs(beat)), MIN_BEAT_MS, MAX_BEAT_MS);

export const MAX_HOLD_MS = 5000;

export const beatHoldMs = (beat: Beat): number =>
  clamp(Math.round((beat.hold ?? 0) * 1000), 0, MAX_HOLD_MS);

/** Total time a beat owns the board, including its end hold. */
export const beatDurationMs = (beat: Beat): number => beatWriteMs(beat) + beatHoldMs(beat);

export const easeOutCubic = (t: number): number => 1 - Math.pow(1 - clamp(t, 0, 1), 3);
export const easeInOutCubic = (t: number): number => {
  const x = clamp(t, 0, 1);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
};

export type ActionSpan = { start: number; end: number };

/** Each action's slice of the beat window, as fractions from 0 to 1, one after another. */
export const actionSpans = (beat: Beat, durationMs: number): ActionSpan[] => {
  const actions = beat.write;
  const n = actions.length;
  if (n === 0) return [];

  const lower = beat.say.toLowerCase();
  const anchors = actions.map((action) => {
    const cue = action.op === "clear" ? undefined : action.cue;
    if (!cue || !beat.say) return null;
    const index = lower.indexOf(cue.toLowerCase());
    return index >= 0 ? index / beat.say.length : null;
  });

  if (anchors.every((anchor) => anchor === null)) {
    const total = complexityMs(beat) || 1;
    const span = durationMs || 1;
    let at = 0;
    return actions.map((action) => {
      const start = at;
      at += (actionCost(action) / total) * span;
      return { start: start / span, end: at / span };
    });
  }

  const known: { index: number; at: number }[] = [{ index: 0, at: 0 }];
  anchors.forEach((anchor, index) => {
    if (anchor === null || index === 0) return;
    known.push({ index, at: clamp(anchor, known[known.length - 1].at, 1) });
  });
  known.push({ index: n, at: 1 });

  const edges = new Array<number>(n + 1).fill(0);
  edges[0] = 0;
  edges[n] = 1;
  for (let k = 0; k + 1 < known.length; k++) {
    const a = known[k];
    const b = known[k + 1];
    edges[a.index] = a.at;
    edges[b.index] = b.at;
    const costs = actions.slice(a.index, b.index).map(actionCost);
    const total = costs.reduce((sum, cost) => sum + cost, 0) || 1;
    let run = 0;
    for (let i = a.index; i < b.index; i++) {
      run += costs[i - a.index];
      edges[i + 1] = a.at + ((b.at - a.at) * run) / total;
    }
  }

  const minWidth = 1e-6;
  for (let i = 1; i < n; i++) {
    edges[i] = Math.min(1 - (n - i) * minWidth, Math.max(edges[i], edges[i - 1] + minWidth));
  }
  edges[0] = 0;
  edges[n] = 1;

  return actions.map((_, i) => ({ start: edges[i], end: edges[i + 1] }));
};

/** How far an action is drawn at `progress` through its own span. */
export const actionProgress = (span: ActionSpan, beatProgress: number): number => {
  if (beatProgress <= span.start) return 0;
  if (beatProgress >= span.end) return 1;
  return (beatProgress - span.start) / Math.max(1e-6, span.end - span.start);
};

/** Wait after audio ends until the writing window and hold have both finished. */
export const audioAdvanceMs = (writeMs: number, audioElapsedMs: number, holdMs: number): number =>
  Math.max(holdMs, Math.max(0, writeMs - audioElapsedMs));

export const pathPointAt = (points: readonly Point[], progress: number): Point | null => {
  if (points.length === 0) return null;
  if (points.length === 1) return points[0];

  const lengths = points.slice(1).map((point, index) => {
    const previous = points[index];
    return Math.hypot(point[0] - previous[0], point[1] - previous[1]);
  });
  const total = lengths.reduce((sum, length) => sum + length, 0);
  if (total === 0) return points[0];

  let remaining = Math.min(1, Math.max(0, progress)) * total;
  for (let i = 0; i < lengths.length; i++) {
    const length = lengths[i];
    if (remaining <= length || i === lengths.length - 1) {
      const t = length === 0 ? 0 : Math.min(1, remaining / length);
      const from = points[i];
      const to = points[i + 1];
      return [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t];
    }
    remaining -= length;
  }
  return points.at(-1) ?? null;
};

export type Shown = {
  action: Exclude<BoardAction, { op: "clear" | "move" }>;
  progress: number;
  key: string;
  dimmed: boolean;
  focused: boolean;
  fade?: number;
};

export type MoveShown = { key: string; target: string; dx: number; dy: number };
export type FocusFrame = { x: number; y: number; width: number; height: number; radius: number };

const anchorOf = (action: Exclude<BoardAction, { op: "clear" | "move" }>): Point | null => {
  switch (action.op) {
    case "box":
      return [action.at[0] + action.w / 2, action.at[1] + action.h / 2];
    case "circle":
    case "icon":
      return action.at;
    case "text":
      return action.at;
    default:
      return null;
  }
};

export function visibleMarks(
  beats: Beat[],
  beatIndex: number,
  beatProgress: number,
  reduced: boolean,
  durations: (number | null)[],
): Shown[] {
  const raw: {
    action: Exclude<BoardAction, { op: "clear" | "move" }>;
    progress: number;
    key: string;
    id?: string;
    focused: boolean;
    fade?: number;
  }[] = [];
  const current = beatIndex < beats.length ? beats[beatIndex] : undefined;
  const focus = new Set(current?.focus ?? []);

  for (let b = 0; b < beats.length && b <= beatIndex; b++) {
    const beat = beats[b];
    const done = b < beatIndex || beatIndex >= beats.length;
    const writeMs = durations[b] ?? beatWriteMs(beat);
    const spans = actionSpans(beat, writeMs);
    beat.write.forEach((action, i) => {
      const progress = done || reduced ? 1 : actionProgress(spans[i], beatProgress);
      if (action.op === "clear") {
        if (progress >= 1) raw.length = 0;
        else if (progress > 0) {
          for (const mark of raw) mark.fade = Math.min(mark.fade ?? 1, 1 - progress);
        }
        return;
      }
      if (action.op === "move") return;
      if (progress > 0) {
        const id = action.id;
        raw.push({
          action,
          progress,
          key: `${b}-${i}`,
          id,
          focused: focus.size > 0 && id !== undefined && focus.has(id),
        });
      }
    });
  }

  const hasMatch = focus.size > 0 && raw.some((mark) => mark.focused);
  return raw.map((mark) => ({
    ...mark,
    dimmed: focus.size > 0 && hasMatch && !mark.focused,
  }));
}

export function visibleMoves(
  beats: Beat[],
  beatIndex: number,
  beatProgress: number,
  reduced: boolean,
  durations: (number | null)[],
): MoveShown[] {
  const anchors = new Map<string, Point>();
  const positions = new Map<string, Point>();
  const offsets = new Map<string, { dx: number; dy: number }>();

  for (let b = 0; b < beats.length && b <= beatIndex; b++) {
    const beat = beats[b];
    const done = b < beatIndex || beatIndex >= beats.length;
    const writeMs = durations[b] ?? beatWriteMs(beat);
    const spans = actionSpans(beat, writeMs);
    beat.write.forEach((action, i) => {
      const progress = done || reduced ? 1 : actionProgress(spans[i], beatProgress);
      if (action.op === "clear") {
        if (progress >= 1) {
          anchors.clear();
          positions.clear();
          offsets.clear();
        }
        return;
      }
      if (action.op === "move") {
        const anchor = anchors.get(action.target);
        if (!anchor) return;
        const start = positions.get(action.target) ?? anchor;
        positions.set(action.target, start);
        if (progress <= 0) return;
        const eased = easeInOutCubic(progress);
        const next: Point = [
          start[0] + (action.to[0] - start[0]) * eased,
          start[1] + (action.to[1] - start[1]) * eased,
        ];
        if (progress >= 1) positions.set(action.target, action.to);
        offsets.set(action.target, { dx: next[0] - anchor[0], dy: next[1] - anchor[1] });
        return;
      }
      if (!action.id) return;
      const anchor = anchorOf(action);
      if (anchor && !anchors.has(action.id)) anchors.set(action.id, anchor);
    });
  }
  return [...offsets.entries()].map(([target, offset]) => ({
    key: `move-${target}`,
    target,
    ...offset,
  }));
}

const focusTarget = (beat: Beat): string | null => {
  const focus = new Set(beat.focus ?? []);
  for (let i = beat.write.length - 1; i >= 0; i--) {
    const action = beat.write[i];
    if (action.op === "clear") continue;
    const id = action.op === "move" ? null : action.id;
    if (id && focus.has(id)) return id;
  }
  return (beat.focus ?? []).find((id) => id !== "pointer:label") ?? null;
};

const focusFrameFor = (action: Exclude<BoardAction, { op: "clear" | "move" }>): FocusFrame | null => {
  switch (action.op) {
    case "box":
      return { x: action.at[0] - 8, y: action.at[1] - 8, width: action.w + 16, height: action.h + 16, radius: 13 };
    case "circle":
      return {
        x: action.at[0] - action.r - 8,
        y: action.at[1] - action.r - 8,
        width: action.r * 2 + 16,
        height: action.r * 2 + 16,
        radius: action.r + 8,
      };
    case "icon": {
      const size = action.size ?? 28;
      return {
        x: action.at[0] - size / 2 - 9,
        y: action.at[1] - size / 2 - 9,
        width: size + 18,
        height: size + 18,
        radius: 12,
      };
    }
    case "text": {
      const size = action.small ? 12 : 16;
      return {
        x: action.at[0] - 7,
        y: action.at[1] - 6,
        width: Math.max(24, action.text.length * size * 0.58 + 14),
        height: size + 12,
        radius: 10,
      };
    }
    default:
      return null;
  }
};

export function visibleFocusFrame(
  beats: Beat[],
  beatIndex: number,
  beatProgress: number,
  reduced: boolean,
  durations: (number | null)[],
): FocusFrame | null {
  if (reduced || beatIndex <= 0 || beatIndex >= beats.length) return null;

  const fromId = focusTarget(beats[beatIndex - 1]);
  const toId = focusTarget(beats[beatIndex]);
  if (!fromId || !toId || fromId === toId) return null;
  const moves = visibleMoves(beats, beatIndex, beatProgress, false, durations);

  const frameFor = (id: string): FocusFrame | null => {
    let action: Exclude<BoardAction, { op: "clear" | "move" }> | undefined;
    for (let b = 0; b <= beatIndex; b++) {
      for (const candidate of beats[b].write) {
        if (candidate.op === "clear") {
          action = undefined;
        } else if (candidate.op !== "move" && candidate.id === id && anchorOf(candidate)) {
          action = candidate;
        }
      }
    }
    const frame = action ? focusFrameFor(action) : null;
    if (!frame) return null;
    const move = moves.find((item) => item.target === id);
    return move ? { ...frame, x: frame.x + move.dx, y: frame.y + move.dy } : frame;
  };

  const from = frameFor(fromId);
  const to = frameFor(toId);
  if (!from || !to) return null;

  const progress = easeInOutCubic(beatProgress);
  return {
    x: from.x + (to.x - from.x) * progress,
    y: from.y + (to.y - from.y) * progress,
    width: from.width + (to.width - from.width) * progress,
    height: from.height + (to.height - from.height) * progress,
    radius: from.radius + (to.radius - from.radius) * progress,
  };
}
