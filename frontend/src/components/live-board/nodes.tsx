"use client";

import { Handle, NodeResizer, Position, useConnection, useReactFlow, type Node, type NodeProps } from "@xyflow/react";
import { lazy, Suspense, useContext, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";

import { TEXT_SIZE, type BoardNode, type ShapeData, type ShapeKind, type SimulationData, type TextData, type UiData } from "./board";
import { COLORS, onSolid } from "./colors";
import { useFlowNode } from "./flow-player";
import { SIM_H, SIM_W } from "./simulation/scene";
import { Player, SimulationContext } from "./simulation/player";

/** A pulse replays when its timestamp changes; one already stale at mount (a restored board) stays still. */
function usePulse(pulse: number) {
  const [stale] = useState(() => (Date.now() - pulse > 2000 ? pulse : null));
  return pulse > 0 && pulse !== stale;
}

function Handles() {
  const connecting = useConnection((connection) => connection.inProgress);
  return (
    <>
      <Handle type="source" position={Position.Right} className="board-source" />
      <Handle type="target" position={Position.Top} className={`board-target${connecting ? " connecting" : ""}`} />
    </>
  );
}

function Frame({
  id,
  kind = "rect",
  width,
  height,
  color,
  pulse,
  fadeIn = false,
  selected,
  keepAspectRatio = false,
  children,
}: {
  id: string;
  kind?: ShapeKind;
  width: number;
  height: number;
  color: string;
  pulse: number;
  fadeIn?: boolean;
  selected: boolean;
  keepAspectRatio?: boolean;
  children: ReactNode;
}) {
  const flow = useFlowNode(id);
  const animate = usePulse(pulse);
  const [fade] = useState(fadeIn);
  const className = fade ? "board-node fade-in" : "board-node";
  return (
    <div className={className} style={{ "--node-stroke": color } as CSSProperties}>
      <NodeResizer isVisible={selected} keepAspectRatio={keepAspectRatio} minWidth={24} minHeight={24} color={color} />
      <div key={`${id}:${pulse}`} className={`board-pulse${animate ? " active" : ""}`}>
        {children}
      </div>
      {flow && (
        <svg className="board-shape" width={width} height={height} aria-hidden="true">
          {outline(kind, width, height, { className: flow === "end" ? "flow-node arriving" : "flow-node" })}
        </svg>
      )}
      <Handles />
    </div>
  );
}

/** Text that turns into a textarea on double-click and writes back through React Flow (a learner edit). */
function Editable({ id, field, value, className, style }: { id: string; field: "label" | "text"; value: string; className: string; style: CSSProperties }) {
  const { updateNodeData } = useReactFlow<BoardNode>();
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft !== null && draft !== value) updateNodeData(id, { [field]: draft });
    setDraft(null);
  };
  return (
    <div className={className} style={style} onDoubleClick={() => setDraft(value)}>
      {draft === null ? (
        value
      ) : (
        <textarea
          autoFocus
          aria-label={field === "label" ? "Shape label" : "Text"}
          className="board-edit nodrag nopan nowheel"
          value={draft}
          onChange={(event) => setDraft(event.currentTarget.value)}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key === "Escape") setDraft(null);
            else if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault();
              commit();
            }
          }}
          onFocus={(event) => event.currentTarget.select()}
        />
      )}
    </div>
  );
}

function outline(kind: ShapeKind, w: number, h: number, props: { style?: CSSProperties; className?: string }) {
  const inset = 1.5;
  switch (kind) {
    case "ellipse":
      return <ellipse cx={w / 2} cy={h / 2} rx={Math.max(0, w / 2 - inset)} ry={Math.max(0, h / 2 - inset)} {...props} />;
    case "diamond":
      return <polygon points={`${w / 2},${inset} ${w - inset},${h / 2} ${w / 2},${h - inset} ${inset},${h / 2}`} {...props} />;
    case "triangle":
      return <polygon points={`${w / 2},${inset} ${w - inset},${h - inset} ${inset},${h - inset}`} {...props} />;
    default:
      return <rect x={inset} y={inset} width={Math.max(0, w - 2 * inset)} height={Math.max(0, h - 2 * inset)} rx={10} {...props} />;
  }
}

function ShapeView({ id, data, width = 0, height = 0, selected }: NodeProps<Node<ShapeData, "shape">>) {
  const swatch = COLORS[data.color];
  const solid = data.fill === "solid";
  return (
    <Frame id={id} kind={data.kind} width={width} height={height} color={swatch.stroke} pulse={data.pulse} fadeIn={data.fadeIn} selected={selected}>
      <svg className="board-shape" width={width} height={height} aria-hidden="true">
        {outline(data.kind, width, height, { style: { fill: solid ? swatch.stroke : swatch.fill, stroke: swatch.stroke, strokeWidth: 3 } })}
      </svg>
      <Editable
        id={id}
        field="label"
        value={data.label}
        className="board-label"
        style={{ color: solid ? onSolid(data.color) : swatch.text, paddingTop: data.kind === "triangle" ? height / 3 : undefined }}
      />
    </Frame>
  );
}

function TextView({ id, data, width = 0, height = 0, selected }: NodeProps<Node<TextData, "text">>) {
  const swatch = COLORS[data.color];
  return (
    <Frame id={id} width={width} height={height} color={swatch.stroke} pulse={data.pulse} selected={selected}>
      <Editable
        id={id}
        field="text"
        value={data.text}
        className="board-text"
        style={{ color: swatch.text, fontSize: TEXT_SIZE[data.size], textAlign: data.align === "middle" ? "center" : "start" }}
      />
    </Frame>
  );
}

function SimulationView({ id, data, width = SIM_W, height = SIM_H, selected }: NodeProps<Node<SimulationData, "simulation">>) {
  return (
    <Frame id={id} width={width} height={height} color={COLORS.blue.stroke} pulse={0} selected={selected} keepAspectRatio>
      <Player key={data.code} id={id} data={data} width={width} height={height} />
    </Frame>
  );
}

const CardTitle = ({ data }: { data: UiData; ask?: (question: string) => void }) => <h2 className="mb-3 text-[22px] leading-tight font-semibold">{data.title}</h2>;
// If the chunk fails to load the card keeps its title instead of taking the whole board down.
const UiCard = lazy(() => import("./ui-card").catch(() => ({ default: CardTitle })));

function UiView({ id, data, width = 0, height = 0, selected }: NodeProps<Node<UiData, "ui">>) {
  const { board, ask } = useContext(SimulationContext);
  const card = useRef<HTMLDivElement>(null);
  const animate = usePulse(data.pulse);

  // offsetHeight ignores the board zoom. It is never below the node's own height, so this only grows the node.
  useEffect(() => {
    const element = card.current!;
    const observer = new ResizeObserver(() => {
      const needed = element.offsetHeight;
      if (needed > height) board?.update(id, (node) => ({ ...node, height: needed }), "view");
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [board, id, height]);

  // Frame replays its pulse by remounting its children, which would fade every row again and forget a picked answer.
  useEffect(() => {
    if (!animate || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    card.current?.animate({ transform: ["none", "scale(1.06)", "none"] }, { duration: 700, iterations: 2, easing: "ease-out" });
  }, [animate, data.pulse]);

  return (
    <Frame id={id} width={width} height={height} color={COLORS.blue.stroke} pulse={0} selected={selected}>
      <div ref={card} className="ui-card">
        <Suspense fallback={<CardTitle data={data} />}>
          <UiCard data={data} ask={ask} />
        </Suspense>
      </div>
    </Frame>
  );
}

export const nodeTypes = { shape: ShapeView, text: TextView, simulation: SimulationView, ui: UiView };
