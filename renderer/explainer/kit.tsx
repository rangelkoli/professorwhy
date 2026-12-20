import React from "react";
import { AbsoluteFill, Easing, interpolate, staticFile } from "remotion";
import { loadFont } from "@remotion/fonts";
import { evolvePath } from "@remotion/paths";
import rough from "roughjs";

loadFont({ family: "Shantell Sans", url: staticFile("ShantellSans.woff2"), weight: "300 800" });

export const W = 1080;
export const H = 1920;
export const font = "'Shantell Sans', sans-serif";
export const ink = {
  black: "oklch(0.25 0.01 260)",
  blue: "oklch(0.5 0.18 258)",
  red: "oklch(0.54 0.2 27)",
  green: "oklch(0.5 0.13 150)",
  faint: "oklch(0.25 0.01 260 / 0.3)",
  paper: "#fbfaf5",
};

export const progress = (frame: number, start: number, length = 20) =>
  interpolate(frame, [start, start + length], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: Easing.inOut(Easing.cubic),
  });

export const Board: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <AbsoluteFill style={{ background: ink.paper, color: ink.black, fontFamily: font }}>{children}</AbsoluteFill>
);

export const Canvas: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} style={{ position: "absolute", inset: 0 }}>
    {children}
  </svg>
);

const gen = rough.generator();
type Pen = { color?: string; width?: number; fill?: string; draw?: number; seed?: number };
const seedOf = (...n: number[]) => 1 + (Math.abs(Math.round(n.reduce((a, v, i) => a + v * (7 + i * 6), 0))) % 100000);
const opts = ({ color = ink.black, width = 3, fill, seed }: Pen, fallbackSeed: number) => ({
  stroke: color, strokeWidth: width, roughness: 1.4, bowing: 1.2, seed: seed ?? fallbackSeed,
  ...(fill ? { fill, fillStyle: "hachure", hachureGap: 9, fillWeight: 1.4 } : {}),
});

const Strokes: React.FC<{ drawable: Parameters<typeof gen.toPaths>[0]; draw?: number }> = ({ drawable, draw = 1 }) => (
  <>
    {gen.toPaths(drawable).map((p, i) => {
      const filled = p.fill && p.fill !== "none";
      return (
        <path key={i} d={p.d} stroke={p.stroke} strokeWidth={p.strokeWidth} fill={filled ? p.fill : "none"}
          strokeLinecap="round" strokeLinejoin="round"
          {...(filled ? { opacity: draw } : evolvePath(Math.max(0, Math.min(1, draw)), p.d))} />
      );
    })}
  </>
);

export const Box: React.FC<Pen & { x: number; y: number; w: number; h: number }> = ({ x, y, w, h, ...pen }) => (
  <Strokes drawable={gen.rectangle(x, y, w, h, opts(pen, seedOf(x, y, w, h)))} draw={pen.draw} />
);

export const Oval: React.FC<Pen & { cx: number; cy: number; w: number; h: number }> = ({ cx, cy, w, h, ...pen }) => (
  <Strokes drawable={gen.ellipse(cx, cy, w, h, opts(pen, seedOf(cx, cy, w, h)))} draw={pen.draw} />
);

export const Line: React.FC<Pen & { x1: number; y1: number; x2: number; y2: number }> = ({ x1, y1, x2, y2, ...pen }) => (
  <Strokes drawable={gen.line(x1, y1, x2, y2, opts(pen, seedOf(x1, y1, x2, y2)))} draw={pen.draw} />
);

export const Arrow: React.FC<Pen & { x1: number; y1: number; x2: number; y2: number }> = ({ x1, y1, x2, y2, ...pen }) => {
  const a = Math.atan2(y2 - y1, x2 - x1);
  const head = 18;
  const tip = (da: number) => [x2 - head * Math.cos(a + da), y2 - head * Math.sin(a + da)] as const;
  const [ax, ay] = tip(0.45);
  const [bx, by] = tip(-0.45);
  const d = pen.draw ?? 1;
  return (
    <>
      <Line x1={x1} y1={y1} x2={x2} y2={y2} {...pen} draw={Math.min(1, d / 0.8)} />
      <Line x1={x2} y1={y2} x2={ax} y2={ay} {...pen} draw={(d - 0.8) / 0.2} />
      <Line x1={x2} y1={y2} x2={bx} y2={by} {...pen} draw={(d - 0.8) / 0.2} />
    </>
  );
};

export const Path: React.FC<Pen & { d: string }> = ({ d, ...pen }) => (
  <Strokes drawable={gen.path(d, opts(pen, seedOf(d.length)))} draw={pen.draw} />
);

export const Label: React.FC<{
  x: number; y: number; text: string; size?: number; color?: string; draw?: number;
  anchor?: "start" | "middle" | "end"; weight?: number;
}> = ({ x, y, text, size = 36, color = ink.black, draw = 1, anchor = "middle", weight = 500 }) => (
  <text x={x} y={y} fontFamily={font} fontSize={size} fontWeight={weight} fill={color} textAnchor={anchor} dominantBaseline="middle">
    {text.slice(0, Math.round(Math.max(0, Math.min(1, draw)) * text.length))}
  </text>
);
