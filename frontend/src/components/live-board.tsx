"use client";

import { ArrowRight, Circle, Square, Type } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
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
import type { Shown } from "@/lib/board";
import {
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
          viewBox="0 0 8 8"
          refX={7}
          refY={4}
          markerWidth={7}
          markerHeight={7}
          orient="auto-start-reverse"
        >
          <path d="M0 0 8 4 0 8z" fill={toneColor(tone)} />
        </marker>
      ))}
    </defs>
  );
}

function AnimatedMark({ action, markers }: { action: Action; markers: string }) {
  const [reduced] = useState(
    () => typeof window !== "undefined" && window.matchMedia(REDUCED).matches,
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
  const mark: Shown = { action, progress, key: markers, dimmed: false, focused: false };
  return <Mark mark={mark} markers={markers} />;
}

type CanvasNode = Node<{ element: CanvasElement; onEdit: (id: string, patch: Partial<CanvasElement>) => void }, "canvas">;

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
      onDoubleClick={(event) => {
        event.stopPropagation();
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
        <div className="pointer-events-none absolute inset-0 rounded-xl border border-dashed border-[#7251FA]" />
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
}: {
  elements: CanvasElement[];
  onOps: (ops: CanvasOp[]) => void;
  follow?: { ids: string[]; seq: number };
  bottomInset?: number;
}) {
  const flow = useReactFlow<CanvasNode>();
  const rootRef = useRef<HTMLDivElement>(null);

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

  const initialized = useNodesInitialized();
  const fitted = useRef(false);
  useEffect(() => {
    if (fitted.current || !initialized || elements.length === 0) return;
    fitted.current = true;
    void flow.fitView({
      padding: { top: 56, right: 24, bottom: bottomInset + 24, left: 24 },
      duration: 0,
    });
  }, [flow, elements, initialized, bottomInset]);

  const lastInset = useRef(bottomInset);
  useEffect(() => {
    if (!fitted.current || elements.length === 0) return;
    if (Math.abs(bottomInset - lastInset.current) < 40) return;
    lastInset.current = bottomInset;
    void flow.fitView({
      padding: { top: 56, right: 24, bottom: bottomInset + 24, left: 24 },
      duration: 200,
    });
  }, [bottomInset, flow, elements.length]);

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
    const element: CanvasElement =
      kind === "text"
        ? { id, kind, x: 60, y: 80, text: "New text", tone: 2 }
        : kind === "arrow"
          ? { id, kind, from: [80, 180], to: [200, 180], tone: 2 }
          : kind === "circle"
            ? { id, kind, x: 60, y: 80, w: 70, h: 70, label: "Circle", tone: 2 }
            : { id, kind, x: 60, y: 80, w: 120, h: 48, label: "Box", tone: 2 };
    onOps([{ op: "add", element }]);
  }

  return (
    <div ref={rootRef} className="live-board relative h-full w-full">
      <div className="pointer-events-none absolute inset-x-0 top-0 z-10 flex items-center gap-1 p-3">
        <div className="pointer-events-auto flex items-center gap-1">
          <button type="button" className="board-player-button" aria-label="Add text" title="Add text" onClick={() => add("text")}>
            <Type size={14} />
          </button>
          <button type="button" className="board-player-button" aria-label="Add box" title="Add box" onClick={() => add("box")}>
            <Square size={14} />
          </button>
          <button type="button" className="board-player-button" aria-label="Add circle" title="Add circle" onClick={() => add("circle")}>
            <Circle size={14} />
          </button>
          <button type="button" className="board-player-button" aria-label="Add arrow" title="Add arrow" onClick={() => add("arrow")}>
            <ArrowRight size={14} />
          </button>
        </div>
      </div>
      <ReactFlow
        defaultNodes={[]}
        edges={[]}
        nodeTypes={nodeTypes}
        onNodesChange={onNodesChange}
        onNodeDragStop={(_, __, dragged) => onDragStop(dragged)}
        onNodesDelete={(deleted) => onOps(deleted.map((node) => ({ op: "remove", id: node.id })))}
        minZoom={0.3}
        maxZoom={3}
        fitViewOptions={{ padding: 0.18 }}
        nodesConnectable={false}
        edgesFocusable={false}
        nodesFocusable={false}
      >
        <Controls showInteractive={false} position="top-right" />
      </ReactFlow>
    </div>
  );
}

export function LiveBoard(props: {
  elements: CanvasElement[];
  onOps: (ops: CanvasOp[]) => void;
  follow?: { ids: string[]; seq: number };
  bottomInset?: number;
}) {
  return (
    <ReactFlowProvider>
      <Board {...props} />
    </ReactFlowProvider>
  );
}
