import type { Editor } from "tldraw";

import type { Rect } from "@/lib/layout";

const MARGIN = 24;
const TOP = 48;

type Viewport = { w: number; h: number; bottom: number };
type Point = { x: number; y: number };

const viewports = new WeakMap<Editor, Viewport>();

function screenViewport(editor: Editor, bottom: number): Viewport {
  const { w, h } = editor.getViewportScreenBounds();
  return { w, h, bottom };
}

function center(viewport: Viewport): Point {
  return { x: viewport.w / 2, y: (TOP + viewport.h - viewport.bottom) / 2 };
}

function worldCenter(editor: Editor, viewport: Viewport): Point {
  const camera = editor.getCamera();
  const screen = center(viewport);
  return { x: screen.x / camera.z - camera.x, y: screen.y / camera.z - camera.y };
}

function setCenter(editor: Editor, target: Point, viewport: Viewport, z = editor.getCamera().z, immediate = false) {
  const screen = center(viewport);
  editor.setCamera(
    { x: screen.x / z - target.x, y: screen.y / z - target.y, z },
    immediate ? { immediate: true } : { animation: { duration: 250 } },
  );
}

export function setViewportBottom(editor: Editor, bottom: number) {
  const viewport = screenViewport(editor, bottom);
  viewports.set(editor, viewport);
  return viewport;
}

export function viewportBounds(editor: Editor): Rect {
  const viewport = viewports.get(editor) ?? screenViewport(editor, 0);
  const camera = editor.getCamera();
  const top = TOP + MARGIN / 2;
  const left = MARGIN / 2;
  return {
    x: -camera.x + left / camera.z,
    y: -camera.y + top / camera.z,
    w: Math.max(0, viewport.w - MARGIN) / camera.z,
    h: Math.max(0, viewport.h - TOP - viewport.bottom - MARGIN) / camera.z,
  };
}

export function panTo(editor: Editor, target: Point) {
  const viewport = viewports.get(editor) ?? screenViewport(editor, 0);
  setCenter(editor, target, viewport);
}

export function followIfOutside(editor: Editor, bounds: Rect) {
  const viewport = viewportBounds(editor);
  const inside =
    bounds.x >= viewport.x &&
    bounds.y >= viewport.y &&
    bounds.x + bounds.w <= viewport.x + viewport.w &&
    bounds.y + bounds.h <= viewport.y + viewport.h;
  if (inside) return false;
  const screen = screenViewport(editor, viewports.get(editor)?.bottom ?? 0);
  const camera = editor.getCamera();
  const maxZoom = Math.min(
    Math.max(1, screen.w - MARGIN) / Math.max(1, bounds.w),
    Math.max(1, screen.h - TOP - screen.bottom - MARGIN) / Math.max(1, bounds.h),
  );
  const zoom = Math.min(camera.z, maxZoom);
  setCenter(editor, { x: bounds.x + bounds.w / 2, y: bounds.y + bounds.h / 2 }, screen, zoom);
  return true;
}

export function fitPage(editor: Editor, page: Rect, viewport: Viewport) {
  const height = viewport.h - TOP - viewport.bottom - MARGIN;
  const zoom = Math.min((viewport.w - 2 * MARGIN) / page.w, height / page.h);
  if (!(zoom > 0)) return;
  setCenter(editor, { x: page.x + page.w / 2, y: page.y + page.h / 2 }, viewport, zoom, true);
}

export function preserveViewportCenter(editor: Editor, previous: Viewport, next: Viewport) {
  setCenter(editor, worldCenter(editor, previous), next);
}

export type { Viewport };
