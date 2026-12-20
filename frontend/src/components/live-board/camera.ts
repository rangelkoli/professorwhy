import type { Viewport } from "@xyflow/react";

import type { Rect } from "@/lib/layout";

import type { Board, Screen } from "./board";

const MARGIN = 24;
// The strip at the top of the board kept clear for the learner toolbar.
const TOP = 48;

type Point = { x: number; y: number };

const viewport = (board: Board): Viewport => board.flow?.getViewport() ?? { x: 0, y: 0, zoom: 1 };

/** Screen point at the middle of the usable area: below the top strip, above the dock. */
function center(screen: Screen): Point {
  return { x: screen.w / 2, y: (TOP + screen.h - screen.bottom) / 2 };
}

function setCenter(board: Board, target: Point, zoom = viewport(board).zoom, animate = true) {
  const screen = center(board.screen);
  void board.flow?.setViewport(
    { x: screen.x - target.x * zoom, y: screen.y - target.y * zoom, zoom },
    animate ? { duration: 250 } : undefined,
  );
}

/** The world rect visible in the usable area, inset by half a margin. */
export function viewportBounds(board: Board): Rect {
  const { x, y, zoom } = viewport(board);
  const { w, h, bottom } = board.screen;
  return {
    x: (MARGIN / 2 - x) / zoom,
    y: (TOP + MARGIN / 2 - y) / zoom,
    w: Math.max(0, w - MARGIN) / zoom,
    h: Math.max(0, h - TOP - bottom - MARGIN) / zoom,
  };
}

export function panTo(board: Board, target: Point) {
  setCenter(board, target);
}

/** Centers `bounds` (zooming out only if it would not fit) unless it is already fully visible. */
export function followIfOutside(board: Board, bounds: Rect) {
  const visible = viewportBounds(board);
  const inside =
    bounds.x >= visible.x &&
    bounds.y >= visible.y &&
    bounds.x + bounds.w <= visible.x + visible.w &&
    bounds.y + bounds.h <= visible.y + visible.h;
  if (inside) return false;
  const { w, h, bottom } = board.screen;
  const maxZoom = Math.min(
    Math.max(1, w - MARGIN) / Math.max(1, bounds.w),
    Math.max(1, h - TOP - bottom - MARGIN) / Math.max(1, bounds.h),
  );
  setCenter(board, { x: bounds.x + bounds.w / 2, y: bounds.y + bounds.h / 2 }, Math.min(viewport(board).zoom, maxZoom));
  return true;
}

export function fitPage(board: Board, page: Rect) {
  const { w, h, bottom } = board.screen;
  const zoom = Math.min((w - 2 * MARGIN) / page.w, (h - TOP - bottom - MARGIN) / page.h);
  if (!(zoom > 0)) return;
  setCenter(board, { x: page.x + page.w / 2, y: page.y + page.h / 2 }, zoom, false);
}

/** Moves the world point that was centered on `previous` to the center of `board.screen`. */
export function preserveViewportCenter(board: Board, previous: Screen) {
  const { x, y, zoom } = viewport(board);
  const screen = center(previous);
  setCenter(board, { x: (screen.x - x) / zoom, y: (screen.y - y) / zoom });
}
