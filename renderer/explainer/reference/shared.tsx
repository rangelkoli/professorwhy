import React from "react";
import { Arrow, Box, Label, Line, Oval, W, ink, progress } from "../kit";

export const values = [3, 8, 12, 17, 21, 26, 30, 38, 42, 47, 53, 59, 64, 70, 76];
export const LAST = values.length - 1;
export const MID = 7;
export const TARGET = 53;

export const CELL = 54;
export const PITCH = 61;
export const ROW_Y = 980;
export const COMPARE_Y = 660;
export const BRACKET_OFFSET = 88;
export const LIST_LEFT = (W - LAST * PITCH - CELL) / 2;
export const LIST_RIGHT = W - LIST_LEFT;

const VERDICT_X = 356;
const COPY_X = 426;
const SIGN_X = 520;
const TARGET_X = 618;

const NEVER = 100000;

export const cellX = (i: number) => LIST_LEFT + i * PITCH;
export const cellMid = (i: number) => cellX(i) + CELL / 2;
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;

export const Cell: React.FC<{
  i: number; y: number; draw?: number; gone?: number; hit?: number; dx?: number; dy?: number;
}> = ({ i, y, draw = 1, gone = 0, hit = 0, dx = 0, dy = 0 }) => {
  if (draw <= 0) return null;
  const x = cellX(i);
  const strike = Math.min(1, gone / 0.5);
  const fade = Math.max(0, (gone - 0.5) / 0.5);
  return (
    <g transform={`translate(${dx} ${dy + fade * 12})`} opacity={1 - fade * 0.8}>
      <rect x={x} y={y} width={CELL} height={CELL} fill={ink.paper} opacity={draw} />
      <Box x={x} y={y} w={CELL} h={CELL} draw={draw} seed={i + 11} />
      <Label x={x + CELL / 2} y={y + CELL / 2 + 2} text={String(values[i])} size={32} draw={draw} />
      {hit > 0 ? <Box x={x} y={y} w={CELL} h={CELL} color={ink.green} width={5} draw={hit} seed={i + 41} /> : null}
      {strike > 0 ? (
        <Line x1={x + 8} y1={y + CELL - 6} x2={x + CELL - 8} y2={y + 6} width={4} draw={strike} seed={i + 71} />
      ) : null}
    </g>
  );
};

export const Bracket: React.FC<{
  lo: number; hi: number; y: number; draw?: number; label?: string; labelDraw?: number;
}> = ({ lo, hi, y, draw = 1, label, labelDraw = 1 }) => {
  if (draw <= 0) return null;
  const x1 = cellX(lo);
  const x2 = cellX(hi) + CELL;
  return (
    <>
      <Line x1={x1} y1={y - 14} x2={x1} y2={y} width={4} draw={Math.min(1, draw * 5)} seed={5} />
      <Line x1={x1} y1={y} x2={x2} y2={y} width={4} draw={draw} seed={6} />
      {draw > 0.9 ? <Line x1={x2} y1={y} x2={x2} y2={y - 14} width={4} draw={(draw - 0.9) * 10} seed={7} /> : null}
      {label ? <Label x={(x1 + x2) / 2} y={y + 42} text={label} size={32} draw={labelDraw} /> : null}
    </>
  );
};

export const TargetCard: React.FC<{
  y?: number; value: number; draw?: number; labelDraw?: number; scale?: number;
}> = ({ y = COMPARE_Y, value, draw = 1, labelDraw = draw, scale = 1 }) => {
  if (draw <= 0) return null;
  return (
    <>
      <g transform={`translate(${TARGET_X} ${y}) scale(${scale})`}>
        <Box x={-42} y={-32} w={84} h={64} color={ink.green} width={4} draw={draw} seed={23} />
        <Label x={0} y={2} text={String(value)} size={42} color={ink.green} weight={700} draw={draw} />
      </g>
      <Label x={TARGET_X + 65} y={y + 2} text="target" color={ink.green} anchor="start" draw={labelDraw} />
    </>
  );
};

export const Ring: React.FC<{ i: number; y: number; draw: number; opacity?: number }> = ({ i, y, draw, opacity = 1 }) =>
  draw <= 0 || opacity <= 0 ? null : (
    <g opacity={opacity}>
      <Oval cx={cellMid(i)} cy={y + CELL / 2} w={68} h={80} color={ink.red} width={5} draw={draw} seed={31} />
    </g>
  );

export const Look: React.FC<{
  frame: number; i: number; y?: number; compareY?: number; at: number; copyAt: number; signAt: number;
  sign: string; verdict: string; verdictAt?: number; markOut?: number; outAt?: number;
}> = ({
  frame, i, y = ROW_Y, compareY = COMPARE_Y, at, copyAt, signAt, sign, verdict, verdictAt = signAt,
  markOut = NEVER, outAt = NEVER,
}) => {
  const arrow = progress(frame, at, 14);
  const ring = progress(frame, at + 8, 16);
  const fly = progress(frame, copyAt, 16);
  const markOpacity = 1 - progress(frame, Math.min(markOut, outAt), 10);
  const opacity = 1 - progress(frame, outAt, 10);
  return (
    <>
      {arrow > 0 && markOpacity > 0 ? (
        <g opacity={markOpacity}>
          <Arrow x1={SIGN_X} y1={compareY + 50} x2={cellMid(i)} y2={y - 20} color={ink.red} width={4} draw={arrow} />
        </g>
      ) : null}
      <Ring i={i} y={y} draw={ring} opacity={markOpacity} />
      {fly > 0 && opacity > 0 ? (
        <g opacity={opacity}>
          <Label x={mix(cellMid(i), COPY_X, fly)} y={mix(y + CELL / 2 + 2, compareY + 2, fly)} text={String(values[i])}
            size={mix(32, 46, fly)} color={ink.red} weight={700} />
          <Label x={SIGN_X} y={compareY + 2} text={sign} size={48} weight={700} draw={progress(frame, signAt, 8)} />
          <Label x={VERDICT_X} y={compareY + 2} text={verdict} color={ink.red} anchor="end" draw={progress(frame, verdictAt, 14)} />
        </g>
      ) : null}
    </>
  );
};

export const Check: React.FC<{ x: number; y: number; draw: number }> = ({ x, y, draw }) =>
  draw <= 0 ? null : (
    <>
      <Line x1={x - 20} y1={y} x2={x - 5} y2={y + 17} color={ink.green} width={7} draw={Math.min(1, draw / 0.4)} seed={51} />
      {draw > 0.4 ? (
        <Line x1={x - 5} y1={y + 17} x2={x + 24} y2={y - 20} color={ink.green} width={7} draw={(draw - 0.4) / 0.6} seed={52} />
      ) : null}
    </>
  );
