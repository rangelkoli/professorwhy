"use client";

import { BaseEdge, EdgeLabelRenderer, useInternalNode, type EdgeProps, type InternalNode } from "@xyflow/react";

import type { ArrowEdge as ArrowEdgeType, BoardNode } from "./board";
import { COLORS } from "./colors";
import { useFlowEdge } from "./flow-player";
import "./flow-player.css";

type Point = { x: number; y: number };

const HEAD_LENGTH = 16;
const HEAD_WIDTH = 7;

function box(node: InternalNode<BoardNode>) {
  const w = node.measured.width ?? node.width;
  const h = node.measured.height ?? node.height;
  const { x, y } = node.internals.positionAbsolute;
  return { cx: x + w / 2, cy: y + h / 2, hw: w / 2, hh: h / 2, kind: "kind" in node.data ? node.data.kind : "rect" };
}

/** Where the ray from `node`'s center toward `toward` leaves its outline. */
function border(node: ReturnType<typeof box>, toward: Point): Point {
  const dx = toward.x - node.cx;
  const dy = toward.y - node.cy;
  const rx = Math.abs(dx) / node.hw;
  const ry = Math.abs(dy) / node.hh;
  const reach = node.kind === "ellipse" ? Math.hypot(rx, ry) : node.kind === "diamond" ? rx + ry : Math.max(rx, ry);
  const t = reach > 1 ? 1 / reach : 0;
  return { x: node.cx + dx * t, y: node.cy + dy * t };
}

export function ArrowEdge({ id, source, target, data }: EdgeProps<ArrowEdgeType>) {
  const from = useInternalNode<BoardNode>(source);
  const to = useInternalNode<BoardNode>(target);
  const flow = useFlowEdge(id);
  if (!from || !to || !data) return null;

  const a = box(from);
  const b = box(to);
  const start = border(a, { x: b.cx, y: b.cy });
  const tip = border(b, { x: a.cx, y: a.cy });
  const length = Math.hypot(tip.x - start.x, tip.y - start.y) || 1;
  const ux = (tip.x - start.x) / length;
  const uy = (tip.y - start.y) / length;
  const base = { x: tip.x - ux * HEAD_LENGTH, y: tip.y - uy * HEAD_LENGTH };
  const end = { x: tip.x - ux * (HEAD_LENGTH / 2), y: tip.y - uy * (HEAD_LENGTH / 2) };
  const path = `M ${start.x} ${start.y} L ${end.x} ${end.y}`;
  const head = `M ${tip.x} ${tip.y} L ${base.x - uy * HEAD_WIDTH} ${base.y + ux * HEAD_WIDTH} L ${base.x + uy * HEAD_WIDTH} ${base.y - ux * HEAD_WIDTH} Z`;
  const color = COLORS[data.color];

  return (
    <>
      <BaseEdge
        key={`${id}:${data.pulse}`}
        path={path}
        className={`arrow-line${data.pulse ? " arrow-pulse" : ""}`}
        style={{ stroke: color.stroke, strokeWidth: 3 }}
      />
      <path className="arrow-head" d={head} style={{ fill: color.stroke }} />
      {flow?.active && (
        <g key={flow.beat} className={`flow-step${flow.reverse ? " reverse" : ""}${flow.warm ? " warm" : ""}`}>
          <path className="flow-tail" d={path} pathLength={1} strokeDasharray="0.17 2" />
          <g className="flow-dot" strokeDasharray="0.001 2">
            <path d={path} pathLength={1} strokeWidth={27} strokeOpacity={0.2} />
            <path d={path} pathLength={1} strokeWidth={15} />
            <path d={path} pathLength={1} strokeWidth={7} stroke="white" />
          </g>
        </g>
      )}
      {data.label && (
        <EdgeLabelRenderer>
          <div
            className="arrow-label nodrag nopan"
            style={{
              transform: `translate(-50%, -50%) translate(${(start.x + tip.x) / 2}px, ${(start.y + tip.y) / 2}px)`,
              color: color.text,
            }}
          >
            {data.label}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
}
