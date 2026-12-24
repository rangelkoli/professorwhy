import type { Viewport } from "@xyflow/react";

import type { Rect } from "@/lib/layout";

import type { Board, Screen } from "./board";

const MARGIN = 24;
// The strip at the top of the board kept clear for the learner toolbar.
const TOP = 48;
// Below this the board text is too small to read, so narrow screens pan instead of fitting everything.
const READABLE_ZOOM = 0.55;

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
  const fitZoom = Math.min(viewport(board).zoom, maxZoom);
  if (w < 640 && fitZoom < READABLE_ZOOM) {
    void board.flow?.setViewport(
      { x: MARGIN - bounds.x * READABLE_ZOOM, y: TOP + MARGIN - bounds.y * READABLE_ZOOM, zoom: READABLE_ZOOM },
      { duration: 250 },
    );
    return true;
  }
  setCenter(board, { x: bounds.x + bounds.w / 2, y: bounds.y + bounds.h / 2 }, fitZoom);
  return true;
}

export function fitPage(board: Board, page: Rect) {
  const { w, h, bottom } = board.screen;
  const fit = Math.min((w - 2 * MARGIN) / page.w, (h - TOP - bottom - MARGIN) / page.h);
  if (!(fit > 0)) return;
  const zoom = w < 640 ? Math.max(fit, READABLE_ZOOM) : fit;
  setCenter(board, { x: page.x + page.w / 2, y: page.y + page.h / 2 }, zoom, false);
}

/** Fits the board's actual content; on narrow screens it keeps text readable and anchors top-left. */
export function fitContent(board: Board, page: Rect) {
  if (!board.nodes.length) return fitPage(board, page);
  const rects = board.nodes.map((node) => board.bounds(node));
  const left = Math.min(...rects.map((r) => r.x));
  const top = Math.min(...rects.map((r) => r.y));
  const right = Math.max(...rects.map((r) => r.x + r.w));
  const bottom = Math.max(...rects.map((r) => r.y + r.h));
  const bounds = { x: left, y: top, w: right - left, h: bottom - top };
  const { w, h, bottom: dock } = board.screen;
  const fit = Math.min((w - 2 * MARGIN) / bounds.w, (h - TOP - dock - MARGIN) / bounds.h);
  if (!(fit > 0)) return;
  const zoom = w < 640 ? Math.max(fit, READABLE_ZOOM) : fit;
  if (zoom > fit) {
    void board.flow?.setViewport({ x: MARGIN - bounds.x * zoom, y: TOP + MARGIN - bounds.y * zoom, zoom }, { duration: 0 });
    return;
  }
  setCenter(board, { x: bounds.x + bounds.w / 2, y: bounds.y + bounds.h / 2 }, zoom, false);
}

/** Moves the world point that was centered on `previous` to the center of `board.screen`. */
export function preserveViewportCenter(board: Board, previous: Screen) {
  const { x, y, zoom } = viewport(board);
  const screen = center(previous);
  setCenter(board, { x: (screen.x - x) / zoom, y: (screen.y - y) / zoom });
}
