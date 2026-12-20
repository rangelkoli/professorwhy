"use client";

import {
  type CSSProperties,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { RotateCcw } from "lucide-react";
import { cn } from "cn";

import {
  between,
  type ChartLeaf,
  estimateText,
  layout,
  motionDur,
  type Motion,
  motionsOf,
  type PlacedLeaf,
  revealTime,
  type LayoutScene,
  type ShapeLeaf,
  shapeOrigin,
  stepRanks,
  type TextMeasure,
  type Tone,
} from "@/lib/scene";

const MUTED = "var(--muted-foreground)";
const INK = "var(--foreground)";
const TONES: Tone[] = ["muted", 1, 2, 3, 4, 5];
const REDUCED = "(prefers-reduced-motion: reduce)";
const REVEAL_FADE = 0.32;

const toneColor = (tone: Tone = "muted") => (tone === "muted" ? MUTED : `var(--figure-${tone})`);

let ctx: CanvasRenderingContext2D | null | undefined;
let family = "sans-serif";

const canvasText: TextMeasure = (text, size) => {
  if (ctx === undefined) {
    ctx = document.createElement("canvas").getContext("2d") ?? null;
    family = getComputedStyle(document.body).fontFamily || family;
  }
  if (!ctx) return estimateText(text, size);
  ctx.font = `${size}px ${family}`;
  return ctx.measureText(text).width;
};

const subscribeNever = () => () => {};

function subscribeReduced(onChange: () => void) {
  const query = window.matchMedia(REDUCED);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

const label = {
  textAnchor: "middle",
  dominantBaseline: "central",
  fontSize: 12,
  // The board is written in marker; a figure keeps the font its layout measured, so labels stay inside
  // their boxes. `style`, because a CSS variable does not resolve in a presentation attribute.
  style: { fontFamily: "var(--font-sans)" },
  fill: INK,
} as const;

type ChartApi = (progress: number) => void;

function Bars({
  leaf,
  x,
  y,
  w,
  h,
  index,
  register,
}: {
  leaf: ChartLeaf;
  x: number;
  y: number;
  w: number;
  h: number;
  index: number;
  register: (index: number, api: ChartApi | null) => void;
}) {
  const base = y + h - 14;
  const room = Math.max(0, base - y - 14);
  // ponytail: bars grow up from zero only, negative values draw as empty; add a mid baseline if lessons need them.
  const max = Math.max(1e-9, ...leaf.data.map((d) => d.value));
  const slot = w / Math.max(1, leaf.data.length);
  const rects = useRef<(SVGRectElement | null)[]>([]);
  const values = useRef<(SVGTextElement | null)[]>([]);

  useEffect(() => {
    const set = (progress: number) => {
      leaf.data.forEach((d, i) => {
        const full = (Math.max(0, d.value) / max) * room;
        const height = full * progress;
        const rect = rects.current[i];
        const value = values.current[i];
        if (rect) {
          rect.setAttribute("y", String(base - height));
          rect.setAttribute("height", String(height));
        }
        if (value) value.setAttribute("y", String(base - height - 7));
      });
    };
    register(index, set);
    return () => register(index, null);
  }, [index, leaf, base, room, max, register]);

  return (
    <>
      <line x1={x} y1={base} x2={x + w} y2={base} stroke={MUTED} />
      {leaf.data.map((d, i) => {
        const cx = x + slot * (i + 0.5);
        const bar = (Math.max(0, d.value) / max) * room;
        return (
          <g key={i}>
            <rect
              ref={(el) => {
                rects.current[i] = el;
              }}
              x={cx - slot * 0.3}
              y={base - bar}
              width={slot * 0.6}
              height={bar}
              rx={2}
              fill="var(--figure-1)"
            />
            <text
              ref={(el) => {
                values.current[i] = el;
              }}
              {...label}
              fontSize={10}
              x={cx}
              y={base - bar - 7}
            >
              {d.value}
            </text>
            <text {...label} fontSize={10} x={cx} y={base + 8}>
              {d.label}
            </text>
          </g>
        );
      })}
    </>
  );
}

function Shape({ leaf, x, y, w, h, marker }: { leaf: ShapeLeaf; x: number; y: number; w: number; h: number; marker: string }) {
  const color = toneColor(leaf.tone);
  const closed = leaf.shape !== "line";
  const paint = {
    fill: closed && leaf.fill !== false ? color : "none",
    fillOpacity: leaf.alpha ?? 0.12,
    stroke: color,
    strokeWidth: leaf.weight ?? 1.5,
  };

  // layout() boxes a line or polygon by its bounds, so its points are drawn relative to that box's corner.
  const [ox, oy] = shapeOrigin(leaf);

  switch (leaf.shape) {
    case "line":
      return (
        <line
          {...paint}
          x1={x + leaf.at[0] - ox}
          y1={y + leaf.at[1] - oy}
          x2={x + leaf.to[0] - ox}
          y2={y + leaf.to[1] - oy}
          markerEnd={leaf.arrow ? marker : undefined}
        />
      );
    case "rect":
      return <rect {...paint} x={x} y={y} width={w} height={h} rx={leaf.rx} />;
    case "circle":
      return (
        <circle
          {...paint}
          cx={x + w / 2}
          cy={y + h / 2}
          r={leaf.r}
          strokeDasharray={leaf.dash ? "4 4" : undefined}
        />
      );
    case "ellipse":
      return <ellipse {...paint} cx={x + w / 2} cy={y + h / 2} rx={leaf.rx} ry={leaf.ry} />;
    case "polygon":
      return (
        <polygon {...paint} points={leaf.points.map(([px, py]) => `${x + px - ox},${y + py - oy}`).join(" ")} />
      );
    case "path":
      return <path {...paint} d={leaf.d} transform={`translate(${x} ${y})`} />;
  }
}

function LeafView({
  placed,
  markers,
  index,
  registerChart,
}: {
  placed: PlacedLeaf;
  markers: string;
  index: number;
  registerChart: (index: number, api: ChartApi | null) => void;
}) {
  const { leaf, x, y, w, h } = placed;
  const cx = x + w / 2;
  const cy = y + h / 2;

  switch (leaf.t) {
    case "node": {
      const paint = { fill: "var(--secondary)", stroke: leaf.tone ? toneColor(leaf.tone) : "var(--border)" };
      return (
        <>
          {leaf.shape === "circle" ? (
            // The contract routes edges to a circle of radius w / 2, so the drawn circle has to match it.
            <circle {...paint} cx={cx} cy={cy} r={w / 2} />
          ) : (
            <rect {...paint} x={x} y={y} width={w} height={h} rx={leaf.shape === "pill" ? h / 2 : 7} />
          )}
          <text {...label} x={cx} y={cy}>
            {leaf.label}
          </text>
        </>
      );
    }
    case "text":
      return (
        <text {...label} x={cx} y={cy} fontSize={leaf.small ? 10 : 12} fill={leaf.small ? MUTED : INK}>
          {leaf.text}
        </text>
      );
    case "dot":
      return <circle cx={cx} cy={cy} r={5} fill={toneColor(leaf.tone)} />;
    case "chart":
      return <Bars leaf={leaf} x={x} y={y} w={w} h={h} index={index} register={registerChart} />;
    case "shape":
      return <Shape leaf={leaf} x={x} y={y} w={w} h={h} marker={`url(#${markers}-${leaf.tone ?? "muted"})`} />;
  }
}

type AlongMove = {
  el: SVGGElement;
  cx: number;
  cy: number;
  motion: Extract<Motion, { kind: "along" }>;
  start: number;
  path?: SVGPathElement;
};

type SwapMove = {
  el: SVGGElement;
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  start: number;
  dur: number;
};

type PulseMove = {
  el: SVGElement;
  motion: Extract<Motion, { kind: "pulse" }>;
  start: number;
};

type DrawMove = {
  path: SVGPathElement;
  motion: Extract<Motion, { kind: "draw" }>;
  start: number;
  marker?: string;
};

type GrowMove = {
  api: ChartApi;
  motion: Extract<Motion, { kind: "grow" }>;
  start: number;
};

const isKind = <K extends Motion["kind"]>(m: Motion, kind: K): m is Extract<Motion, { kind: K }> =>
  m.kind === kind;

const phase = (t: number, start: number, dur: number, loop?: boolean): number => {
  if (t < start) return 0;
  const d = Math.max(0.001, dur);
  if (loop) return ((t - start) % d) / d;
  return Math.min(1, (t - start) / d);
};

export function SceneView({
  scene,
  step,
  active,
  className,
}: {
  scene: LayoutScene;
  step?: number;
  active?: boolean;
  className?: string;
}) {
  const markers = useId();
  const hydrated = useSyncExternalStore(subscribeNever, () => true, () => false);
  const reduced = useSyncExternalStore(
    subscribeReduced,
    () => window.matchMedia(REDUCED).matches,
    () => false,
  );
  // The server has no canvas, so the first client render must measure the same way or hydration mismatches.
  const placed = useMemo(() => layout(scene, hydrated ? canvasText : estimateText), [scene, hydrated]);
  const ranks = useMemo(
    () => stepRanks([...placed.leaves.map((p) => p.step), ...placed.edges.map((e) => e.step)]),
    [placed],
  );
  const [replay, setReplay] = useState(0);

  const edgeOuter = useRef<(SVGGElement | null)[]>([]);
  const edgePath = useRef<(SVGPathElement | null)[]>([]);
  const leafOuter = useRef<(SVGGElement | null)[]>([]);
  const leafInner = useRef<(SVGGElement | null)[]>([]);
  const chartApis = useRef(new Map<number, ChartApi>());

  const registerChart = useCallback((index: number, api: ChartApi | null) => {
    if (api) chartApis.current.set(index, api);
    else chartApis.current.delete(index);
  }, []);

  const held = reduced || active === false;

  useEffect(() => {
    const baseOf = (own: number | undefined): number => {
      if (own === undefined) return 0;
      const rank = ranks.get(own) ?? 0;
      if (step !== undefined) return rank > step ? Infinity : 0;
      return revealTime(rank);
    };

    const leaves = placed.leaves.map((p, i) => {
      const field = "motion" in p.leaf ? p.leaf.motion : undefined;
      return { p, i, motions: motionsOf(field), base: baseOf(p.step) };
    });
    const edges = placed.edges.map((edge, i) => ({
      edge,
      i,
      motions: motionsOf(edge.motion),
      base: baseOf(edge.step),
    }));

    const byId = new Map<string, { p: PlacedLeaf; i: number; motions: Motion[] }>();
    for (const leaf of leaves) {
      if (leaf.p.leaf.t === "node" || leaf.p.leaf.t === "dot") byId.set(leaf.p.leaf.id, leaf);
    }

    const reveals = [
      ...edges.map(({ i, base }) => ({ el: edgeOuter.current[i], base })),
      ...leaves.map(({ i, base }) => ({ el: leafOuter.current[i], base })),
    ];

    const swapMoves: SwapMove[] = [];
    const swapped = new Set<number>();
    for (const { p, i, motions, base } of leaves) {
      if (p.leaf.t !== "node" && p.leaf.t !== "dot") continue;
      const el = leafInner.current[i];
      if (!el) continue;
      const ownSwaps = motions.filter((m) => isKind(m, "swap"));
      if (!ownSwaps.length) continue;
      const ownBox = placed.boxes[p.leaf.id];
      if (!ownBox) continue;
      const ownCx = ownBox.x + ownBox.w / 2;
      const ownCy = ownBox.y + ownBox.h / 2;
      for (const m of ownSwaps) {
        const partnerId = m.with;
        const partner = byId.get(partnerId);
        if (!partner) continue;
        const partnerEl = leafInner.current[partner.i];
        const partnerBox = placed.boxes[partnerId];
        if (!partnerEl || !partnerBox) continue;
        const partnerCx = partnerBox.x + partnerBox.w / 2;
        const partnerCy = partnerBox.y + partnerBox.h / 2;
        const partnerSwaps = partner.motions.some((sw) => isKind(sw, "swap"));
        const start = base === Infinity ? Infinity : base + (m.at ?? 0);
        const dur = motionDur(m);
        swapMoves.push({ el, fromX: ownCx, fromY: ownCy, toX: partnerCx, toY: partnerCy, start, dur });
        swapped.add(i);
        if (!partnerSwaps) {
          swapMoves.push({
            el: partnerEl,
            fromX: partnerCx,
            fromY: partnerCy,
            toX: ownCx,
            toY: ownCy,
            start,
            dur,
          });
          swapped.add(partner.i);
        }
      }
    }

    const edgePathIndex = (from: string, to: string) =>
      placed.edges.findIndex((e) => e.from === from && e.to === to);

    const alongGroups: AlongMove[][] = [];
    for (const { p, i, motions, base } of leaves) {
      if (p.leaf.t !== "node" && p.leaf.t !== "dot") continue;
      if (swapped.has(i)) continue;
      const el = leafInner.current[i];
      if (!el) continue;
      const alongs = motions.filter((m) => isKind(m, "along"));
      if (!alongs.length) continue;
      alongGroups.push(
        alongs.map((motion) => {
          const pathIndex = edgePathIndex(motion.from, motion.to);
          const path = pathIndex >= 0 ? edgePath.current[pathIndex] ?? undefined : undefined;
          return {
            el,
            cx: p.x + p.w / 2,
            cy: p.y + p.h / 2,
            motion,
            start: base === Infinity ? Infinity : base + (motion.at ?? 0),
            path,
          };
        }),
      );
    }

    const pulseMoves: PulseMove[] = [];
    for (const { i, motions, base } of leaves) {
      const el = leafInner.current[i];
      if (!el) continue;
      for (const motion of motions) {
        if (!isKind(motion, "pulse")) continue;
        pulseMoves.push({ el, motion, start: base === Infinity ? Infinity : base + (motion.at ?? 0) });
      }
    }
    for (const { i, motions, base } of edges) {
      const el = edgePath.current[i];
      if (!el) continue;
      for (const motion of motions) {
        if (!isKind(motion, "pulse")) continue;
        pulseMoves.push({ el, motion, start: base === Infinity ? Infinity : base + (motion.at ?? 0) });
      }
    }

    const drawMoves: DrawMove[] = [];
    for (const { edge, i, motions, base } of edges) {
      const path = edgePath.current[i];
      if (!path) continue;
      for (const motion of motions) {
        if (!isKind(motion, "draw")) continue;
        drawMoves.push({
          path,
          motion,
          start: base === Infinity ? Infinity : base + (motion.at ?? 0),
          marker: edge.marker ? `url(#${markers}-muted)` : undefined,
        });
      }
    }

    const growMoves: GrowMove[] = [];
    for (const { p, i, motions, base } of leaves) {
      if (p.leaf.t !== "chart") continue;
      const api = chartApis.current.get(i);
      if (!api) continue;
      for (const motion of motions) {
        if (!isKind(motion, "grow")) continue;
        growMoves.push({ api, motion, start: base === Infinity ? Infinity : base + (motion.at ?? 0) });
      }
    }

    const alongPoint = (m: AlongMove, progress: number): { x: number; y: number } => {
      if (m.path) {
        const at = m.path.getPointAtLength(m.path.getTotalLength() * progress);
        return { x: at.x, y: at.y };
      }
      const a = placed.boxes[m.motion.from];
      const b = placed.boxes[m.motion.to];
      if (a && b) {
        const [x, y] = between(a, b, progress);
        return { x, y };
      }
      return { x: m.cx, y: m.cy };
    };

    const applyFinal = () => {
      for (const { el } of reveals) {
        if (!el) continue;
        el.style.transition = "none";
        el.style.opacity = "1";
      }
      for (const el of leafInner.current) {
        if (!el) continue;
        el.style.transition = "none";
        el.style.transform = "";
        el.style.opacity = "1";
      }
      for (const el of edgePath.current) {
        if (!el) continue;
        el.style.transition = "none";
        el.style.opacity = "1";
      }
      for (const m of swapMoves) {
        m.el.style.transform = `translate(${m.toX - m.fromX}px, ${m.toY - m.fromY}px)`;
      }
      for (const group of alongGroups) {
        const m = group.at(-1)!;
        const dest = alongPoint(m, 1);
        m.el.style.transform = `translate(${dest.x - m.cx}px, ${dest.y - m.cy}px)`;
      }
      for (const m of drawMoves) {
        m.path.style.strokeDashoffset = "0";
        if (m.marker) m.path.setAttribute("marker-end", m.marker);
        else m.path.removeAttribute("marker-end");
      }
      for (const m of growMoves) m.api(1);
      const grown = new Set(growMoves.map((m) => m.api));
      for (const api of chartApis.current.values()) if (!grown.has(api)) api(1);
    };

    const resetForPlay = () => {
      for (const { el, base } of reveals) {
        if (!el) continue;
        el.style.transition = `opacity ${REVEAL_FADE}s`;
        el.style.opacity = base <= 0 ? "1" : "0";
      }
      for (const el of leafInner.current) {
        if (!el) continue;
        el.style.transition = "none";
        el.style.transform = "";
        el.style.opacity = "1";
      }
      for (const el of edgePath.current) {
        if (!el) continue;
        el.style.transition = "none";
        el.style.opacity = "1";
      }
      const swapEls = new Map<SVGGElement, number>();
      for (const m of swapMoves) swapEls.set(m.el, Math.max(swapEls.get(m.el) ?? 0, m.dur));
      for (const [el, dur] of swapEls) {
        el.style.transition = "none";
        el.style.transform = "";
        void el.getBoundingClientRect();
        el.style.transition = `transform ${dur}s cubic-bezier(0.22, 1, 0.36, 1)`;
      }
      for (const m of drawMoves) {
        m.path.style.transition = "none";
        m.path.style.strokeDashoffset = "1";
        m.path.removeAttribute("marker-end");
      }
      const grown = new Set(growMoves.map((m) => m.api));
      for (const api of chartApis.current.values()) api(grown.has(api) ? 0 : 1);
      for (const m of growMoves) m.api(0);
      for (const m of pulseMoves) m.el.style.opacity = "1";
    };

    const applyFrame = (t: number, started: Set<SwapMove>) => {
      for (const { el, base } of reveals) {
        if (!el) continue;
        const value = t >= base ? "1" : "0";
        if (el.style.opacity !== value) el.style.opacity = value;
      }
      for (const group of alongGroups) {
        const index = Math.max(0, group.findLastIndex((m) => t >= m.start));
        const active = group[index] ?? group[0];
        const p = phase(t, active.start, motionDur(active.motion), active.motion.loop);
        let point: { x: number; y: number };
        if (index > 0) {
          const from = alongPoint(group[index - 1], 1);
          const to = alongPoint(active, 1);
          point = { x: from.x + (to.x - from.x) * p, y: from.y + (to.y - from.y) * p };
        } else {
          point = alongPoint(active, p);
        }
        active.el.style.transform = `translate(${point.x - active.cx}px, ${point.y - active.cy}px)`;
      }
      for (const m of swapMoves) {
        if (started.has(m) || t < m.start) continue;
        started.add(m);
        m.el.style.transform = `translate(${m.toX - m.fromX}px, ${m.toY - m.fromY}px)`;
      }
      for (const m of pulseMoves) {
        let opacity = 1;
        if (t >= m.start) {
          const elapsed = t - m.start;
          if (m.motion.dur === undefined || elapsed < m.motion.dur) {
            const wave = 1 - Math.cos((2 * Math.PI * elapsed) / Math.max(0.1, m.motion.period));
            opacity = 1 - 0.15 * wave;
          }
        }
        m.el.style.opacity = String(opacity);
      }
      for (const m of drawMoves) {
        const p = phase(t, m.start, motionDur(m.motion), m.motion.loop);
        m.path.style.strokeDashoffset = String(1 - p);
        if (p >= 0.999) {
          if (m.marker) m.path.setAttribute("marker-end", m.marker);
        } else {
          m.path.removeAttribute("marker-end");
        }
      }
      for (const m of growMoves) {
        m.api(phase(t, m.start, motionDur(m.motion), m.motion.loop));
      }
    };

    if (held) {
      applyFinal();
      return;
    }

    resetForPlay();

    let end = 0;
    for (const { base } of reveals) if (Number.isFinite(base)) end = Math.max(end, base + REVEAL_FADE);
    const consider = (base: number, motion: Motion) => {
      if (base === Infinity) return;
      const start = base + (motion.at ?? 0);
      if (motion.kind === "pulse") {
        if (motion.dur === undefined) end = Infinity;
        else end = Math.max(end, start + motion.dur);
        return;
      }
      if (motion.kind !== "swap" && motion.loop) {
        end = Infinity;
        return;
      }
      end = Math.max(end, start + motionDur(motion));
    };
    for (const { base, motions } of leaves) for (const m of motions) consider(base, m);
    for (const { base, motions } of edges) for (const m of motions) consider(base, m);

    const started = new Set<SwapMove>();
    const begin = performance.now();
    let frame = requestAnimationFrame(function tick(now) {
      const t = Math.max(0, now - begin) / 1000;
      if (t >= end) {
        applyFrame(end, started);
        return;
      }
      applyFrame(t, started);
      frame = requestAnimationFrame(tick);
    });

    return () => cancelAnimationFrame(frame);
  }, [placed, ranks, reduced, active, step, replay, markers, held]);

  const revealStyle = (own: number | undefined): CSSProperties => {
    if (held) return { opacity: 1 };
    const rank = own === undefined ? 0 : ranks.get(own) ?? 0;
    const visible = step !== undefined ? rank <= step : rank <= 0;
    return { opacity: visible ? 1 : 0 };
  };

  const { pad } = placed;
  const width = placed.width + pad.left + pad.right;
  const height = placed.height + pad.top + pad.bottom;

  return (
    <div className="relative inline-block max-w-full">
      <svg
        role="img"
        aria-label={scene.title}
        viewBox={`${-pad.left} ${-pad.top} ${width} ${height}`}
        width={width}
        height={height}
        className={cn("h-auto max-w-full", className)}
      >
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

        {placed.edges.map((edge, i) => {
          const draw = motionsOf(edge.motion).some((m) => isKind(m, "draw"));
          return (
            <g
              key={i}
              ref={(el) => {
                edgeOuter.current[i] = el;
              }}
              style={revealStyle(edge.step)}
            >
              <path
                ref={(el) => {
                  edgePath.current[i] = el;
                }}
                d={edge.d}
                fill="none"
                stroke={MUTED}
                strokeWidth={1.5}
                pathLength={draw ? 1 : undefined}
                strokeDasharray={draw ? "1" : undefined}
                strokeDashoffset={draw ? (held ? 0 : 1) : undefined}
                markerEnd={!draw && edge.marker ? `url(#${markers}-muted)` : undefined}
              />
              {edge.label && edge.labelAt && (
                // A halo in the card colour keeps a label legible where its own edge runs through it.
                <text
                  {...label}
                  fontSize={10}
                  fill={MUTED}
                  stroke="var(--background)"
                  strokeWidth={4}
                  strokeLinejoin="round"
                  paintOrder="stroke"
                  x={edge.labelAt[0]}
                  y={edge.labelAt[1]}
                >
                  {edge.label}
                </text>
              )}
            </g>
          );
        })}

        {placed.leaves.map((p, i) => {
          const id = p.leaf.t === "node" || p.leaf.t === "dot" ? p.leaf.id : undefined;
          return (
            <g
              key={id === undefined ? i : `id:${id}`}
              ref={(el) => {
                leafOuter.current[i] = el;
              }}
              style={revealStyle(p.step)}
            >
              <g
                ref={(el) => {
                  leafInner.current[i] = el;
                }}
              >
                <LeafView placed={p} markers={markers} index={i} registerChart={registerChart} />
              </g>
            </g>
          );
        })}
      </svg>
      {!reduced && active !== false && (
        <button
          type="button"
          className="scene-replay"
          aria-label="Replay animation"
          onClick={() => setReplay((n) => n + 1)}
        >
          <RotateCcw size={14} aria-hidden="true" />
        </button>
      )}
    </div>
  );
}
