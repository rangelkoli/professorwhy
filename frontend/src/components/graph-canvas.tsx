import type { ReactNode } from "react";

import { edgeRoute } from "@/lib/graph";

export type CanvasNode = {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  content: ReactNode;
};

export type CanvasEdge = {
  from: string;
  to: string;
  label?: string;
  tone?: "done";
  insetStart?: number;
  insetEnd?: number;
};

export function GraphCanvas({
  width,
  height,
  nodes,
  edges,
  idPrefix = "graph",
  scrollHint = false,
}: {
  width: number;
  height: number;
  nodes: CanvasNode[];
  edges: CanvasEdge[];
  idPrefix?: string;
  scrollHint?: boolean;
}) {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const arrow = `${idPrefix}-arrow`;
  const arrowDone = `${idPrefix}-arrow-done`;
  const routes = edges.map((edge, index) => {
    const from = byId.get(edge.from);
    const to = byId.get(edge.to);
    if (!from || !to) return null;
    const lane = edges.slice(0, index).filter((prev) => {
      const prevFrom = byId.get(prev.from);
      const prevTo = byId.get(prev.to);
      return prevFrom && prevTo && edgeRoute(prevFrom, prevTo, nodes, 0).side;
    }).length;
    const target = edge.insetEnd ? { ...to, y: to.y - edge.insetEnd } : to;
    const source = edge.insetStart ? { ...from, h: from.h + edge.insetStart } : from;
    const route = edgeRoute(source, target, nodes, lane);
    const overflow = route.side ? route.label.x + (edge.label?.length ?? 0) * 6 + 10 : 0;
    return { edge, route, overflow };
  });
  const svgWidth = Math.max(width, ...routes.map((item) => item?.overflow ?? 0));
  const fits = 2 * svgWidth - width;

  return (
    <>
      {scrollHint && (
        <>
          <style>{`@container (min-width: ${fits}px) { [data-scroll-hint="${idPrefix}"] { display: none } }`}</style>
          <p data-scroll-hint={idPrefix} className="mb-2 text-xs text-muted-foreground">
            Scroll sideways to see the whole map.
          </p>
        </>
      )}
      <div className="relative min-w-0 max-w-full overflow-x-auto">
        <div className="relative mx-auto" style={{ width, height }}>
          <svg
            aria-hidden="true"
            width={svgWidth}
            height={height}
            className="pointer-events-none absolute inset-0 overflow-visible"
          >
            <defs>
              <marker
                id={arrow}
                viewBox="0 0 8 8"
                refX="8"
                refY="4"
                markerWidth="4.5"
                markerHeight="4.5"
                orient="auto"
              >
                <path d="M 0 0 L 8 4 L 0 8 Z" className="fill-foreground/40" />
              </marker>
              <marker
                id={arrowDone}
                viewBox="0 0 8 8"
                refX="8"
                refY="4"
                markerWidth="4.5"
                markerHeight="4.5"
                orient="auto"
              >
                <path d="M 0 0 L 8 4 L 0 8 Z" className="fill-emerald-600/70" />
              </marker>
            </defs>
            {routes.map((item, index) => {
              if (!item) return null;
              const { edge, route } = item;
              const done = edge.tone === "done";
              return (
                <g key={`${edge.from}-${edge.to}-${index}`}>
                  <path
                    d={route.path}
                    fill="none"
                    strokeWidth={2}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    markerEnd={`url(#${done ? arrowDone : arrow})`}
                    className={done ? "stroke-emerald-600/70" : "stroke-foreground/30"}
                  />
                  {edge.label && (
                    <text
                      x={route.label.x}
                      y={route.label.y}
                      textAnchor={route.label.anchor}
                      dominantBaseline="middle"
                      paintOrder="stroke"
                      strokeWidth={4}
                      strokeLinejoin="round"
                      className="fill-muted-foreground stroke-card text-[10px]"
                    >
                      {edge.label}
                    </text>
                  )}
                </g>
              );
            })}
          </svg>
          <ol className="relative block" style={{ width, height }}>
            {nodes.map((node) => (
              <li
                key={node.id}
                className="absolute"
                style={{ left: node.x, top: node.y, width: node.w, height: node.h }}
              >
                {node.content}
              </li>
            ))}
          </ol>
        </div>
      </div>
    </>
  );
}
