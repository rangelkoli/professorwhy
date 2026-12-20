"use client";

import "tldraw/tldraw.css";

import { useCallback, useEffect, useRef, useSyncExternalStore, type ReactNode, type RefObject } from "react";
import { Tldraw, type Editor } from "tldraw";

import { PAGE } from "@/lib/layout";
import type { LiveState } from "@/lib/live";

import { fitPage, preserveViewportCenter, setViewportBottom, type Viewport } from "./camera";
import { FlowPlayer } from "./flow-player";
import { SimulationShapeUtil } from "./simulation/simulation-shape";

const shapeUtils = [SimulationShapeUtil];
const MARGIN = 24;
const components = { InFrontOfTheCanvas: FlowPlayer };

// The composer's voice flags for each session state. "thinking" reads as preparing so Interrupt can cancel it.
export const COMPOSER: Record<LiveState, { busy?: boolean; listening?: boolean; transcribing?: boolean; tutorPreparing?: boolean; tutorSpeaking?: boolean }> = {
  idle: {},
  listening: { listening: true },
  transcribing: { transcribing: true },
  thinking: { busy: true, tutorPreparing: true },
  speaking: { busy: true, tutorSpeaking: true },
};

// The app's theme lives on <html class="dark">; the board follows it.
function subscribeTheme(onChange: () => void) {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
  return () => observer.disconnect();
}
const isDark = () => document.documentElement.classList.contains("dark");
const colorScheme = (dark: boolean): "dark" | "light" => (dark ? "dark" : "light");

function isTyping(target: EventTarget | null) {
  const element = target as HTMLElement | null;
  return Boolean(element?.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(element?.tagName ?? ""));
}

/**
 * The tldraw board shared by the live whiteboard and the live lesson: simulation shape, flow player,
 * page fit above the composer dock, and hold-Space-to-talk.
 */
export function LiveCanvas({
  editorRef,
  onMount,
  onHoldStart,
  onHoldEnd,
  children,
}: {
  editorRef: RefObject<Editor | null>;
  /** Called once tldraw mounts; return a cleanup to run on unmount. */
  onMount: (editor: Editor) => void | (() => void);
  onHoldStart?: () => void;
  onHoldEnd?: () => void;
  /** Composer dock content, floating over the bottom of the board. */
  children: ReactNode;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const dockRef = useRef<HTMLDivElement>(null);
  const reserve = useRef(0);
  const viewportRef = useRef<Viewport | null>(null);
  const mountRef = useRef(onMount);
  const holdRef = useRef({ start: onHoldStart, end: onHoldEnd });
  const dark = useSyncExternalStore(subscribeTheme, isDark, () => false);
  useEffect(() => {
    editorRef.current?.user.updateUserPreferences({ colorScheme: colorScheme(dark) });
  }, [dark, editorRef]);
  useEffect(() => {
    mountRef.current = onMount;
    holdRef.current = { start: onHoldStart, end: onHoldEnd };
  });
  // Screen pixels from the dock's top edge to the bottom of the board, plus a margin.
  const measure = () => {
    const root = rootRef.current?.getBoundingClientRect();
    const dock = dockRef.current?.getBoundingClientRect();
    return root && dock ? root.bottom - dock.top + MARGIN : 0;
  };

  // Keep the page-space center fixed when the viewport or dock changes size.
  useEffect(() => {
    const observer = new ResizeObserver(() => {
      const editor = editorRef.current;
      const root = rootRef.current;
      if (!editor || !root) return;
      const next = measure();
      const previousViewport = viewportRef.current;
      reserve.current = next;
      const nextViewport = setViewportBottom(editor, next);
      if (!previousViewport) {
        fitPage(editor, PAGE, nextViewport);
        viewportRef.current = nextViewport;
        return;
      }
      if (
        previousViewport.w === nextViewport.w &&
        previousViewport.h === nextViewport.h &&
        Math.abs(nextViewport.bottom - previousViewport.bottom) < 40
      ) {
        viewportRef.current = nextViewport;
        return;
      }
      preserveViewportCenter(editor, previousViewport, nextViewport);
      viewportRef.current = nextViewport;
    });
    if (rootRef.current) observer.observe(rootRef.current);
    if (dockRef.current) observer.observe(dockRef.current);
    return () => observer.disconnect();
  }, [editorRef]);

  // Hold Space to talk, unless focus is in a field or tldraw is editing text.
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.code !== "Space" || isTyping(event.target) || editorRef.current?.getEditingShapeId()) return;
      // Capture phase, so tldraw's own Space (pan with the hand tool) never sees it.
      event.preventDefault();
      event.stopPropagation();
      if (event.type === "keydown") holdRef.current.start?.();
      else holdRef.current.end?.();
    }
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("keyup", onKey, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("keyup", onKey, true);
    };
  }, [editorRef]);

  const handleMount = useCallback(
    (editor: Editor) => {
      editorRef.current = editor;
      editor.user.updateUserPreferences({ colorScheme: colorScheme(isDark()) });
      reserve.current = measure();
      viewportRef.current = setViewportBottom(editor, reserve.current);
      fitPage(editor, PAGE, viewportRef.current);
      const cleanup = mountRef.current(editor);
      return () => {
        cleanup?.();
        viewportRef.current = null;
        editorRef.current = null;
      };
    },
    [editorRef],
  );

  return (
    <div ref={rootRef} data-project-canvas className="relative min-h-0 flex-1">
      <div className="absolute inset-0">
        <Tldraw onMount={handleMount} shapeUtils={shapeUtils} components={components} />
      </div>

      {/* bottom-16 clears tldraw's toolbar, which sits bottom-center. */}
      <div
        ref={dockRef}
        className="pointer-events-none absolute inset-x-0 bottom-16 z-[400] flex justify-center px-4"
      >
        <div className="pointer-events-auto flex w-full max-w-2xl flex-col gap-1.5">{children}</div>
      </div>
    </div>
  );
}
