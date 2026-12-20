"use client";

import { ArrowRight, Circle, Square, Type } from "lucide-react";
import { useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import {
  Controls,
  ReactFlow,
  ReactFlowProvider,
  useNodesInitialized,
  useReactFlow,
  type Node,
  type NodeChangeset,
  type NodeProps,
} from "@xyflow/react";
import { applyNodeChanges } from "@xyflow/system";
import "@xyflow/react/style.css";

import { Mark, toneColor } from "@/components/board";
import { LiveBoardIntro } from "@/components/live-board-intro";
import type { Shown } from "@/lib/board";
import {
  BOARD_H,
  BOARD_W,
  elementBox,
  moveElement,
  newElementId,
  type CanvasElement,
  type CanvasOp,
  type CanvasTone,
} from "@/lib/canvas";
import { easeOutCubic } from "@/lib/board";
import type { BoardAction, IconName } from "@/lib/scene";
import { ICONS } from "@/components/board";


const TONES: CanvasTone[] = ["muted", 1, 2, 3, 4, 5];
const PAD = 24;
const REDUCED = "(prefers-reduced-motion: reduce)";

type Action = Exclude<BoardAction, { op: "clear" | "move" }>;

function toAction(element: CanvasElement): Action {
  switch (element.kind) {
    case "text":
      return { op: "text", at: [element.x, element.y], text: element.text, small: element.small, tone: element.tone };
    case "box":
      return { op: "box", at: [element.x, element.y], w: element.w, h: element.h, label: element.label, tone: element.tone };
    case "circle":
      return {
        op: "circle",
        at: [element.x + element.w / 2, element.y + element.h / 2],
        r: Math.min(element.w, element.h) / 2,
        label: element.label,
        tone: element.tone,
      };
    case "icon":
      return {
        op: "icon",
        name: (element.name in ICONS ? element.name : "note") as IconName,
        at: [element.x + element.w / 2, element.y + element.h / 2],
        size: Math.min(element.w, element.h),
        label: element.label,
        tone: element.tone,
      };
    case "arrow":
      return { op: "arrow", from: element.from, to: element.to, label: element.label, tone: element.tone };
  }
}

function Markers({ markers }: { markers: string }) {
  return (
    <defs>
      {TONES.map((tone) => (
        <marker
          key={tone}
          id={`${markers}-${tone}`}
          viewBox="0 0 10 10"
          refX={9}
          refY={5}
          markerWidth={9}
          markerHeight={9}
          markerUnits="userSpaceOnUse"
          orient="auto-start-reverse"
        >
          <path d="M0 0 10 5 0 10z" fill={toneColor(tone)} />
        </marker>
      ))}
    </defs>
  );
}

function subscribeReduced(onChange: () => void) {
  const query = window.matchMedia(REDUCED);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

function AnimatedMark({ action, markers }: { action: Action; markers: string }) {
  const reduced = useSyncExternalStore(
    subscribeReduced,
    () => window.matchMedia(REDUCED).matches,
    () => false,
  );
  const [progress, setProgress] = useState(reduced ? 1 : 0);
  useEffect(() => {
    if (reduced) return;
    let frame = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / 650);
      setProgress(easeOutCubic(t));
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [reduced]);
  const mark: Shown = {
    action,
    progress: reduced ? 1 : progress,
    key: markers,
    dimmed: false,
    focused: false,
  };
  return <Mark mark={mark} markers={markers} />;
}

type CanvasNode = Node<{ element: CanvasElement; onEdit: (id: string, patch: Partial<CanvasElement>) => void }, "canvas">;

function describe(element: CanvasElement): string {
  if (element.kind === "text") return element.text || "Text";
  if (element.kind === "arrow") return element.label || "Arrow";
  if (element.kind === "icon") return element.label || element.name;
  return element.label || (element.kind === "box" ? "Box" : "Circle");
}

function CanvasNode({ id, data, selected }: NodeProps<CanvasNode>) {
  const element = data.element;
  const box = elementBox(element);
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState("");
  const editable = element.kind !== "arrow";

  function startEdit() {
    if (!editable) return;
    setEditing(true);
    setValue(element.kind === "text" ? element.text : (element.label ?? ""));
  }

  function commit() {
    setEditing(false);
    const next = value.trim();
    if (element.kind === "text") {
      if (next && next !== element.text) data.onEdit(id, { text: next });
    } else if (next !== (element.label ?? "")) {
      data.onEdit(id, { label: next });
    }
  }

  return (
    <div
      className="live-board-node"
      tabIndex={0}
      role={editing ? "group" : "img"}
      aria-label={describe(element)}
      onDoubleClick={(event) => {
        event.stopPropagation();
        startEdit();
      }}
      onKeyDown={(event) => {
        if (editing || (event.key !== "Enter" && event.key !== "F2")) return;
        event.preventDefault();
        startEdit();
      }}
    >
      {editing ? (
        <input
          autoFocus
          value={value}
          onChange={(event) => setValue(event.target.value)}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              commit();
            } else if (event.key === "Escape") {
              setEditing(false);
            }
          }}
          className="w-full min-w-24 rounded-md border border-border bg-background px-2 text-sm text-foreground outline-none"
        />
      ) : (
        <svg
          width={box.w + PAD * 2}
          height={box.h + PAD * 2}
          viewBox={`${box.x - PAD} ${box.y - PAD} ${box.w + PAD * 2} ${box.h + PAD * 2}`}
          className="overflow-visible"
        >
          <Markers markers={id} />
          <AnimatedMark action={toAction(element)} markers={id} />
        </svg>
      )}
      {selected && (
        <div className="pointer-events-none absolute inset-0 rounded-xl border border-dashed border-brand" />
      )}
    </div>
  );
}

const nodeTypes = { canvas: CanvasNode };

function Board({
  elements,
  onOps,
  follow,
  bottomInset = 0,
  nav,
}: {
  elements: CanvasElement[];
  onOps: (ops: CanvasOp[]) => void;
  follow?: { ids: string[]; seq: number };
  bottomInset?: number;
  nav?: ReactNode;
}) {
  const intro = useContext(LiveBoardIntro);
  const flow = useReactFlow<CanvasNode>();
  const rootRef = useRef<HTMLDivElement>(null);
  const userMoved = useRef(false);
  const lastAdd = useRef<{ minX: number; maxX: number; maxY: number } | null>(null);
  const pendingFit = useRef<string | null>(null);

  const onEdit = useCallback(
    (id: string, patch: Partial<CanvasElement>) => {
      onOps([{ op: "update", id, patch }]);
    },
    [onOps],
  );

  useEffect(() => {
    flow.setNodes((prev) => {
      const current = new Map(prev.map((node) => [node.id, node]));
      return elements.map((element) => {
        const box = elementBox(element);
        const existing = current.get(element.id);
        const position =
          existing?.dragging === true
            ? existing.position
            : { x: box.x - PAD, y: box.y - PAD };
        return {
          ...existing,
          id: element.id,
          type: "canvas" as const,
          position,
          width: box.w + PAD * 2,
          height: box.h + PAD * 2,
          data: { element, onEdit },
          draggable: true,
          selectable: true,
        };
      });
    });
  }, [flow, elements, onEdit]);

  const fitOptions = useMemo(
    () => ({
      padding: { top: 56, right: 64, bottom: bottomInset + 24, left: 24 },
      minZoom: 0.3,
      maxZoom: 1.6,
    }),
    [bottomInset],
  );
  useEffect(() => {
    if (!pendingFit.current || !elements.some((element) => element.id === pendingFit.current)) return;
    pendingFit.current = null;
    requestAnimationFrame(() => void flow.fitView({ ...fitOptions, duration: 300 }));
  }, [elements, flow, fitOptions]);

  const initialized = useNodesInitialized();
  const fitted = useRef(false);
  useEffect(() => {
    if (fitted.current || !initialized || elements.length === 0) return;
    fitted.current = true;
    void flow.fitView({ ...fitOptions, duration: 0 });
  }, [flow, elements, initialized, fitOptions]);

  const lastInset = useRef(bottomInset);
  useEffect(() => {
    if (!fitted.current || elements.length === 0) return;
    if (Math.abs(bottomInset - lastInset.current) < 40) return;
    lastInset.current = bottomInset;
    if (userMoved.current) return;
    void flow.fitView({ ...fitOptions, duration: 200 });
  }, [bottomInset, flow, elements.length, fitOptions]);

  useEffect(() => {
    const element = rootRef.current;
    if (!element) return;
    let timer: number | undefined;
    let lastSize = { width: 0, height: 0 };
    const observer = new ResizeObserver(() => {
      const width = element.clientWidth;
      const height = element.clientHeight;
      if (width === lastSize.width && height === lastSize.height) return;
      lastSize = { width, height };
      if (!fitted.current || userMoved.current) return;
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        if (!userMoved.current) void flow.fitView({ ...fitOptions, duration: 150 });
      }, 150);
    });
    observer.observe(element);
    return () => {
      observer.disconnect();
      window.clearTimeout(timer);
    };
    // ponytail: fitOptions is rebuilt each render; the observed values are bottomInset and the element size
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [flow, bottomInset]);

  const followSeq = follow?.seq ?? 0;
  useEffect(() => {
    if (!followSeq || !follow || follow.ids.length === 0) return;
    const boxes = follow.ids
      .map((id) => elements.find((element) => element.id === id))
      .filter((element): element is CanvasElement => Boolean(element))
      .map(elementBox);
    if (boxes.length === 0) return;
    const minX = Math.min(...boxes.map((box) => box.x));
    const minY = Math.min(...boxes.map((box) => box.y));
    const maxX = Math.max(...boxes.map((box) => box.x + box.w));
    const maxY = Math.max(...boxes.map((box) => box.y + box.h));
    const zoom = flow.getZoom();
    const centerX = (minX + maxX) / 2;
    const height = rootRef.current?.clientHeight ?? 0;
    const visibleCenter = (minY + maxY) / 2 + bottomInset / (2 * zoom);
    const topPinned = minY + (height / 2 - 16) / zoom;
    const centerY = height ? Math.min(visibleCenter, topPinned) : visibleCenter;
    void flow.setCenter(centerX, centerY, { zoom, duration: 500 });
    // ponytail: followSeq is the trigger; ids, elements and bottomInset are read at that moment
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [followSeq, flow]);

  const onNodesChange = useCallback(
    (changes: NodeChangeset<CanvasNode>) => {
      flow.setNodes((prev) => applyNodeChanges(prev, changes));
    },
    [flow],
  );

  function onDragStop(dragged: CanvasNode[]) {
    const ops: CanvasOp[] = [];
    for (const node of dragged) {
      const element = elements.find((item) => item.id === node.id);
      if (!element) continue;
      const box = elementBox(element);
      const dx = node.position.x - (box.x - PAD);
      const dy = node.position.y - (box.y - PAD);
      if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) continue;
      ops.push({ op: "update", id: element.id, patch: moveElement(element, dx, dy) });
    }
    if (ops.length > 0) onOps(ops);
  }

  function add(kind: "text" | "box" | "circle" | "arrow") {
    const id = newElementId(kind, elements);
    const boxes = elements.map(elementBox);
    let minX = boxes.length ? Math.min(...boxes.map((box) => box.x)) : 0;
    let maxX = boxes.length ? Math.max(...boxes.map((box) => box.x + box.w)) : 0;
    let maxY = boxes.length ? Math.max(...boxes.map((box) => box.y + box.h)) : 0;
    if (lastAdd.current) {
      minX = Math.min(minX, lastAdd.current.minX);
      maxX = Math.max(maxX, lastAdd.current.maxX);
      maxY = Math.max(maxY, lastAdd.current.maxY);
    }
    const size = kind === "text" ? { w: 120, h: 24 } : kind === "circle" ? { w: 70, h: 70 } : { w: 120, h: 48 };
    const make = (x: number, y: number): CanvasElement =>
      kind === "text"
        ? { id, kind, x, y: y + 16, text: "New text", tone: 2 }
        : kind === "arrow"
          ? { id, kind, from: [x, y + 24], to: [x + 120, y + 24], tone: 2 }
          : kind === "circle"
            ? { id, kind, x, y, w: 70, h: 70, label: "Circle", tone: 2 }
            : { id, kind, x, y, w: 120, h: 48, label: "Box", tone: 2 };
    const all = [...boxes];
    if (lastAdd.current) all.push({ x: lastAdd.current.minX, y: 0, w: lastAdd.current.maxX - lastAdd.current.minX, h: lastAdd.current.maxY });
    const free = (rect: { x: number; y: number; w: number; h: number }) =>
      rect.x >= 0 &&
      rect.y >= 0 &&
      rect.x + rect.w <= BOARD_W &&
      rect.y + rect.h <= BOARD_H &&
      !all.some(
        (box) =>
          rect.x < box.x + box.w + 16 &&
          rect.x + rect.w + 16 > box.x &&
          rect.y < box.y + box.h + 16 &&
          rect.y + rect.h + 16 > box.y,
      );
    const cx = boxes.length || lastAdd.current ? (minX + maxX) / 2 : 200;
    let x = cx - size.w / 2;
    let y = boxes.length || lastAdd.current ? maxY + 72 : 80;
    if (!free(elementBox(make(x, y)))) {
      outer: for (let gy = 24; gy <= BOARD_H - size.h; gy += 24) {
        for (let gx = 24; gx <= BOARD_W - size.w; gx += 24) {
          if (free({ x: gx, y: gy, w: size.w, h: size.h })) {
            x = gx;
            y = gy;
            break outer;
          }
        }
      }
    }
    const element = make(x, y);
    const added = elementBox(element);
    lastAdd.current = {
      minX: Math.min(minX, added.x),
      maxX: Math.max(maxX, added.x + added.w),
      maxY: Math.max(maxY, added.y + added.h),
    };
    pendingFit.current = id;
    onOps([{ op: "add", element }]);
  }

  return (
    <div ref={rootRef} className="live-board relative h-full w-full">
      <div className="pointer-events-none absolute inset-x-0 top-0 z-10 flex items-center gap-1 p-3">
        <div className="pointer-events-auto flex items-center gap-1">
          <button type="button" className="board-player-button" aria-label="Add text" title="Add text" onClick={() => add("text")}>
            <Type size={14} aria-hidden="true" />
          </button>
          <button type="button" className="board-player-button" aria-label="Add box" title="Add box" onClick={() => add("box")}>
            <Square size={14} aria-hidden="true" />
          </button>
          <button type="button" className="board-player-button" aria-label="Add circle" title="Add circle" onClick={() => add("circle")}>
            <Circle size={14} aria-hidden="true" />
          </button>
          <button type="button" className="board-player-button" aria-label="Add arrow" title="Add arrow" onClick={() => add("arrow")}>
            <ArrowRight size={14} aria-hidden="true" />
          </button>
          {nav}
        </div>
      </div>
      {elements.length === 0 && intro && (
        <div
          className="pointer-events-none absolute inset-x-0 top-14 z-10 flex items-center justify-center overflow-hidden"
          style={{ bottom: bottomInset + 24 }}
        >
          {intro}
        </div>
      )}
      <ReactFlow
        defaultNodes={[]}
        edges={[]}
        nodeTypes={nodeTypes}
        onNodesChange={onNodesChange}
        onMoveStart={() => {
          userMoved.current = true;
        }}
        onNodeDragStop={(_, __, dragged) => onDragStop(dragged)}
        onNodesDelete={(deleted) => onOps(deleted.map((node) => ({ op: "remove", id: node.id })))}
        minZoom={0.3}
        maxZoom={3}
        fitViewOptions={fitOptions}
        nodesConnectable={false}
        edgesFocusable={false}
        nodesFocusable={false}
      >
        <Controls showInteractive={false} position="top-right" fitViewOptions={fitOptions} />
      </ReactFlow>
    </div>
  );
}

export function LiveBoard(props: {
  elements: CanvasElement[];
  onOps: (ops: CanvasOp[]) => void;
  follow?: { ids: string[]; seq: number };
  bottomInset?: number;
  nav?: ReactNode;
}) {
  return (
    <ReactFlowProvider>
      <Board {...props} />
    </ReactFlowProvider>
  );
}
