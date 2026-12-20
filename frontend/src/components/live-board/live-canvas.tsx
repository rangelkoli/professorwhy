"use client";

import "@xyflow/react/dist/style.css";
import "./board.css";

import { ReactFlow, type Connection, type ReactFlowInstance } from "@xyflow/react";
import { Square, Trash2, Type } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode, type RefObject } from "react";

import { Button } from "@/components/ui/button";
import { PAGE, place } from "@/lib/layout";
import type { LiveState } from "@/lib/live";

import { ArrowEdge } from "./arrow-edge";
import { Board, type ArrowEdge as Arrow, type BoardNode, type BoardState, type Screen } from "./board";
import { fitPage, preserveViewportCenter, viewportBounds } from "./camera";
import { useDark } from "./colors";
import { FlowLayer } from "./flow-player";
import { nodeTypes } from "./nodes";
import { SimulationContext } from "./simulation/player";

const MARGIN = 24;
const edgeTypes = { arrow: ArrowEdge };
const EMPTY: BoardState = new Board().state;

// The composer's voice flags for each session state. "thinking" reads as preparing so Interrupt can cancel it.
export const COMPOSER: Record<LiveState, { busy?: boolean; listening?: boolean; transcribing?: boolean; tutorPreparing?: boolean; tutorSpeaking?: boolean }> = {
  idle: {},
  listening: { listening: true },
  transcribing: { transcribing: true },
  thinking: { busy: true, tutorPreparing: true },
  speaking: { busy: true, tutorSpeaking: true },
};

function isTyping(target: EventTarget | null) {
  const element = target as HTMLElement | null;
  return Boolean(element?.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(element?.tagName ?? ""));
}

const freshId = () => `u${crypto.randomUUID().slice(0, 7)}`;

function attach(board: Board, flow: ReactFlowInstance<BoardNode, Arrow>, screen: Screen | null) {
  board.flow = flow;
  if (screen) board.screen = screen;
  fitPage(board, PAGE);
}

/** Drops a learner's new node at the middle of the view, nudged clear of what is already there. */
function addNode(board: Board, node: Omit<BoardNode, "position">) {
  const view = viewportBounds(board);
  const box = { x: view.x + (view.w - node.width) / 2, y: view.y + (view.h - node.height) / 2, w: node.width, h: node.height };
  const position = place(box, board.nodes.map((other) => board.bounds(other)));
  board.put({ ...node, position, selected: true } as BoardNode, "user");
}

/**
 * The React Flow board shared by the live whiteboard and the live lesson: shape, text and simulation
 * nodes, the flow player, page fit above the composer dock, a learner toolbar, and hold-Space-to-talk.
 */
export function LiveCanvas({
  boardRef,
  onMount,
  onHoldStart,
  onHoldEnd,
  onAsk,
  children,
}: {
  boardRef: RefObject<Board | null>;
  /** Called once React Flow is ready; return a cleanup to run on unmount. */
  onMount: (board: Board) => void | (() => void);
  onHoldStart?: () => void;
  onHoldEnd?: () => void;
  /** Sends a learner's question about a simulation hotspot to the tutor. */
  onAsk?: (question: string) => void;
  /** Composer dock content, floating over the bottom of the board. */
  children: ReactNode;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const dockRef = useRef<HTMLDivElement>(null);
  const mountRef = useRef(onMount);
  const holdRef = useRef({ start: onHoldStart, end: onHoldEnd });
  const [board, setBoard] = useState<Board | null>(null);
  const [flow, setFlow] = useState<ReactFlowInstance<BoardNode, Arrow> | null>(null);
  const dark = useDark();
  const subscribe = useCallback((listener: () => void) => board?.subscribe(listener) ?? (() => {}), [board]);
  const getState = useCallback(() => board?.state ?? EMPTY, [board]);
  const state = useSyncExternalStore(subscribe, getState, getState);
  const simulation = useMemo(() => ({ board, ask: onAsk }), [board, onAsk]);
  useEffect(() => {
    mountRef.current = onMount;
    holdRef.current = { start: onHoldStart, end: onHoldEnd };
  });

  // Screen size of the board, and the pixels from the dock's top edge to its bottom plus a margin.
  const measure = useCallback((): Screen | null => {
    const root = rootRef.current?.getBoundingClientRect();
    const dock = dockRef.current?.getBoundingClientRect();
    return root && dock ? { w: root.width, h: root.height, bottom: root.bottom - dock.top + MARGIN } : null;
  }, []);

  // Declared before the board effect so the tutor's cleanup runs before the board is disposed.
  useEffect(() => {
    if (!board || !flow) return;
    attach(board, flow, measure());
    boardRef.current = board;
    const cleanup = mountRef.current(board);
    return () => {
      cleanup?.();
      boardRef.current = null;
    };
  }, [board, flow, boardRef, measure]);

  useEffect(() => {
    const created = new Board();
    // Created here, not in a useState initializer, so Strict Mode's remount gets an undisposed board.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setBoard(created);
    return () => created.dispose();
  }, []);

  // Keep the world-space center fixed when the board or the dock changes size.
  useEffect(() => {
    if (!board) return;
    const observer = new ResizeObserver(() => {
      const next = measure();
      if (!next) return;
      const previous = board.screen;
      board.screen = next;
      if (!board.flow) return;
      if (previous.w === next.w && previous.h === next.h && Math.abs(next.bottom - previous.bottom) < 40) return;
      preserveViewportCenter(board, previous);
    });
    if (rootRef.current) observer.observe(rootRef.current);
    if (dockRef.current) observer.observe(dockRef.current);
    return () => observer.disconnect();
  }, [board, measure]);

  // Hold Space to talk, unless focus is in a field or a node label is being edited.
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.code !== "Space" || isTyping(event.target)) return;
      // Capture phase, so nothing on the board sees it.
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
  }, []);

  const onConnect = useCallback(
    ({ source, target }: Connection) =>
      board?.putEdge({ id: freshId(), type: "arrow", source, target, data: { label: "", color: "grey", pulse: 0 } }, "user"),
    [board],
  );

  const selected = [...state.nodes, ...state.edges].filter((element) => element.selected).map((element) => element.id);

  return (
    <div ref={rootRef} data-project-canvas className="relative min-h-0 flex-1">
      <div className="absolute inset-0">
        {board && (
          <FlowLayer board={board}>
            <SimulationContext.Provider value={simulation}>
              <ReactFlow<BoardNode, Arrow>
                nodes={state.nodes}
                edges={state.edges}
                nodeTypes={nodeTypes}
                edgeTypes={edgeTypes}
                onNodesChange={(changes) => board.applyNodeChanges(changes)}
                onEdgesChange={(changes) => board.applyEdgeChanges(changes)}
                onConnect={onConnect}
                onInit={setFlow}
                forceColorMode={dark ? "dark" : "light"}
                panActivationKeyCode={null}
                zoomOnDoubleClick={false}
                minZoom={0.1}
                maxZoom={4}
              />
            </SimulationContext.Provider>
          </FlowLayer>
        )}
      </div>

      {board && (
        <div
          role="toolbar"
          aria-label="Board tools"
          className="absolute top-2 left-2 z-[400] flex gap-0.5 rounded-lg border bg-background/90 p-0.5 shadow-sm backdrop-blur"
        >
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Add box"
            title="Add box"
            onClick={() =>
              addNode(board, {
                id: freshId(),
                type: "shape",
                width: 160,
                height: 90,
                data: { kind: "rect", label: "", color: "blue", fill: "semi", pulse: 0, fadeIn: false },
              })
            }
          >
            <Square aria-hidden="true" />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Add text"
            title="Add text (double-click to edit)"
            onClick={() =>
              addNode(board, {
                id: freshId(),
                type: "text",
                width: 200,
                height: 40,
                data: { text: "Text", size: "m", color: "black", align: "start", pulse: 0 },
              })
            }
          >
            <Type aria-hidden="true" />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Delete selected"
            title="Delete selected"
            disabled={!selected.length}
            onClick={() => board.remove(selected, "user")}
          >
            <Trash2 aria-hidden="true" />
          </Button>
        </div>
      )}

      <div ref={dockRef} className="pointer-events-none absolute inset-x-0 bottom-4 z-[400] flex justify-center px-4">
        <div className="pointer-events-auto flex w-full max-w-2xl flex-col gap-1.5">{children}</div>
      </div>
    </div>
  );
}
