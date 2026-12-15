"use client";

import "@xyflow/react/dist/style.css";

import {
  Background,
  Handle,
  MarkerType,
  Position,
  ReactFlow,
  type Node,
  type NodeProps,
} from "@xyflow/react";
import { memo, useMemo, useRef, useState, type CSSProperties } from "react";

type Step = { id?: string; title: string; body: string };
type StepNode = Node<{ index: number; title: string; body: string; active: boolean }, "step">;

const NODE_WIDTH = 360;
const NODE_HEIGHT = 132;
const NODE_GAP = 184;

const StepNode = memo(function StepNode({ data }: NodeProps<StepNode>) {
  return (
    <div
      className={`flex h-full w-full flex-col rounded-2xl border bg-card px-5 py-4 text-left shadow-[0_2px_10px_rgba(0,0,0,0.04)] ${
        data.active ? "border-foreground/40 ring-2 ring-foreground/10" : "border-border"
      }`}
    >
      <Handle type="target" position={Position.Top} isConnectable={false} className="opacity-0!" />
      <span className="font-mono text-[11px] text-muted-foreground">
        {String(data.index + 1).padStart(2, "0")}
      </span>
      <p className="mt-1 font-marker text-lg leading-6">{data.title}</p>
      <p className="mt-1 line-clamp-2 text-sm text-pretty text-muted-foreground">{data.body}</p>
      <Handle type="source" position={Position.Bottom} isConnectable={false} className="opacity-0!" />
    </div>
  );
});

const nodeTypes = { step: StepNode };

export function Whiteboard({ steps, active }: { steps: Step[]; active?: string | null }) {
  const [ready, setReady] = useState(false);
  const container = useRef<HTMLDivElement>(null);
  const activeIndex = active ? steps.findIndex((step) => step.id === active) : -1;
  const nodes = useMemo<StepNode[]>(
    () =>
      steps.map((step, index) => ({
        id: `step-${index}`,
        type: "step",
        position: { x: 0, y: index * NODE_GAP },
        data: { index, ...step, active: step.id !== undefined && step.id === active },
        width: NODE_WIDTH,
        height: NODE_HEIGHT,
        draggable: false,
      })),
    [steps, active],
  );

  const edges = useMemo(
    () =>
      steps.slice(1).map((_, index) => ({
        id: `step-${index}-step-${index + 1}`,
        source: `step-${index}`,
        target: `step-${index + 1}`,
        markerEnd: { type: MarkerType.ArrowClosed },
      })),
    [steps],
  );

  if (steps.length === 0) return null;

  return (
    <div className="flex flex-col gap-4">
      {/* ponytail: text stays in the DOM so the plan reads without the canvas */}
      <ol className="sr-only">
        {steps.map((step, index) => (
          <li key={index}>
            {step.title}. {step.body}
          </li>
        ))}
      </ol>
      <div
        ref={container}
        inert
        className={`scheme-light overflow-hidden rounded-2xl border border-border bg-muted/20 ${ready ? "" : "invisible"}`}
        style={{
          // The board fills the window; the path scrolls inside it.
          height: "max(calc(100dvh - 12rem), 420px)",
        }}
      >
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          onInit={(instance) => {
            setReady(true);
            // Place the viewport by hand: fitView measures too early to honour a single node.
            requestAnimationFrame(() => {
              const element = container.current;
              if (!element) return;
              const top = activeIndex > 0 ? activeIndex * NODE_GAP + NODE_HEIGHT / 2 : 0;
              void instance.setViewport({
                x: (element.clientWidth - NODE_WIDTH) / 2,
                y: activeIndex > 0 ? element.clientHeight / 2 - top : 24,
                zoom: 1,
              });
            });
          }}
          nodesDraggable={false}
          nodesConnectable={false}
          nodesFocusable={false}
          edgesFocusable={false}
          elementsSelectable={false}
          panOnDrag={false}
          panOnScroll={false}
          zoomOnScroll={false}
          zoomOnPinch={false}
          zoomOnDoubleClick={false}
          preventScrolling={false}
          // ponytail: React Flow defaults resolve light-dark() at :root, so the canvas stays dark on a dark-mode OS
          style={
            {
              "--xy-background-color": "transparent",
              "--xy-background-pattern-color": "var(--color-border)",
              "--xy-edge-stroke": "var(--color-muted-foreground)",
            } as CSSProperties
          }
        >
          <Background gap={20} size={1.5} />
        </ReactFlow>
      </div>
    </div>
  );
}
