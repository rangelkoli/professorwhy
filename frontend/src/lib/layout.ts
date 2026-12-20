/** World-space geometry for the live whiteboard. The camera can move beyond the initial view. */
export type Rect = { x: number; y: number; w: number; h: number };

export const PAGE: Rect = { x: 0, y: 0, w: 1200, h: 700 };

// Edges may touch (array cells sit flush); only a real overlap counts.
const TOLERANCE = 2;
// A shape that had to move keeps this much air from its new neighbors.
const GAP = 12;

export function overlaps(a: Rect, b: Rect): boolean {
  const x = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const y = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return x > TOLERANCE && y > TOLERANCE;
}

/**
 * Keeps the requested spot when it clears `mustClear`, otherwise it finds the nearest clear spot
 * along the four axes. The board has no world-space edges.
 */
export function place(box: Rect, obstacles: Rect[], mustClear: Rect[] = obstacles) {
  const want = { x: box.x, y: box.y };
  const clears = (rects: Rect[], x: number, y: number) => !rects.some((o) => overlaps({ x, y, w: box.w, h: box.h }, o));
  if (clears(mustClear, want.x, want.y)) return want;

  const padded = obstacles.map((o) => ({ x: o.x - GAP, y: o.y - GAP, w: o.w + 2 * GAP, h: o.h + 2 * GAP }));
  const free = (x: number, y: number) => clears(padded, x, y);

  const xs = new Set([want.x]);
  const ys = new Set([want.y]);
  for (const obstacle of padded) {
    xs.add(obstacle.x - box.w);
    xs.add(obstacle.x + obstacle.w);
    ys.add(obstacle.y - box.h);
    ys.add(obstacle.y + obstacle.h);
  }

  let best: { x: number; y: number } | null = null;
  let bestDistance = Infinity;
  for (const x of xs) {
    if (free(x, want.y)) {
      const distance = (x - want.x) ** 2;
      if (distance < bestDistance) [best, bestDistance] = [{ x, y: want.y }, distance];
    }
  }
  for (const y of ys) {
    if (free(want.x, y)) {
      const distance = (y - want.y) ** 2;
      if (distance < bestDistance) [best, bestDistance] = [{ x: want.x, y }, distance];
    }
  }
  return best ?? want;
}

/** A page-sized band around the drawing on each side, so the model can keep expanding the board. */
export function freeRegions(items: Rect[], page: Rect = PAGE): Rect[] {
  if (!items.length) return [page];
  const left = Math.min(...items.map((r) => r.x));
  const top = Math.min(...items.map((r) => r.y));
  const right = Math.max(...items.map((r) => r.x + r.w));
  const bottom = Math.max(...items.map((r) => r.y + r.h));
  const width = Math.max(right - left, page.w);
  const height = Math.max(bottom - top, page.h);
  return [
    { x: left - page.w, y: top, w: page.w, h: height },
    { x: right, y: top, w: page.w, h: height },
    { x: left, y: top - page.h, w: width, h: page.h },
    { x: left, y: bottom, w: width, h: page.h },
  ];
}

/**
 * What one tutor turn has drawn. A simulation is the turn's diagram, so the static shapes and
 * arrows drawn before it are superseded, and after it only small notes beside it are admitted.
 */
export type TurnDrawing = { diagram: string[]; flow: boolean; simulation: Rect | null };

export const NOTE_MAX_WIDTH = 380;

export const newTurn = (): TurnDrawing => ({ diagram: [], flow: false, simulation: null });

export function admitsShape(turn: TurnDrawing, box: Rect): boolean {
  return !turn.simulation || (box.w <= NOTE_MAX_WIDTH && !overlaps(box, turn.simulation));
}
