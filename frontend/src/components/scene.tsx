"use client";

import {
  type CSSProperties,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { cn } from "cn";

import {
  between,
  type ChartLeaf,
  estimateText,
  layout,
  type PlacedLeaf,
  type Scene,
  type ShapeLeaf,
  shapeOrigin,
  type TextMeasure,
  type Tone,
} from "@/lib/scene";

const MUTED = "var(--muted-foreground)";
const INK = "var(--foreground)";
const TONES: Tone[] = ["muted", 1, 2, 3, 4, 5];
const REDUCED = "(prefers-reduced-motion: reduce)";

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

function Bars({ leaf, x, y, w, h }: { leaf: ChartLeaf; x: number; y: number; w: number; h: number }) {
  const base = y + h - 14;
  const room = Math.max(0, base - y - 14);
  // ponytail: bars grow up from zero only, negative values draw as empty; add a mid baseline if lessons need them.
  const max = Math.max(1e-9, ...leaf.data.map((d) => d.value));
  const slot = w / Math.max(1, leaf.data.length);

  return (
    <>
      <line x1={x} y1={base} x2={x + w} y2={base} stroke={MUTED} />
      {leaf.data.map((d, i) => {
        const cx = x + slot * (i + 0.5);
        const bar = (Math.max(0, d.value) / max) * room;
        return (
          <g key={i}>
            <rect
              x={cx - slot * 0.3}
              y={base - bar}
              width={slot * 0.6}
              height={bar}
              rx={2}
              fill="var(--figure-1)"
            />
            <text {...label} fontSize={10} x={cx} y={base - bar - 7}>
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

function LeafView({ placed, markers }: { placed: PlacedLeaf; markers: string }) {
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
      return <Bars leaf={leaf} x={x} y={y} w={w} h={h} />;
    case "shape":
      return <Shape leaf={leaf} x={x} y={y} w={w} h={h} marker={`url(#${markers}-${leaf.tone ?? "muted"})`} />;
  }
}

export function SceneView({ scene, step, className }: { scene: Scene; step?: number; className?: string }) {
  const markers = useId();
  const hydrated = useSyncExternalStore(subscribeNever, () => true, () => false);
  const reduced = useSyncExternalStore(
    subscribeReduced,
    () => window.matchMedia(REDUCED).matches,
    () => false,
  );
  // The server has no canvas, so the first client render must measure the same way or hydration mismatches.
  const placed = useMemo(() => layout(scene, hydrated ? canvasText : estimateText), [scene, hydrated]);

  const groups = useRef(new Map<string, SVGGElement>());
  const paths = useRef(new Map<number, SVGPathElement>());

  useEffect(() => {
    const movers = placed.leaves.flatMap((p) => {
      if (p.leaf.t !== "node" && p.leaf.t !== "dot") return [];
      const { id, motion } = p.leaf;
      const el = groups.current.get(id);
      if (!motion || !el) return [];
      const path =
        motion.kind === "along"
          ? paths.current.get(placed.edges.findIndex((e) => e.from === motion.from && e.to === motion.to))
          : undefined;
      const mover = { motion, el, path, cx: p.x + p.w / 2, cy: p.y + p.h / 2 };
      if (motion.kind !== "swap") return [mover];
      // The partner takes the mover's slot at the same moment, as a mirrored swap of its own.
      const partner = placed.boxes[motion.with];
      const partnerEl = groups.current.get(motion.with);
      if (!partner || !partnerEl) return [mover];
      return [
        mover,
        {
          motion: { ...motion, with: id },
          el: partnerEl,
          path: undefined,
          cx: partner.x + partner.w / 2,
          cy: partner.y + partner.h / 2,
        },
      ];
    });
    if (!movers.length) return;

    type Mover = (typeof movers)[number];
    const moveTo = (m: Mover, x: number, y: number) => {
      m.el.style.transform = `translate(${x - m.cx}px, ${y - m.cy}px)`;
    };
    const ride = (m: Mover, progress: number) => {
      if (m.path) {
        const at = m.path.getPointAtLength(m.path.getTotalLength() * progress);
        moveTo(m, at.x, at.y);
        return;
      }
      if (m.motion.kind !== "along") return;
      // No edge runs between the two, so travel the straight line between their centres.
      const a = placed.boxes[m.motion.from];
      const b = placed.boxes[m.motion.to];
      if (a && b) moveTo(m, ...between(a, b, progress));
    };
    const reset = () => {
      for (const m of movers) {
        m.el.style.transform = "";
        m.el.style.opacity = "";
      }
    };

    if (reduced) {
      for (const m of movers) ride(m, 0);
      return reset;
    }

    const start = performance.now();
    let frame = requestAnimationFrame(function tick(now) {
      const t = Math.max(0, now - start) / 1000;
      for (const m of movers) {
        const { motion } = m;
        if (motion.kind === "along") {
          const dur = Math.max(0.1, motion.dur);
          ride(m, motion.loop === false ? Math.min(1, t / dur) : (t % dur) / dur);
        } else if (motion.kind === "swap") {
          const partner = placed.boxes[motion.with];
          if (partner && t >= motion.at) moveTo(m, partner.x + partner.w / 2, partner.y + partner.h / 2);
        } else {
          m.el.style.opacity = String(0.7 + 0.3 * Math.sin((2 * Math.PI * t) / Math.max(0.1, motion.period)));
        }
      }
      frame = requestAnimationFrame(tick);
    });

    return () => {
      cancelAnimationFrame(frame);
      reset();
    };
  }, [placed, reduced]);

  // layout() drops edges whose ends are missing, so the same filter lines each placed edge up with its step.
  const edgeSteps = (scene.edges ?? [])
    .filter((e) => placed.boxes[e.from] && placed.boxes[e.to])
    .map((e) => e.step);
  const lastStep = Math.max(0, ...placed.leaves.map((p) => p.step ?? 0), ...edgeSteps.map((s) => s ?? 0));

  // With no step from the caller, a stepped figure builds itself up one step at a time, then holds.
  const [auto, setAuto] = useState(1);
  useEffect(() => {
    if (step !== undefined || auto >= lastStep) return;
    const timer = setTimeout(() => setAuto(auto + 1), 700);
    return () => clearTimeout(timer);
  }, [step, auto, lastStep]);
  const shown = step ?? (lastStep > 0 ? auto : undefined);

  const reveal = (own: number | undefined): CSSProperties => ({
    opacity: shown !== undefined && own !== undefined && own > shown ? 0 : 1,
    transition: reduced ? undefined : "opacity 320ms",
  });
  const hold = (id: string) => (el: SVGGElement | null) => {
    if (el) groups.current.set(id, el);
    else groups.current.delete(id);
  };
  const swapping = new Set(
    placed.leaves.flatMap((p) =>
      (p.leaf.t === "node" || p.leaf.t === "dot") && p.leaf.motion?.kind === "swap"
        ? [p.leaf.id, p.leaf.motion.with]
        : [],
    ),
  );

  const { pad } = placed;
  const width = placed.width + pad.left + pad.right;
  const height = placed.height + pad.top + pad.bottom;

  return (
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

      {placed.edges.map((edge, i) => (
        <g key={i} style={reveal(edgeSteps[i])}>
          <path
            ref={(el) => {
              if (el) paths.current.set(i, el);
              else paths.current.delete(i);
            }}
            d={edge.d}
            fill="none"
            stroke={MUTED}
            strokeWidth={1.5}
            markerEnd={edge.marker ? `url(#${markers}-muted)` : undefined}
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
      ))}

      {placed.leaves.map((p, i) => {
        const id = p.leaf.t === "node" || p.leaf.t === "dot" ? p.leaf.id : undefined;
        return (
          <g key={id === undefined ? i : `id:${id}`} style={reveal(p.step)}>
            <g
              ref={id === undefined ? undefined : hold(id)}
              style={id !== undefined && swapping.has(id) && !reduced ? { transition: "transform 420ms" } : undefined}
            >
              <LeafView placed={p} markers={markers} />
            </g>
          </g>
        );
      })}
    </svg>
  );
}
