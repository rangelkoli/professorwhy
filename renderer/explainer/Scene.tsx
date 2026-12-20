import React, { useId } from "react";
import { useCurrentFrame } from "remotion";
import { Art } from "../story/Art";
import type { StoryBeat, StoryObject } from "../story/types";
import { Arrow, Canvas, Label, Line, Oval, Path, W, ink, progress } from "./kit";

type Point = { x: number; y: number };
type Slot = Point & { scale: number; labelWidth: number; labelSize: number; accent: string };
type Pose = { dx: number; dy: number; scale: number; rotate: number; opacity: number; wipe: number };
type SceneState = {
  slots: Slot[];
  frame: number;
  dur: number;
  time: number;
  p: number;
  act: number;
  format: string;
  action: string;
};
type MotionArgs = SceneState & { i: number; count: number; slot: Slot; delay: number; enter: number };
type PartProps = { s: SceneState };

const None: React.FC<PartProps> = () => null;

const ART_RADIUS = 156;
const LABEL_GAP = 46;
const SAFE_X = 84;
const TOP_SAFE = 430;
const CENTER_X = W / 2;
const CENTER_Y = 900;

const clamp01 = (value: number) => (Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0);
const clampRange = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const ease = (value: number) => 0.5 - 0.5 * Math.cos(Math.PI * clamp01(value));
const easeOut = (value: number) => 1 - Math.pow(1 - clamp01(value), 3);
const backOut = (value: number) => {
  const c = 1.70158;
  const x = clamp01(value) - 1;
  return 1 + (c + 1) * x * x * x + c * x * x;
};
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const safeProgress = (frame: number, start: number, length: number) =>
  progress(frame, start, Math.max(1, length));

const units = (value: string) =>
  Array.from(value).reduce(
    (total, char) =>
      total +
      (/\s/.test(char)
        ? 0.34
        : /[ilI1.,:;'!|]/.test(char)
          ? 0.36
          : /[mwMW@%]/.test(char)
            ? 0.98
            : /[a-z0-9]/.test(char)
              ? 0.64
              : 0.94),
    0,
  );
const fit = (value: string, maxSize: number, maxWidth: number) =>
  Math.min(maxSize, maxWidth / Math.max(1, units(value)));
const cleanLabel = (value: string) => {
  const text = value.trim().replace(/\s+/g, " ");
  const chars = Array.from(text);
  return chars.length > 18 ? `${chars.slice(0, 17).join("").trimEnd()}…` : chars.join("");
};

const slot = (x: number, y: number, scale: number, labelWidth: number, labelSize: number, accent: string): Slot => ({
  x,
  y,
  scale,
  labelWidth,
  labelSize,
  accent,
});

const LAYOUTS: Record<string, (count: number) => Slot[]> = {
  analogy: (n) =>
    n <= 1
      ? [slot(540, 900, 1.2, 460, 42, ink.blue)]
      : n === 2
        ? [slot(300, 870, 0.95, 330, 36, ink.blue), slot(780, 870, 0.95, 330, 36, ink.green)]
        : [
            slot(540, 650, 0.86, 340, 34, ink.blue),
            slot(295, 1090, 0.76, 300, 32, ink.green),
            slot(785, 1090, 0.76, 300, 32, ink.red),
          ],
  simulation: (n) =>
    n <= 1
      ? [slot(540, 900, 1.18, 460, 42, ink.blue)]
      : n === 2
        ? [slot(300, 880, 0.94, 330, 36, ink.blue), slot(780, 880, 0.94, 330, 36, ink.red)]
        : [
            slot(540, 660, 0.84, 340, 34, ink.blue),
            slot(295, 1095, 0.74, 300, 32, ink.red),
            slot(785, 1095, 0.74, 300, 32, ink.green),
          ],
  journey: (n) =>
    n <= 1
      ? [slot(540, 900, 1.15, 440, 40, ink.blue)]
      : n === 2
        ? [slot(310, 720, 0.9, 320, 36, ink.blue), slot(770, 1100, 0.9, 320, 36, ink.green)]
        : [
            slot(235, 630, 0.66, 275, 31, ink.blue),
            slot(540, 920, 0.66, 290, 31, ink.green),
            slot(845, 1205, 0.66, 275, 31, ink.red),
          ],
  beforeAfter: (n) =>
    n <= 1
      ? [slot(540, 900, 1.15, 440, 40, ink.blue)]
      : n === 2
        ? [slot(540, 690, 0.94, 420, 38, ink.red), slot(540, 1120, 0.94, 420, 38, ink.green)]
        : [
            slot(540, 650, 0.82, 340, 34, ink.red),
            slot(295, 1090, 0.74, 300, 32, ink.green),
            slot(785, 1090, 0.74, 300, 32, ink.green),
          ],
  comparison: (n) =>
    n <= 1
      ? [slot(540, 900, 1.15, 440, 40, ink.blue)]
      : n === 2
        ? [slot(300, 870, 0.95, 330, 36, ink.blue), slot(780, 870, 0.95, 330, 36, ink.red)]
        : [
            slot(540, 650, 0.84, 340, 34, ink.blue),
            slot(290, 1090, 0.75, 300, 32, ink.red),
            slot(790, 1090, 0.75, 300, 32, ink.green),
          ],
  inside: (n) =>
    n <= 1
      ? [slot(540, 900, 1.15, 440, 40, ink.green)]
      : n === 2
        ? [slot(540, 700, 1.0, 420, 38, ink.green), slot(540, 1140, 0.82, 400, 36, ink.blue)]
        : [
            slot(540, 650, 0.86, 340, 34, ink.green),
            slot(295, 1090, 0.73, 300, 32, ink.blue),
            slot(785, 1090, 0.73, 300, 32, ink.red),
          ],
  derivation: (n) =>
    n <= 1
      ? [slot(540, 890, 1.12, 440, 40, ink.red)]
      : n === 2
        ? [slot(540, 700, 0.88, 420, 38, ink.red), slot(540, 1110, 0.88, 420, 38, ink.blue)]
        : [
            slot(540, 570, 0.62, 340, 32, ink.red),
            slot(540, 890, 0.62, 340, 32, ink.blue),
            slot(540, 1210, 0.62, 340, 32, ink.green),
          ],
  timeline: (n) =>
    n <= 1
      ? [slot(650, 890, 1.0, 400, 38, ink.blue)]
      : n === 2
        ? [slot(640, 720, 0.9, 380, 36, ink.blue), slot(640, 1090, 0.9, 380, 36, ink.green)]
        : [
            slot(650, 580, 0.64, 320, 32, ink.blue),
            slot(650, 870, 0.64, 320, 32, ink.green),
            slot(650, 1160, 0.64, 320, 32, ink.red),
          ],
};

const basePose = (time: number, i: number): Pose => ({
  dx: 0,
  dy: 5 * Math.sin(time * 1.7 + i * 1.25),
  scale: 1 + 0.012 * Math.sin(time * 1.9 + i),
  rotate: 1.4 * Math.sin(time * 1.25 + i * 0.9),
  opacity: 1,
  wipe: 1,
});

const focusAt = (count: number, act: number) =>
  count <= 1 ? 0 : (0.5 - 0.5 * Math.cos(2 * Math.PI * clamp01(act))) * (count - 1);
const focusWeight = (count: number, i: number, act: number, time: number) =>
  count <= 1 ? 0.55 + 0.45 * Math.sin(time * 3) : clamp01(1 - Math.abs(focusAt(count, act) - i));

const MOTIONS: Record<string, (args: MotionArgs) => Pose> = {
  pop: (a) => {
    const b = basePose(a.time, a.i);
    const hop = Math.sin(Math.PI * a.enter);
    return {
      ...b,
      dy: b.dy - 14 * hop + 5 * Math.sin(a.time * 2.5 + a.i),
      scale: 0.78 + 0.22 * backOut(a.enter) + 0.035 * hop,
      rotate: b.rotate + 3 * hop,
      opacity: clamp01(a.enter * 3),
    };
  },
  draw: (a) => {
    const b = basePose(a.time, a.i);
    const e = ease(safeProgress(a.frame, a.delay, 18));
    return {
      ...b,
      dy: b.dy + 5 * (1 - e),
      scale: 0.95 + 0.05 * e,
      wipe: safeProgress(a.frame, a.delay, 18),
    };
  },
  travel: (a) => {
    const b = basePose(a.time, a.i);
    return {
      ...b,
      dx: 9 * Math.sin(2 * Math.PI * a.act + a.i * 1.4),
      dy: b.dy - 6 * Math.abs(Math.sin(a.time * 2.4 + a.i * 0.9)),
      scale: 0.98 + 0.03 * Math.sin(Math.PI * a.act + a.i),
      rotate: b.rotate + 2 * Math.sin(a.time * 2.1 + a.i),
    };
  },
  transform: (a) => {
    const b = basePose(a.time, a.i);
    const e = Math.sin(Math.PI * a.act);
    return {
      ...b,
      dx: (a.i % 2 ? 1 : -1) * 4 * e,
      dy: b.dy - 4 * e,
      scale: 1 + 0.08 * e + 0.02 * Math.sin(a.time * 2.3 + a.i),
      rotate: b.rotate + (a.i % 2 ? -1 : 1) * 5 * Math.sin(2 * Math.PI * a.act),
    };
  },
  countdown: (a) => {
    const b = basePose(a.time, a.i);
    return {
      ...b,
      dy: b.dy - 4 * Math.sin(Math.PI * a.act),
      scale: 1 + 0.025 * Math.sin(a.time * 3 + a.i) + 0.02 * Math.sin(Math.PI * a.act),
    };
  },
  highlight: (a) => {
    const b = basePose(a.time, a.i);
    const weight = focusWeight(a.count, a.i, a.act, a.time);
    return {
      ...b,
      dy: b.dy - 5 * weight,
      scale: 1 + 0.055 * weight + 0.015 * Math.sin(a.time * 2.6 + a.i),
    };
  },
  split: (a) => {
    const b = basePose(a.time, a.i);
    const nx = a.slot.x - CENTER_X;
    const ny = a.slot.y - CENTER_Y;
    const len = Math.hypot(nx, ny) || 1;
    const push = a.count === 1 ? 0 : 20 * Math.sin(Math.PI * a.act) + 4 * (0.5 + 0.5 * Math.sin(a.time * 2.2 + a.i));
    return {
      ...b,
      dx: (nx / len) * push,
      dy: b.dy + (ny / len) * push,
      scale: 1 + 0.025 * Math.sin(Math.PI * a.act),
      rotate: b.rotate + Math.sign(nx) * 5 * Math.sin(Math.PI * a.act),
    };
  },
  zoom: (a) => {
    const b = basePose(a.time, a.i);
    const e = easeOut(a.act);
    const amount = a.count > 1 && a.i > 0 ? 0.07 : 0.13;
    return {
      ...b,
      dy: b.dy - 4 * e,
      scale: 1 + amount * e + 0.015 * Math.sin(a.time * 2.4 + a.i),
      rotate: b.rotate - 1.5 * (1 - e),
    };
  },
  simulate: (a) => {
    const b = basePose(a.time, a.i);
    return {
      ...b,
      dy: b.dy - 13 * Math.abs(Math.sin(a.time * 2.8 + a.i * 1.1)),
      scale: 1 + 0.025 * Math.sin(a.time * 3.1 + a.i),
      rotate: b.rotate + 3.2 * Math.sin(a.time * 2.3 + a.i * 0.8),
    };
  },
  changeState: (a) => {
    const b = basePose(a.time, a.i);
    const pulse = Math.sin(Math.PI * a.act);
    return {
      ...b,
      dy: b.dy - 4 * pulse,
      scale: 1 + 0.1 * pulse + 0.02 * Math.sin(a.time * 2.8 + a.i),
      rotate: b.rotate + 2.5 * Math.sin(2 * Math.PI * a.act),
    };
  },
  orbit: (a) => {
    const b = basePose(a.time, a.i);
    return {
      ...b,
      dy: b.dy + 4 * Math.sin(a.time * 2.1 + a.i),
      scale: 1 + 0.02 * Math.sin(a.time * 2.6 + a.i),
      rotate: b.rotate + 6 * Math.sin(2 * Math.PI * a.act + a.i * 0.7),
    };
  },
  pulse: (a) => {
    const b = basePose(a.time, a.i);
    const pulse = 0.5 + 0.5 * Math.sin(a.time * 3.2 + a.i * 0.7);
    return {
      ...b,
      dy: b.dy + 4 * Math.sin(a.time * 2 + a.i),
      scale: 1 + 0.045 * pulse + 0.02 * Math.sin(Math.PI * a.act),
    };
  },
  reveal: (a) => {
    const b = basePose(a.time, a.i);
    const e = ease(safeProgress(a.frame, a.delay, 14));
    return {
      ...b,
      dy: b.dy + 30 * (1 - e),
      scale: 0.94 + 0.06 * e,
      rotate: b.rotate + 3 * (1 - e) * (a.i % 2 ? 1 : -1),
      opacity: e,
    };
  },
  swap: (a) => {
    const b = basePose(a.time, a.i);
    const s = a.count <= 1 ? 0.5 + 0.5 * Math.sin(a.time * 2.5) : Math.sin(Math.PI * a.act);
    return {
      ...b,
      dx: (a.i % 2 ? 1 : -1) * 6 * s,
      dy: b.dy + 4 * Math.sin(a.time * 2 + a.i),
      scale: 1 + 0.03 * s,
      rotate: b.rotate + (a.i % 2 ? 1 : -1) * 4 * s,
    };
  },
  rise: (a) => {
    const b = basePose(a.time, a.i);
    const e = easeOut(safeProgress(a.frame, a.delay, 18));
    return {
      ...b,
      dy: b.dy + 34 * (1 - e),
      scale: 0.96 + 0.04 * e,
      opacity: clamp01(e * 1.4),
    };
  },
  trace: (a) => {
    const b = basePose(a.time, a.i);
    const weight = focusWeight(a.count, a.i, a.act, a.time);
    return {
      ...b,
      dy: b.dy - 4 * weight,
      scale: 1 + 0.05 * weight + 0.015 * Math.sin(a.time * 2.6 + a.i),
    };
  },
};

const SPARKLE_D = "M 0 -1 Q 0.14 -0.14 1 0 Q 0.14 0.14 0 1 Q -0.14 0.14 -1 0 Q -0.14 -0.14 0 -1 Z";

function Sparkle({ x, y, size, color, rotate = 0, opacity = 1 }: { x: number; y: number; size: number; color: string; rotate?: number; opacity?: number }) {
  return <path d={SPARKLE_D} transform={`translate(${x} ${y}) rotate(${rotate}) scale(${size})`} fill={color} opacity={opacity} />;
}

function sampleQuadratic(p0: Point, p1: Point, p2: Point, steps = 26): Point[] {
  return Array.from({ length: steps + 1 }, (_, i) => {
    const t = i / steps;
    const u = 1 - t;
    return {
      x: u * u * p0.x + 2 * u * t * p1.x + t * t * p2.x,
      y: u * u * p0.y + 2 * u * t * p1.y + t * t * p2.y,
    };
  });
}

function quadPoint(p0: Point, control: Point, p1: Point, t: number): Point {
  const u = 1 - t;
  return {
    x: u * u * p0.x + 2 * u * t * control.x + t * t * p1.x,
    y: u * u * p0.y + 2 * u * t * control.y + t * t * p1.y,
  };
}

function pointOnPolyline(points: Point[], t: number): Point {
  const tt = clamp01(t) * (points.length - 1);
  const i = Math.floor(tt);
  const j = Math.min(points.length - 1, i + 1);
  const local = tt - i;
  return { x: mix(points[i].x, points[j].x, local), y: mix(points[i].y, points[j].y, local) };
}

function DashedLine({ x1, y1, x2, y2, color, width, draw, seed = 0, segments }: { x1: number; y1: number; x2: number; y2: number; color: string; width: number; draw: number; seed?: number; segments?: number }) {
  const n = segments ?? Math.max(6, Math.round(Math.hypot(x2 - x1, y2 - y1) / 26));
  return (
    <>
      {Array.from({ length: n }, (_, k) => {
        if (k % 2) return null;
        const a = k / n;
        const b = Math.min(1, (k + 0.58) / n);
        return (
          <Line
            key={k}
            x1={mix(x1, x2, a)}
            y1={mix(y1, y2, a)}
            x2={mix(x1, x2, b)}
            y2={mix(y1, y2, b)}
            color={color}
            width={width}
            draw={clamp01(draw * (n + 1) - k)}
            seed={seed + k}
          />
        );
      })}
    </>
  );
}

function DashedCurve({ points, color, width, draw, seed = 0 }: { points: Point[]; color: string; width: number; draw: number; seed?: number }) {
  const n = Math.max(1, points.length - 1);
  return (
    <>
      {points.slice(0, -1).map((p, k) => {
        if (k % 2) return null;
        const q = points[Math.min(points.length - 1, k + 1)];
        return (
          <Line
            key={k}
            x1={p.x}
            y1={p.y}
            x2={q.x}
            y2={q.y}
            color={color}
            width={width}
            draw={clamp01(draw * (n + 1) - k)}
            seed={seed + k}
          />
        );
      })}
    </>
  );
}

function CurvedArrow({ x1, y1, c1x, c1y, c2x, c2y, x2, y2, color, width, draw, seed = 0 }: { x1: number; y1: number; c1x: number; c1y: number; c2x: number; c2y: number; x2: number; y2: number; color: string; width: number; draw: number; seed?: number }) {
  const d = `M ${x1} ${y1} C ${c1x} ${c1y} ${c2x} ${c2y} ${x2} ${y2}`;
  const angle = Math.atan2(y2 - c2y, x2 - c2x);
  const head = 18;
  const h1 = { x: x2 - head * Math.cos(angle + 0.5), y: y2 - head * Math.sin(angle + 0.5) };
  const h2 = { x: x2 - head * Math.cos(angle - 0.5), y: y2 - head * Math.sin(angle - 0.5) };
  const lineDraw = clamp01(draw / 0.82);
  const headDraw = clamp01((draw - 0.8) / 0.2);
  return (
    <>
      <Path d={d} color={color} width={width} draw={lineDraw} seed={seed} />
      <Line x1={x2} y1={y2} x2={h1.x} y2={h1.y} color={color} width={width} draw={headDraw} seed={seed + 1} />
      <Line x1={x2} y1={y2} x2={h2.x} y2={h2.y} color={color} width={width} draw={headDraw} seed={seed + 2} />
    </>
  );
}

function TravelDot({ a, b, time, offset = 0, color, radius = 8 }: { a: Point; b: Point; time: number; offset?: number; color: string; radius?: number }) {
  const t = (time * 0.32 + offset) % 1;
  return <circle cx={mix(a.x, b.x, t)} cy={mix(a.y, b.y, t)} r={radius} fill={color} opacity={0.88} />;
}

function groupCenter(slots: Slot[]): Point {
  if (!slots.length) return { x: CENTER_X, y: CENTER_Y };
  return slots.reduce((acc, s) => ({ x: acc.x + s.x / slots.length, y: acc.y + s.y / slots.length }), { x: 0, y: 0 });
}

function spread(slots: Slot[]): Point {
  if (slots.length < 2) return { x: 0, y: 0 };
  const xs = slots.map((s) => s.x);
  const ys = slots.map((s) => s.y);
  return { x: Math.max(...xs) - Math.min(...xs), y: Math.max(...ys) - Math.min(...ys) };
}

function orbitSize(slots: Slot[]) {
  const center = groupCenter(slots);
  const sp = spread(slots);
  const maxRx = Math.max(190, Math.min(center.x - 110, 970 - center.x));
  const maxRy = Math.max(150, Math.min(center.y - 460, 1360 - center.y));
  const rx = slots.length === 1 ? 250 : clampRange(Math.max(260, sp.x / 2 + 170), 240, Math.min(360, maxRx));
  const ry = slots.length === 1 ? 190 : clampRange(Math.max(180, sp.y / 2 + 150), 170, Math.min(300, maxRy));
  return { cx: center.x, cy: center.y, rx: Math.min(rx, maxRx), ry: Math.min(ry, maxRy) };
}

function ObjectArt({ object, drawProgress }: { object: StoryObject; drawProgress: number }) {
  if (object.asset === "custom") {
    return (
      <g>
        {object.paths?.map((path, i) => {
          const fill = path.fill.trim();
          const lower = fill.toLowerCase();
          const outlined = lower === "none" || lower === "#ffffff" || lower === "#fafaf7";
          return (
            <path
              key={i}
              d={path.d}
              fill={fill}
              stroke={outlined ? ink.black : "none"}
              strokeWidth={outlined ? 5 : undefined}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          );
        })}
      </g>
    );
  }
  const asset = object.asset === "planet" && /\bearth\b/i.test(object.label) ? "globe" : object.asset;
  return <Art asset={asset} progress={drawProgress} state={object.state} />;
}

function AnalogyBackdrop({ s }: PartProps) {
  if (!s.slots.length) return null;
  const draw = safeProgress(s.frame, 0, 22);
  const haloY = s.slots.length === 1 ? 900 : 890;
  const haloW = s.slots.length === 1 ? 620 : 760;
  const haloH = s.slots.length === 1 ? 560 : 660;
  return (
    <>
      <Oval cx={CENTER_X} cy={haloY} w={haloW} h={haloH} color={ink.faint} width={3} draw={draw} seed={1001} />
      {s.slots.length === 2 ? (
        <DashedLine x1={s.slots[0].x} y1={s.slots[0].y} x2={s.slots[1].x} y2={s.slots[1].y} color={ink.faint} width={3} draw={safeProgress(s.frame, 4, 20)} seed={1010} />
      ) : null}
      {s.slots.length === 3 ? (
        <>
          <DashedLine x1={s.slots[0].x} y1={s.slots[0].y} x2={s.slots[1].x} y2={s.slots[1].y} color={ink.faint} width={3} draw={safeProgress(s.frame, 4, 20)} seed={1011} />
          <DashedLine x1={s.slots[0].x} y1={s.slots[0].y} x2={s.slots[2].x} y2={s.slots[2].y} color={ink.faint} width={3} draw={safeProgress(s.frame, 8, 20)} seed={1012} />
        </>
      ) : null}
      <Sparkle x={180} y={590} size={20 + 6 * Math.sin(s.time * 1.4)} color={ink.blue} rotate={s.time * 22} opacity={draw * 0.8} />
      <Sparkle x={900} y={1210} size={18 + 5 * Math.sin(s.time * 1.2 + 1)} color={ink.red} rotate={-s.time * 18} opacity={draw * 0.75} />
    </>
  );
}

function SystemConnectors({ s }: PartProps) {
  if (!s.slots.length) return null;
  if (s.slots.length === 1) {
    const sl = s.slots[0];
    const a = s.time * 1.8;
    return (
      <>
        <Oval cx={sl.x} cy={sl.y} w={480 * sl.scale} h={380 * sl.scale} color={ink.faint} width={3} draw={safeProgress(s.frame, 4, 18)} seed={2200} />
        <circle cx={sl.x + 240 * sl.scale * Math.cos(a)} cy={sl.y + 190 * sl.scale * Math.sin(a)} r={9} fill={ink.blue} opacity={0.85} />
      </>
    );
  }
  const edges: [number, number][] = s.slots.length === 2 ? [[0, 1]] : [[0, 1], [0, 2], [1, 2]];
  return (
    <>
      {edges.map(([ai, bi], i) => {
        const a = s.slots[ai];
        const b = s.slots[bi];
        return (
          <g key={i}>
            <DashedLine x1={a.x} y1={a.y} x2={b.x} y2={b.y} color={ink.faint} width={3.5} draw={safeProgress(s.frame, 4 + i * 3, 18)} seed={2210 + i} />
            <TravelDot a={a} b={b} time={s.time} offset={i * 0.27} color={a.accent} radius={8} />
            <TravelDot a={a} b={b} time={s.time} offset={i * 0.27 + 0.5} color={b.accent} radius={6} />
          </g>
        );
      })}
    </>
  );
}

function SimulationBackdrop({ s }: PartProps) {
  if (!s.slots.length) return null;
  const draw = safeProgress(s.frame, 0, 20);
  const waveDraw = safeProgress(s.frame, 6, 26);
  const phase = (s.time * 0.22) % 1;
  const phase2 = (phase + 0.5) % 1;
  return (
    <>
      <Line x1={130} y1={470} x2={950} y2={470} color={ink.faint} width={3} draw={draw} seed={1101} />
      <Line x1={130} y1={1360} x2={950} y2={1360} color={ink.faint} width={3} draw={draw} seed={1102} />
      {[160, 540, 920].map((x, i) => (
        <Line key={i} x1={x} y1={462} x2={x} y2={478} color={ink.faint} width={2.5} draw={draw} seed={1110 + i} />
      ))}
      <Path
        d="M 150 510 C 220 452 290 568 360 510 C 430 452 500 568 570 510 C 640 452 710 568 780 510 C 845 458 895 556 930 510"
        color={ink.blue}
        width={3}
        draw={waveDraw}
        seed={1120}
      />
      <circle cx={150 + 780 * phase} cy={510 + 24 * Math.sin(phase * Math.PI * 6)} r={8} fill={ink.blue} opacity={0.85 * waveDraw} />
      <circle cx={150 + 780 * phase2} cy={510 + 24 * Math.sin(phase2 * Math.PI * 6)} r={7} fill={ink.red} opacity={0.75 * waveDraw} />
      <SystemConnectors s={s} />
    </>
  );
}

function JourneyBackdrop({ s }: PartProps) {
  if (!s.slots.length) return null;
  const route =
    s.slots.length === 3
      ? [
          ...sampleQuadratic(s.slots[0], { x: 470, y: 720 }, s.slots[1], 20),
          ...sampleQuadratic(s.slots[1], { x: 760, y: 1010 }, s.slots[2], 20).slice(1),
        ]
      : s.slots.length === 2
        ? sampleQuadratic(s.slots[0], { x: 640, y: 760 }, s.slots[1], 28)
        : sampleQuadratic({ x: 180, y: 1180 }, { x: 300, y: 780 }, s.slots[0], 26);
  const dot = pointOnPolyline(route, (s.time * 0.22) % 1);
  const trail = pointOnPolyline(route, ((s.time * 0.22) + 0.03) % 1);
  const draw = safeProgress(s.frame, 0, 20);
  return (
    <>
      {s.slots.map((sl, i) => (
        <Oval key={i} cx={sl.x} cy={sl.y} w={320 * sl.scale} h={320 * sl.scale} color={sl.accent} width={2.5} draw={safeProgress(s.frame, i * 3, 16)} seed={1200 + i} />
      ))}
      <DashedCurve points={route} color={ink.blue} width={4} draw={safeProgress(s.frame, 4, 24)} seed={1210} />
      <circle cx={trail.x} cy={trail.y} r={5} fill={ink.red} opacity={0.45 * draw} />
      <circle cx={dot.x} cy={dot.y} r={10} fill={ink.red} opacity={draw} />
    </>
  );
}

function BeforeAfterBackdrop({ s }: PartProps) {
  if (!s.slots.length) return null;
  if (s.slots.length === 1) {
    const dot = quadPoint({ x: 380, y: 1210 }, { x: 540, y: 1265 }, { x: 700, y: 1210 }, (s.time * 0.35) % 1);
    return (
      <>
        <CurvedArrow x1={380} y1={1210} c1x={450} c1y={1265} c2x={630} c2y={1265} x2={700} y2={1210} color={ink.blue} width={4} draw={safeProgress(s.frame, 4, 20)} seed={1300} />
        <circle cx={dot.x} cy={dot.y} r={7} fill={ink.red} opacity={safeProgress(s.frame, 8, 14)} />
      </>
    );
  }
  const top = s.slots[0];
  const bottom = s.slots[1];
  const topLabelY = top.y + ART_RADIUS * top.scale + LABEL_GAP;
  const bottomArtTop = bottom.y - ART_RADIUS * bottom.scale;
  const y1 = clampRange(topLabelY + 26, TOP_SAFE + 10, 900);
  const y2 = Math.max(y1 + 26, Math.min(955, bottomArtTop - 14));
  const draw = safeProgress(s.frame, 8, 18);
  return (
    <>
      <Arrow x1={CENTER_X} y1={y1} x2={CENTER_X} y2={y2} color={ink.blue} width={5} draw={draw} seed={1301} />
      <TravelDot a={{ x: CENTER_X, y: y1 }} b={{ x: CENTER_X, y: y2 }} time={s.time} color={ink.red} radius={6} />
    </>
  );
}

function ComparisonBackdrop({ s }: PartProps) {
  if (!s.slots.length) return null;
  const draw = safeProgress(s.frame, 4, 20);
  if (s.slots.length === 2) {
    return (
      <>
        <DashedLine x1={CENTER_X} y1={760} x2={CENTER_X} y2={1050} color={ink.faint} width={3} draw={draw} seed={1400} />
        <TravelDot a={s.slots[0]} b={s.slots[1]} time={s.time} color={ink.blue} radius={6} />
        <TravelDot a={s.slots[0]} b={s.slots[1]} time={s.time} offset={0.5} color={ink.red} radius={5} />
      </>
    );
  }
  if (s.slots.length === 3) {
    return (
      <>
        <DashedLine x1={CENTER_X} y1={930} x2={CENTER_X} y2={1310} color={ink.faint} width={3} draw={draw} seed={1401} />
        <TravelDot a={s.slots[0]} b={s.slots[1]} time={s.time} color={ink.blue} radius={6} />
        <TravelDot a={s.slots[0]} b={s.slots[2]} time={s.time} offset={0.5} color={ink.red} radius={6} />
      </>
    );
  }
  const sl = s.slots[0];
  return (
    <>
      <CurvedArrow x1={sl.x - 180 * sl.scale} y1={sl.y - 60} c1x={sl.x - 230 * sl.scale} c1y={sl.y - 150} c2x={sl.x - 220 * sl.scale} c2y={sl.y + 130} x2={sl.x - 150 * sl.scale} y2={sl.y + 80} color={ink.blue} width={4} draw={draw} seed={1402} />
      <CurvedArrow x1={sl.x + 180 * sl.scale} y1={sl.y + 60} c1x={sl.x + 230 * sl.scale} c1y={sl.y + 150} c2x={sl.x + 220 * sl.scale} c2y={sl.y - 130} x2={sl.x + 150 * sl.scale} y2={sl.y - 80} color={ink.red} width={4} draw={draw} seed={1405} />
    </>
  );
}

function InsideBackdrop({ s }: PartProps) {
  if (!s.slots.length) return null;
  const main = s.slots[0];
  const draw = safeProgress(s.frame, 0, 18);
  const details = s.slots.slice(1);
  return (
    <>
      <Oval cx={main.x} cy={main.y} w={320 * main.scale} h={320 * main.scale} color={ink.green} width={3.5} draw={draw} seed={1499} />
      {Array.from({ length: 12 }, (_, k) => {
        const a = (k * Math.PI) / 6;
        const r1 = 152 * main.scale;
        const r2 = 170 * main.scale;
        return (
          <Line
            key={k}
            x1={main.x + Math.cos(a) * r1}
            y1={main.y + Math.sin(a) * r1}
            x2={main.x + Math.cos(a) * r2}
            y2={main.y + Math.sin(a) * r2}
            color={ink.faint}
            width={2.5}
            draw={safeProgress(s.frame, 4 + k, 14)}
            seed={1500 + k}
          />
        );
      })}
      {details.map((detail, i) => {
        const dx = detail.x - main.x;
        const dy = detail.y - main.y;
        const len = Math.hypot(dx, dy) || 1;
        const ux = dx / len;
        const uy = dy / len;
        const a = { x: main.x + ux * (160 * main.scale + 6), y: main.y + uy * (160 * main.scale + 6) };
        const b = { x: detail.x - ux * (ART_RADIUS * detail.scale + 10), y: detail.y - uy * (ART_RADIUS * detail.scale + 10) };
        if (Math.hypot(b.x - a.x, b.y - a.y) < 16) return null;
        return (
          <g key={i}>
            <DashedLine x1={a.x} y1={a.y} x2={b.x} y2={b.y} color={ink.faint} width={3} draw={safeProgress(s.frame, 6 + i * 3, 16)} seed={1510 + i} />
            <TravelDot a={a} b={b} time={s.time} offset={i * 0.37} color={ink.green} radius={7} />
          </g>
        );
      })}
    </>
  );
}

function DerivationBackdrop({ s }: PartProps) {
  if (!s.slots.length) return null;
  const draw = safeProgress(s.frame, 0, 18);
  return (
    <>
      {Array.from({ length: 7 }, (_, i) => (
        <Line key={i} x1={100} y1={510 + i * 135} x2={980} y2={510 + i * 135} color={ink.faint} width={2} draw={draw} seed={1600 + i} />
      ))}
      <Line x1={150} y1={490} x2={150} y2={1340} color={ink.red} width={3.5} draw={safeProgress(s.frame, 2, 18)} seed={1610} />
      {s.slots.slice(1).map((sl, i) => {
        const prev = s.slots[i];
        const y1 = prev.y + ART_RADIUS * prev.scale + LABEL_GAP + 24;
        const y2 = sl.y - ART_RADIUS * sl.scale - 10;
        if (y2 - y1 < 16) return null;
        return (
          <g key={i}>
            <Arrow x1={CENTER_X} y1={y1} x2={CENTER_X} y2={y2} color={ink.blue} width={4} draw={safeProgress(s.frame, 8 + i * 4, 16)} seed={1620 + i} />
            <TravelDot a={{ x: CENTER_X, y: y1 }} b={{ x: CENTER_X, y: y2 }} time={s.time} offset={i * 0.4} color={ink.red} radius={6} />
          </g>
        );
      })}
    </>
  );
}

function TimelineBackdrop({ s }: PartProps) {
  if (!s.slots.length) return null;
  const ys = s.slots.map((sl) => sl.y);
  const y0 = s.slots.length === 1 ? ys[0] - 150 : Math.min(...ys);
  const y1 = s.slots.length === 1 ? ys[0] + 150 : Math.max(...ys);
  const draw = safeProgress(s.frame, 0, 16);
  const advance = safeProgress(s.frame, 4, Math.min(26, Math.max(12, s.dur * 0.45)));
  return (
    <>
      <Line x1={180} y1={y0} x2={180} y2={y1} color={ink.faint} width={6} draw={draw} seed={1700} />
      <Line x1={180} y1={y0} x2={180} y2={y1} color={ink.blue} width={5} draw={advance} seed={1701} />
      {s.slots.map((sl, i) => (
        <Line key={i} x1={212} y1={sl.y} x2={sl.x - 120 * sl.scale} y2={sl.y} color={ink.faint} width={2.5} draw={safeProgress(s.frame, 4 + i * 3, 14)} seed={1710 + i} />
      ))}
      <circle cx={180} cy={mix(y0, y1, s.act)} r={8} fill={ink.blue} opacity={draw} />
    </>
  );
}

const FORMAT_BACKDROPS: Record<string, React.FC<PartProps>> = {
  analogy: AnalogyBackdrop,
  simulation: SimulationBackdrop,
  journey: JourneyBackdrop,
  beforeAfter: BeforeAfterBackdrop,
  comparison: ComparisonBackdrop,
  inside: InsideBackdrop,
  derivation: DerivationBackdrop,
  timeline: TimelineBackdrop,
};

function AnalogyForeground({ s }: PartProps) {
  if (s.slots.length < 2) return null;
  const y = s.slots.length === 2 ? 870 : 905;
  const draw = safeProgress(s.frame, 8, 14);
  return (
    <g opacity={draw}>
      <Oval cx={CENTER_X} cy={y} w={104} h={64} color={ink.blue} width={4} draw={draw} seed={1800} />
      <Label x={CENTER_X} y={y + 1} text="like" size={34} color={ink.blue} weight={700} draw={safeProgress(s.frame, 11, 10)} />
    </g>
  );
}

function JourneyForeground({ s }: PartProps) {
  return (
    <>
      {s.slots.map((sl, i) => {
        const bx = clampRange(sl.x + ART_RADIUS * sl.scale + 30, 120, 960);
        const by = sl.y - ART_RADIUS * sl.scale - 12;
        const draw = safeProgress(s.frame, 8 + i * 3, 12);
        return (
          <g key={i}>
            <Oval cx={bx} cy={by} w={46} h={46} color={sl.accent} width={3.5} draw={draw} seed={1810 + i} />
            <Label x={bx} y={by + 1} text={String(i + 1)} size={24} color={sl.accent} weight={700} draw={safeProgress(s.frame, 11 + i * 3, 10)} />
          </g>
        );
      })}
    </>
  );
}

function BeforeAfterForeground({ s }: PartProps) {
  const n = s.slots.length;
  const beforeY = n === 1 ? 760 : n === 2 ? 640 : 600;
  const afterY = n === 1 ? 1010 : n === 2 ? 1070 : 1035;
  const size = n === 3 ? 30 : 32;
  const textW = units("before") * size + 12;
  const d1 = safeProgress(s.frame, 4, 12);
  const d2 = safeProgress(s.frame, 8, 12);
  return (
    <>
      <g opacity={d1}>
        <Label x={SAFE_X} y={beforeY} text="before" size={size} color={ink.red} weight={700} anchor="start" draw={d1} />
        <Line x1={SAFE_X} y1={beforeY + size * 0.8} x2={SAFE_X + textW} y2={beforeY + size * 0.8} color={ink.red} width={3} draw={safeProgress(s.frame, 7, 12)} seed={1820} />
      </g>
      <g opacity={d2}>
        <Label x={SAFE_X} y={afterY} text="after" size={size} color={ink.green} weight={700} anchor="start" draw={d2} />
        <Line x1={SAFE_X} y1={afterY + size * 0.8} x2={SAFE_X + textW} y2={afterY + size * 0.8} color={ink.green} width={3} draw={safeProgress(s.frame, 11, 12)} seed={1821} />
      </g>
    </>
  );
}

function ComparisonForeground({ s }: PartProps) {
  if (s.slots.length < 2) return null;
  const y = s.slots.length === 2 ? 870 : 905;
  const draw = safeProgress(s.frame, 8, 14);
  return (
    <g opacity={draw}>
      <Oval cx={CENTER_X} cy={y} w={88} h={60} color={ink.red} width={4} draw={draw} seed={1830} />
      <Label x={CENTER_X} y={y + 1} text="vs" size={32} color={ink.red} weight={700} draw={safeProgress(s.frame, 11, 10)} />
    </g>
  );
}

function DerivationForeground({ s }: PartProps) {
  if (!s.slots.length) return null;
  const last = s.slots[s.slots.length - 1];
  const cx = clampRange(last.x + ART_RADIUS * last.scale + 42, 160, 940);
  const cy = clampRange(last.y - ART_RADIUS * last.scale - 22, TOP_SAFE + 40, 1100);
  const draw = safeProgress(s.frame, Math.min(s.dur * 0.45, 20), 14);
  return (
    <>
      <Line x1={cx - 18} y1={cy} x2={cx - 4} y2={cy + 16} color={ink.green} width={6} draw={clamp01(draw / 0.45)} seed={1840} />
      <Line x1={cx - 4} y1={cy + 16} x2={cx + 24} y2={cy - 22} color={ink.green} width={6} draw={clamp01((draw - 0.4) / 0.6)} seed={1841} />
    </>
  );
}

function TimelineForeground({ s }: PartProps) {
  return (
    <>
      {s.slots.map((sl, i) => {
        const draw = safeProgress(s.frame, 5 + i * 3, 12);
        return (
          <g key={i}>
            <Oval cx={180} cy={sl.y} w={58} h={58} color={sl.accent} width={4} draw={draw} seed={1850 + i} />
            <Label x={180} y={sl.y + 1} text={String(i + 1)} size={26} color={sl.accent} weight={700} draw={safeProgress(s.frame, 8 + i * 3, 10)} />
          </g>
        );
      })}
    </>
  );
}

const FORMAT_FOREGROUNDS: Record<string, React.FC<PartProps>> = {
  analogy: AnalogyForeground,
  simulation: None,
  journey: JourneyForeground,
  beforeAfter: BeforeAfterForeground,
  comparison: ComparisonForeground,
  inside: None,
  derivation: DerivationForeground,
  timeline: TimelineForeground,
};

function FocusRings({ s }: PartProps) {
  return (
    <>
      {s.slots.map((sl, i) => {
        const appear = clamp01(s.frame / 10);
        const weight = focusWeight(s.slots.length, i, s.act, s.time);
        if (weight * appear <= 0.02) return null;
        return (
          <g key={i} opacity={(0.25 + 0.65 * weight) * appear} transform={`translate(${sl.x} ${sl.y}) scale(${1 + 0.04 * weight + 0.015 * Math.sin(s.time * 3 + i)})`}>
            <Oval cx={0} cy={0} w={332 * sl.scale} h={332 * sl.scale} color={ink.blue} width={5} draw={1} seed={2000 + i} />
            <Oval cx={0} cy={0} w={356 * sl.scale} h={356 * sl.scale} color={sl.accent} width={3} draw={1} seed={2010 + i} />
          </g>
        );
      })}
    </>
  );
}

function PulseBackdrop({ s }: PartProps) {
  return (
    <>
      {s.slots.flatMap((sl, i) =>
        [0, 1].map((k) => {
          const phase = (s.time * 0.55 + i * 0.27 + k * 0.5) % 1;
          const opacity = (1 - phase) * 0.5 * clamp01(s.frame / 8);
          if (opacity <= 0.01) return null;
          return (
            <g key={`${i}-${k}`} transform={`translate(${sl.x} ${sl.y}) scale(${0.92 + 0.36 * phase})`} opacity={opacity}>
              <Oval cx={0} cy={0} w={300 * sl.scale} h={300 * sl.scale} color={sl.accent} width={4} draw={1} seed={2020 + i * 10 + k} />
            </g>
          );
        }),
      )}
    </>
  );
}

function OrbitBackdrop({ s }: PartProps) {
  if (!s.slots.length) return null;
  const o = orbitSize(s.slots);
  const draw = safeProgress(s.frame, 0, 20);
  const a1 = s.time * 1.4;
  const a2 = a1 + Math.PI;
  return (
    <>
      <Oval cx={o.cx} cy={o.cy} w={o.rx * 2} h={o.ry * 2} color={ink.blue} width={3.5} draw={draw} seed={2030} />
      <circle cx={o.cx + o.rx * Math.cos(a1)} cy={o.cy + o.ry * Math.sin(a1)} r={10} fill={ink.blue} opacity={0.9 * draw} />
      <circle cx={o.cx + o.rx * Math.cos(a2)} cy={o.cy + o.ry * Math.sin(a2)} r={8} fill={ink.red} opacity={0.9 * draw} />
    </>
  );
}

function TraceBackdrop({ s }: PartProps) {
  if (!s.slots.length) return null;
  const draw = safeProgress(s.frame, 2, 20);
  let dot: Point = { x: s.slots[0].x, y: s.slots[0].y };
  if (s.slots.length === 1) {
    const sl = s.slots[0];
    const a = s.time * 2.2;
    dot = { x: sl.x + 190 * sl.scale * Math.cos(a), y: sl.y + 150 * sl.scale * Math.sin(a) };
  } else {
    const t = focusAt(s.slots.length, s.act);
    const seg = Math.min(s.slots.length - 2, Math.floor(t));
    const local = clamp01(t - seg);
    dot = { x: mix(s.slots[seg].x, s.slots[seg + 1].x, local), y: mix(s.slots[seg].y, s.slots[seg + 1].y, local) };
  }
  return (
    <>
      <FocusRings s={s} />
      {s.slots.length > 1 ? (
        s.slots.slice(1).map((sl, i) => (
          <DashedLine key={i} x1={s.slots[i].x} y1={s.slots[i].y} x2={sl.x} y2={sl.y} color={ink.blue} width={3.5} draw={draw} seed={2040 + i} />
        ))
      ) : (
        <Oval cx={s.slots[0].x} cy={s.slots[0].y} w={380 * s.slots[0].scale} h={300 * s.slots[0].scale} color={ink.blue} width={3.5} draw={draw} seed={2049} />
      )}
      <circle cx={dot.x} cy={dot.y} r={10} fill={ink.red} opacity={draw} />
    </>
  );
}

function SwapBackdrop({ s }: PartProps) {
  if (!s.slots.length) return null;
  const draw1 = safeProgress(s.frame, 4, 22);
  const draw2 = safeProgress(s.frame, 10, 22);
  if (s.slots.length === 2 && Math.abs(s.slots[0].y - s.slots[1].y) < 60) {
    const y = 1148;
    const topA = { x: 330, y };
    const topB = { x: 750, y };
    const botA = { x: 750, y: y + 48 };
    const botB = { x: 330, y: y + 48 };
    const p1 = quadPoint(topA, { x: 540, y: y - 66 }, topB, (s.time * 0.36) % 1);
    const p2 = quadPoint(botA, { x: 540, y: y + 114 }, botB, (s.time * 0.36 + 0.5) % 1);
    return (
      <>
        <CurvedArrow x1={topA.x} y1={topA.y} c1x={430} c1y={y - 48} c2x={650} c2y={y - 48} x2={topB.x} y2={topB.y} color={ink.blue} width={4} draw={draw1} seed={2050} />
        <CurvedArrow x1={botA.x} y1={botA.y} c1x={650} c1y={y + 96} c2x={430} c2y={y + 96} x2={botB.x} y2={botB.y} color={ink.red} width={4} draw={draw2} seed={2053} />
        <circle cx={p1.x} cy={p1.y} r={7} fill={ink.blue} opacity={draw1} />
        <circle cx={p2.x} cy={p2.y} r={7} fill={ink.red} opacity={draw2} />
      </>
    );
  }
  if (s.slots.length === 2 && Math.abs(s.slots[0].x - s.slots[1].x) < 60) {
    const topY = s.slots[0].y;
    const botY = s.slots[1].y;
    const x1 = 852;
    const x2 = 900;
    const a1 = { x: x1, y: topY + 70 };
    const b1 = { x: x1, y: botY - 70 };
    const a2 = { x: x2, y: botY - 70 };
    const b2 = { x: x2, y: topY + 70 };
    const p1 = quadPoint(a1, { x: x1 + 70, y: (a1.y + b1.y) / 2 }, b1, (s.time * 0.36) % 1);
    const p2 = quadPoint(a2, { x: x2 + 70, y: (a2.y + b2.y) / 2 }, b2, (s.time * 0.36 + 0.5) % 1);
    return (
      <>
        <CurvedArrow x1={a1.x} y1={a1.y} c1x={x1 + 50} c1y={a1.y + 50} c2x={x1 + 50} c2y={b1.y - 50} x2={b1.x} y2={b1.y} color={ink.blue} width={4} draw={draw1} seed={2056} />
        <CurvedArrow x1={a2.x} y1={a2.y} c1x={x2 + 50} c1y={a2.y - 50} c2x={x2 + 50} c2y={b2.y + 50} x2={b2.x} y2={b2.y} color={ink.red} width={4} draw={draw2} seed={2059} />
        <circle cx={p1.x} cy={p1.y} r={7} fill={ink.blue} opacity={draw1} />
        <circle cx={p2.x} cy={p2.y} r={7} fill={ink.red} opacity={draw2} />
      </>
    );
  }
  const o = orbitSize(s.slots);
  return (
    <>
      <Oval cx={o.cx} cy={o.cy} w={o.rx * 2} h={o.ry * 2} color={ink.blue} width={4} draw={draw1} seed={2062} />
      <circle cx={o.cx + o.rx * Math.cos(s.time * 1.4)} cy={o.cy + o.ry * Math.sin(s.time * 1.4)} r={9} fill={ink.blue} opacity={draw1} />
      <circle cx={o.cx + o.rx * Math.cos(s.time * 1.4 + Math.PI)} cy={o.cy + o.ry * Math.sin(s.time * 1.4 + Math.PI)} r={9} fill={ink.red} opacity={draw1} />
    </>
  );
}

function SplitBackdrop({ s }: PartProps) {
  if (!s.slots.length) return null;
  const sp = spread(s.slots);
  const draw = safeProgress(s.frame, 4, 18);
  if (s.slots.length === 1 || sp.x >= sp.y) {
    const topY = Math.max(TOP_SAFE + 22, Math.min(...s.slots.map((sl) => sl.y - ART_RADIUS * sl.scale)) - 42);
    const cx = groupCenter(s.slots).x;
    return (
      <>
        <Arrow x1={cx - 34} y1={topY} x2={cx - 180} y2={topY} color={ink.blue} width={4} draw={draw} seed={2070} />
        <Arrow x1={cx + 34} y1={topY} x2={cx + 180} y2={topY} color={ink.red} width={4} draw={draw} seed={2071} />
      </>
    );
  }
  const cy = groupCenter(s.slots).y;
  return (
    <>
      <Arrow x1={900} y1={cy + 42} x2={900} y2={cy - 42} color={ink.blue} width={4} draw={draw} seed={2072} />
      <Arrow x1={950} y1={cy - 42} x2={950} y2={cy + 42} color={ink.red} width={4} draw={draw} seed={2073} />
    </>
  );
}

function RiseBackdrop({ s }: PartProps) {
  return (
    <>
      {s.slots.map((sl, i) => {
        const delay = i * 3;
        const x = sl.x - ART_RADIUS * sl.scale - 32;
        const y1 = sl.y + 58;
        const y2 = sl.y - 58;
        const draw = safeProgress(s.frame, delay + 2, 14);
        return (
          <g key={i}>
            <Arrow x1={x} y1={y1} x2={x} y2={y2} color={ink.blue} width={4} draw={draw} seed={2080 + i} />
            <circle cx={x} cy={mix(y1, y2, (s.time * 0.65 + i * 0.31) % 1)} r={6} fill={ink.red} opacity={draw * 0.9} />
          </g>
        );
      })}
    </>
  );
}

function ZoomBackdrop({ s }: PartProps) {
  const draw = safeProgress(s.frame, 4, 18);
  return (
    <>
      {s.slots.map((sl, i) => {
        const half = 172 * sl.scale;
        const arm = 26 * sl.scale;
        const pulse = 1 + 0.012 * Math.sin(s.time * 2.2 + i);
        return (
          <g key={i} transform={`translate(${sl.x} ${sl.y}) scale(${pulse})`} opacity={0.85}>
            {[[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sy], k) => (
              <g key={k}>
                <Line x1={sx * half} y1={sy * half} x2={sx * (half - arm)} y2={sy * half} color={ink.blue} width={4} draw={draw} seed={2090 + i * 8 + k * 2} />
                <Line x1={sx * half} y1={sy * half} x2={sx * half} y2={sy * (half - arm)} color={ink.blue} width={4} draw={draw} seed={2091 + i * 8 + k * 2} />
              </g>
            ))}
          </g>
        );
      })}
    </>
  );
}

function HaloBackdrop({ s }: PartProps) {
  return (
    <>
      {s.slots.map((sl, i) => {
        const draw = safeProgress(s.frame, i * 3 + 2, 16);
        return (
          <g key={i} transform={`rotate(${s.time * 22 + i * 25} ${sl.x} ${sl.y})`} opacity={0.65 * clamp01(draw)}>
            {Array.from({ length: 8 }, (_, k) => {
              const a = (k * Math.PI) / 4;
              const r1 = 172 * sl.scale;
              const r2 = 188 * sl.scale;
              return (
                <Line
                  key={k}
                  x1={sl.x + Math.cos(a) * r1}
                  y1={sl.y + Math.sin(a) * r1}
                  x2={sl.x + Math.cos(a) * r2}
                  y2={sl.y + Math.sin(a) * r2}
                  color={sl.accent}
                  width={3.5}
                  draw={draw}
                  seed={2100 + i * 10 + k}
                />
              );
            })}
          </g>
        );
      })}
    </>
  );
}

function PopBackdrop({ s }: PartProps) {
  return (
    <>
      {s.slots.map((sl, i) => {
        const delay = i * 3;
        const draw = safeProgress(s.frame, delay + 5, 12);
        const fade = 1 - safeProgress(s.frame, delay + 12, 14);
        if (fade <= 0.01) return null;
        return (
          <g key={i} opacity={fade * 0.85}>
            {Array.from({ length: 6 }, (_, k) => {
              const a = (k * Math.PI) / 3 + 0.2;
              const r1 = 168 * sl.scale;
              const r2 = 206 * sl.scale;
              return (
                <Line
                  key={k}
                  x1={sl.x + Math.cos(a) * r1}
                  y1={sl.y + Math.sin(a) * r1}
                  x2={sl.x + Math.cos(a) * r2}
                  y2={sl.y + Math.sin(a) * r2}
                  color={sl.accent}
                  width={4}
                  draw={draw}
                  seed={2120 + i * 8 + k}
                />
              );
            })}
          </g>
        );
      })}
    </>
  );
}

function TravelBackdrop({ s }: PartProps) {
  if (!s.slots.length || s.format === "journey" || s.format === "simulation") return null;
  if (s.slots.length === 1) {
    const sl = s.slots[0];
    const draw = safeProgress(s.frame, 4, 18);
    const a = s.time * 1.6;
    return (
      <>
        <Oval cx={sl.x} cy={sl.y} w={440 * sl.scale} h={320 * sl.scale} color={ink.faint} width={3} draw={draw} seed={2140} />
        <circle cx={sl.x + 220 * sl.scale * Math.cos(a)} cy={sl.y + 160 * sl.scale * Math.sin(a)} r={9} fill={ink.blue} opacity={draw} />
      </>
    );
  }
  return (
    <>
      {s.slots.slice(1).map((sl, i) => {
        const prev = s.slots[i];
        return (
          <g key={i}>
            <DashedLine x1={prev.x} y1={prev.y} x2={sl.x} y2={sl.y} color={ink.blue} width={3.5} draw={safeProgress(s.frame, 4 + i * 3, 18)} seed={2141 + i} />
            <TravelDot a={prev} b={sl} time={s.time} offset={i * 0.33} color={ink.red} radius={8} />
            <TravelDot a={prev} b={sl} time={s.time} offset={i * 0.33 + 0.5} color={ink.blue} radius={6} />
          </g>
        );
      })}
    </>
  );
}

function SimulateBackdrop({ s }: PartProps) {
  if (s.format === "simulation") return null;
  return <SystemConnectors s={s} />;
}

const ACTION_BACKDROPS: Record<string, React.FC<PartProps>> = {
  pop: PopBackdrop,
  travel: TravelBackdrop,
  transform: HaloBackdrop,
  countdown: PulseBackdrop,
  highlight: FocusRings,
  split: SplitBackdrop,
  zoom: ZoomBackdrop,
  simulate: SimulateBackdrop,
  changeState: HaloBackdrop,
  orbit: OrbitBackdrop,
  pulse: PulseBackdrop,
  swap: SwapBackdrop,
  rise: RiseBackdrop,
  trace: TraceBackdrop,
};

function CountdownTimer({ s }: PartProps) {
  const draw = safeProgress(s.frame, 2, 14);
  const ticks = safeProgress(s.frame, 6, 14);
  const angle = -Math.PI / 2 + 2 * Math.PI * clamp01(s.p);
  const r = 44;
  return (
    <g transform={`translate(880 560) scale(${1 + 0.025 * Math.sin(s.time * 4)})`}>
      <Oval cx={0} cy={0} w={r * 2} h={r * 2} color={ink.black} width={5} draw={draw} seed={2300} />
      {Array.from({ length: 12 }, (_, k) => {
        const a = (k * Math.PI) / 6;
        const r1 = k % 3 === 0 ? r * 0.72 : r * 0.82;
        const r2 = r * 0.92;
        return (
          <Line
            key={k}
            x1={Math.cos(a) * r1}
            y1={Math.sin(a) * r1}
            x2={Math.cos(a) * r2}
            y2={Math.sin(a) * r2}
            color={ink.black}
            width={k % 3 === 0 ? 3 : 2}
            draw={ticks}
            seed={2310 + k}
          />
        );
      })}
      <line x1={0} y1={0} x2={Math.cos(angle) * r * 0.62} y2={Math.sin(angle) * r * 0.62} stroke={ink.red} strokeWidth={5} strokeLinecap="round" />
      <circle cx={Math.cos(angle) * r * 0.86} cy={Math.sin(angle) * r * 0.86} r={6} fill={ink.red} />
      <circle cx={0} cy={0} r={5} fill={ink.black} />
    </g>
  );
}

function HighlightPointer({ s }: PartProps) {
  return (
    <>
      {s.slots.map((sl, i) => {
        const weight = focusWeight(s.slots.length, i, s.act, s.time) * clamp01(s.frame / 10);
        if (weight <= 0.02) return null;
        const y2 = Math.max(TOP_SAFE + 26, sl.y - ART_RADIUS * sl.scale - 22);
        const y1 = Math.max(TOP_SAFE + 8, y2 - 36);
        return (
          <g key={i} opacity={weight * 0.9}>
            <Arrow x1={sl.x} y1={y1} x2={sl.x} y2={y2} color={ink.blue} width={4} draw={1} seed={2320 + i} />
          </g>
        );
      })}
    </>
  );
}

function ChangeSparkles({ s }: PartProps) {
  return (
    <>
      {s.slots.map((sl, i) => {
        const delay = i * 3;
        const t = safeProgress(s.frame, delay + 6, 20);
        const pulse = Math.sin(Math.PI * t);
        const size = 13 + 11 * pulse;
        const x = clampRange(sl.x + ART_RADIUS * sl.scale + 18, 130, 950);
        const y = clampRange(sl.y - ART_RADIUS * sl.scale - 18, TOP_SAFE + 40, 1100);
        return (
          <g key={i} opacity={0.75 + 0.25 * Math.sin(s.time * 3 + i)}>
            <Sparkle x={x} y={y} size={size} color={s.action === "changeState" ? ink.red : sl.accent} rotate={s.time * 26 + i * 35} />
            {i === 0 ? <Sparkle x={x - 36} y={y + 28} size={size * 0.55} color={sl.accent} rotate={-s.time * 20} /> : null}
          </g>
        );
      })}
    </>
  );
}

const ACTION_FOREGROUNDS: Record<string, React.FC<PartProps>> = {
  countdown: CountdownTimer,
  highlight: HighlightPointer,
  transform: ChangeSparkles,
  changeState: ChangeSparkles,
};

type FigureProps = {
  object: StoryObject;
  slot: Slot;
  pose: Pose;
  artDraw: number;
  labelDraw: number;
  underlineDraw: number;
  clipId: string;
  seed: number;
};

function ObjectFigure({ object, slot, pose, artDraw, labelDraw, underlineDraw, clipId, seed }: FigureProps) {
  const label = cleanLabel(object.label);
  const size = fit(label, slot.labelSize, slot.labelWidth);
  const restY = slot.y + ART_RADIUS * slot.scale + LABEL_GAP;
  const shiftX = pose.dx * 0.7;
  const shiftY = pose.dy * 0.55 + ART_RADIUS * slot.scale * (pose.scale - 1);
  const underlineWidth = Math.min(slot.labelWidth, units(label) * size + 16);
  return (
    <>
      <g opacity={pose.opacity} transform={`translate(${slot.x + pose.dx} ${slot.y + pose.dy}) rotate(${pose.rotate}) scale(${slot.scale * pose.scale})`}>
        {pose.wipe < 0.999 ? (
          <>
            <defs>
              <clipPath id={clipId}>
                <rect x={-172} y={-172} width={344 * pose.wipe} height={344} />
              </clipPath>
            </defs>
            <g clipPath={`url(#${clipId})`}>
              <ObjectArt object={object} drawProgress={artDraw} />
            </g>
          </>
        ) : (
          <ObjectArt object={object} drawProgress={artDraw} />
        )}
      </g>
      {label ? (
        <g transform={`translate(${shiftX} ${shiftY})`}>
          <Label x={slot.x} y={restY} text={label} size={size} weight={600} color={ink.black} draw={labelDraw} />
          <Line
            x1={slot.x - underlineWidth / 2}
            y1={restY + size * 0.78}
            x2={slot.x + underlineWidth / 2}
            y2={restY + size * 0.78}
            color={slot.accent}
            width={3.5}
            draw={underlineDraw}
            seed={seed}
          />
        </g>
      ) : null}
    </>
  );
}

export function Scene({ beat, duration }: { beat: StoryBeat; duration: number }) {
  const frame = useCurrentFrame();
  const rawId = useId();
  const uid = rawId.replace(/[^a-zA-Z0-9_-]/g, "");
  const dur = Math.max(1, Math.floor(duration));
  const p = clamp01(frame / Math.max(1, dur - 1));
  const act = ease(p);
  const time = frame / 30;
  const objects = beat.objects.slice(0, 3);
  const count = objects.length;
  const format = Object.prototype.hasOwnProperty.call(LAYOUTS, beat.format) ? beat.format : "analogy";
  const action = Object.prototype.hasOwnProperty.call(MOTIONS, beat.action) ? beat.action : "reveal";
  const slots = LAYOUTS[format](count).slice(0, count);
  const state: SceneState = { slots, frame, dur, time, p, act, format, action };
  if (!count) return <Canvas>{null}</Canvas>;
  const enterDur = Math.max(6, Math.min(15, dur * 0.22));
  const Backdrop = FORMAT_BACKDROPS[format] ?? None;
  const Foreground = FORMAT_FOREGROUNDS[format] ?? None;
  const ActionBg = ACTION_BACKDROPS[action] ?? None;
  const ActionFg = ACTION_FOREGROUNDS[action] ?? None;
  return (
    <Canvas>
      <Backdrop s={state} />
      <ActionBg s={state} />
      {objects.map((object, i) => {
        const sl = slots[i];
        if (!sl) return null;
        const delay = action === "swap" ? 0 : i * (count === 3 ? 2.5 : 3);
        const enter = safeProgress(frame, delay, enterDur);
        const pose = (MOTIONS[action] ?? MOTIONS.reveal)({ ...state, i, count, slot: sl, delay, enter });
        const artDraw = p;
        const labelStart = delay + (action === "draw" || action === "rise" ? 8 : action === "reveal" ? 4 : 3);
        const labelDraw = safeProgress(frame, labelStart, 11);
        const underlineDraw = safeProgress(frame, labelStart + 6, 10);
        return (
          <ObjectFigure
            key={`${i}-${object.asset}-${object.label}`}
            object={object}
            slot={sl}
            pose={pose}
            artDraw={artDraw}
            labelDraw={labelDraw}
            underlineDraw={underlineDraw}
            clipId={`${uid}-clip-${i}`}
            seed={300 + i}
          />
        );
      })}
      <Foreground s={state} />
      <ActionFg s={state} />
    </Canvas>
  );
}
