import type { ReactNode } from "react";

const INK = "#172c46";
const BLUE = "#3165df";
const CREAM = "#fff8e7";
const RED = "#e95339";
const MINT = "#8fe3bd";
const GOLD = "#ffcb48";
const WHITE = "#ffffff";
const SKY = "#9dcffc";
const PALE_BLUE = "#e6efff";
const PEACH = "#ffdfae";
const SKIN = "#ffd7ae";
const CORAL = "#ffd7c9";
const MINT_PALE = "#d9f6e7";
const SHADOW = "#e1dac7";
const TAU = Math.PI * 2;

export type ArtProps = {
  asset: string;
  progress: number;
  state?: string;
};

type Ctx = {
  p: number;
  state?: string;
};

type LabelProps = {
  x: number;
  y: number;
  size?: number;
  fill?: string;
  weight?: number;
  anchor?: "start" | "middle" | "end";
  children: ReactNode;
};

const clamp01 = (value: number) =>
  Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0;

const ease = (value: number) => 0.5 - 0.5 * Math.cos(Math.PI * value);

const between = (value: number, from: number, to: number) =>
  ease(clamp01((value - from) / Math.max(0.0001, to - from)));

const backOut = (value: number) => {
  const c = 1.70158;
  const x = value - 1;
  return 1 + (c + 1) * x * x * x + c * x * x;
};

const popIn = (value: number) => 0.84 + 0.16 * backOut(value);

const dash = (value: number) => ({
  pathLength: 1,
  strokeDasharray: 1,
  strokeDashoffset: 1 - clamp01(value),
});

const valueText = (state: string | undefined, fallback: string) => {
  const clean = state?.trim().replace(/\s+/g, " ");
  if (!clean) return fallback;
  return clean.length <= 10 ? clean : `${clean.slice(0, 9)}…`;
};

const fitTextSize = (text: string, maxWidth: number, start: number) =>
  Math.min(start, Math.floor(maxWidth / (Math.max(1, text.length) * 0.72)));

const isFreshMilk = (state: string | undefined) => {
  const clean = state?.trim().toLowerCase() ?? "";
  return !clean.includes("expired") && !clean.includes("stale");
};

function Label({ x, y, size = 24, fill = INK, weight = 800, anchor = "middle", children }: LabelProps) {
  return (
    <text x={x} y={y} fontSize={size} fontWeight={weight} fill={fill} stroke="none" textAnchor={anchor}>
      {children}
    </text>
  );
}

function Spark({ x, y, r, fill = GOLD, rotate = 0 }: { x: number; y: number; r: number; fill?: string; rotate?: number }) {
  return (
    <path
      d="M0 -1 Q.14 -.14 1 0 Q.14 .14 0 1 Q-.14 .14 -1 0 Q-.14 -.14 0 -1 Z"
      transform={`translate(${x} ${y}) rotate(${rotate}) scale(${r})`}
      fill={fill}
      stroke="none"
    />
  );
}

function Ground({ y = 128, rx = 96, ry = 9 }: { y?: number; rx?: number; ry?: number }) {
  return <ellipse cx={0} cy={y} rx={rx} ry={ry} fill={SHADOW} stroke="none" />;
}

function Milk({ p, state }: Ctx) {
  const fresh = isFreshMilk(state);
  const lift = 4 * Math.sin(Math.PI * p);
  const tilt = (fresh ? 1.5 : -3) * Math.sin(Math.PI * p);
  const stamp = between(p, 0.25, 0.8);
  const ring = between(p, 0.15, 0.9);
  return (
    <>
      <Ground y={132} rx={90} ry={8} />
      <g transform={`translate(0 ${-lift}) rotate(${tilt})`}>
        <path d="M-82 -38 L-40 -100 H62 L86 -38 V86 H-82 Z" fill={WHITE} />
        <path d="M-82 -38 L-40 -100 H62 L86 -38 Z" fill={PALE_BLUE} />
        <path d="M-40 -100 V-122 H54 V-100 Z" fill={SKY} />
        <path d="M-82 36 Q-42 8 -2 34 T86 36 V86 H-82 Z" fill={BLUE} />
        <path d="M-82 -38 H86" />
        <Label x={0} y={-6} size={34} fill={BLUE}>MILK</Label>
        <path d="M-22 8 Q-50 34 -22 44 Q6 34 -22 8 Z" fill={SKY} strokeWidth={5} />
        <rect x={-56} y={50} width={112} height={32} rx={10} fill={CREAM} strokeWidth={6} />
        <Label x={0} y={73} size={20}>JUN 14</Label>
        <g transform={`translate(0 96) scale(${popIn(stamp)})`}>
          <rect x={-58} y={-17} width={116} height={34} rx={17} fill={fresh ? MINT : RED} strokeWidth={6} />
          <Label x={0} y={6} size={18} fill={fresh ? INK : WHITE}>{fresh ? "FRESH" : "EXPIRED"}</Label>
        </g>
        {fresh ? (
          <path d="M58 -74 l12 13 24 -27" fill="none" stroke={MINT} strokeWidth={13} {...dash(ring)} />
        ) : (
          <g transform="translate(68 -74)">
            <circle r={24} fill={RED} strokeWidth={6} />
            <path d="M-9 -9 L9 9 M9 -9 L-9 9" stroke={WHITE} strokeWidth={6} {...dash(ring)} />
          </g>
        )}
        <Spark x={-102} y={-84} r={12 + 5 * Math.sin(Math.PI * p)} fill={fresh ? MINT : GOLD} rotate={18 * p} />
      </g>
    </>
  );
}

function Store({ p, state }: Ctx) {
  const value = valueText(state, "$");
  const size = fitTextSize(value, 62, 34);
  const e = ease(p);
  const lift = 5 * (1 - e);
  const panels = [-126, -86, -46, -6, 34];
  return (
    <>
      <Ground y={132} rx={110} ry={9} />
      <g transform={`translate(0 ${lift})`}>
        <rect x={-118} y={-44} width={180} height={150} rx={14} fill={PEACH} />
        <rect x={-100} y={16} width={58} height={54} rx={8} fill={SKY} />
        <path d="M-100 36 H-42 M-100 54 H-42" stroke={BLUE} strokeWidth={5} />
        <rect x={-22} y={24} width={50} height={82} rx={10} fill={BLUE} />
        <circle cx={16} cy={68} r={5} fill={GOLD} stroke="none" />
        <Label x={-28} y={4} size={25}>STORE</Label>
        <path d="M-84 10 H28" stroke={RED} strokeWidth={5} {...dash(e)} />
        {panels.map((x, i) => (
          <path key={x} d={`M${x} -90 H${x + 32} L${x + 38} -44 H${x - 4} Z`} fill={i % 2 === 0 ? RED : CREAM} strokeWidth={7} />
        ))}
        <g transform={`translate(92 60) rotate(${-8 * (1 - e)}) scale(${0.88 + 0.12 * backOut(e)})`}>
          <circle r={46} fill={GOLD} />
          <circle r={35} fill={CREAM} strokeWidth={5} />
          <Label x={0} y={size * 0.34} size={size}>{value}</Label>
        </g>
        <Spark x={-124} y={-102} r={11 + 4 * Math.sin(Math.PI * p)} fill={GOLD} rotate={20 * p} />
      </g>
    </>
  );
}

function Cache({ p, state }: Ctx) {
  const value = valueText(state, "COPY");
  const size = fitTextSize(value, 118, 50);
  const e = ease(p);
  const lift = 4 * Math.sin(Math.PI * p);
  const lights = [MINT, GOLD, RED];
  return (
    <>
      <Ground y={130} rx={104} ry={9} />
      <g transform={`translate(0 ${-lift})`}>
        <rect x={42} y={-112 + 10 * (1 - e)} width={68} height={42} rx={12} fill={GOLD} transform="rotate(7 76 -91)" />
        <rect x={-102} y={-100} width={204} height={188} rx={36} fill={INK} />
        <rect x={-114} y={-108} width={228} height={192} rx={36} fill={BLUE} />
        <path d="M-114 -52 H114" strokeWidth={6} />
        {lights.map((fill, i) => (
          <circle
            key={i}
            cx={-88 + i * 22}
            cy={-78}
            r={7}
            fill={fill}
            stroke="none"
            opacity={0.4 + 0.6 * (0.5 + 0.5 * Math.sin(TAU * (p + i / 3)))}
          />
        ))}
        <Label x={-6} y={-70} size={24} fill={WHITE}>CACHE</Label>
        <rect x={-90} y={-36} width={180} height={102} rx={20} fill={PALE_BLUE} strokeWidth={6} />
        <g transform={`translate(0 ${6 * (1 - e)}) scale(${0.9 + 0.1 * e})`}>
          <Label x={0} y={size * 0.34} size={size}>{value}</Label>
        </g>
        <path d="M-70 50 H70" stroke={BLUE} strokeWidth={5} {...dash(e)} />
        <path d={`M${-60 + 120 * e} -24 V 48`} stroke={WHITE} strokeWidth={6} opacity={0.6 * Math.sin(Math.PI * p)} />
        <Spark x={104} y={-102} r={12} fill={GOLD} rotate={24 * p} />
      </g>
    </>
  );
}

function Clock({ p }: Ctx) {
  const bob = 3 * Math.sin(Math.PI * p);
  return (
    <>
      <Ground y={128} rx={76} ry={9} />
      <g transform={`translate(0 ${-bob})`}>
        <rect x={-20} y={-130} width={40} height={24} rx={8} fill={GOLD} />
        <circle cx={-54} cy={-108} r={18} fill={RED} />
        <circle cx={54} cy={-108} r={18} fill={RED} />
        <circle r={98} fill={CREAM} />
        <circle r={80} fill={WHITE} stroke={BLUE} strokeWidth={6} />
        {Array.from({ length: 12 }, (_, i) => {
          const a = (i * TAU) / 12 - Math.PI / 2;
          const major = i % 3 === 0;
          const r1 = major ? 63 : 69;
          return (
            <path
              key={i}
              d={`M${Math.cos(a) * r1} ${Math.sin(a) * r1} L${Math.cos(a) * 74} ${Math.sin(a) * 74}`}
              strokeWidth={major ? 7 : 4}
            />
          );
        })}
        <g transform={`rotate(${p * 360})`}>
          <path d="M0 0 V-62" strokeWidth={9} />
          <circle cy={-62} r={7} fill={INK} stroke="none" />
        </g>
        <g transform={`rotate(${-120 + p * 30})`}>
          <path d="M0 0 V-42" stroke={BLUE} strokeWidth={12} />
        </g>
        <circle r={12} fill={RED} />
        <circle r={4} fill={CREAM} stroke="none" />
        <path d="M-102 24 Q-118 46 -98 66" stroke={RED} strokeWidth={6} {...dash(between(p, 0.1, 0.8))} />
        <Spark x={94} y={-62} r={10 + 4 * Math.sin(Math.PI * p)} fill={GOLD} rotate={p * 30} />
      </g>
    </>
  );
}

function Price({ p, state }: Ctx) {
  const value = valueText(state, "$");
  const size = fitTextSize(value, 132, 74);
  const e = ease(p);
  const swing = -7 + 14 * e;
  return (
    <>
      <path d="M90 -4 C116 -34 132 -42 138 -28" fill="none" stroke={BLUE} strokeWidth={6} {...dash(e)} />
      <g transform={`rotate(${swing}) scale(${0.92 + 0.08 * backOut(e)})`}>
        <path d="M-110 -62 H64 Q76 -62 86 -48 L116 0 L86 48 Q76 62 64 62 H-110 Q-122 62 -122 50 V-50 Q-122 -62 -110 -62 Z" fill={GOLD} />
        <path d="M-102 -44 H58 Q66 -44 74 -34 L94 0 L74 34 Q66 44 58 44 H-102 Q-110 44 -110 36 V-36 Q-110 -44 -102 -44 Z" fill={CREAM} strokeWidth={5} />
        <circle cx={78} cy={0} r={11} fill={WHITE} strokeWidth={6} />
        <Label x={-18} y={size * 0.34} size={size}>{value}</Label>
        <path d="M-96 36 H-30" stroke={RED} strokeWidth={6} {...dash(e)} />
      </g>
      <Spark x={-112} y={-104} r={13} fill={RED} rotate={24 * p} />
      <Spark x={112} y={96} r={10} fill={BLUE} rotate={-18 * p} />
    </>
  );
}

function Server({ p }: Ctx) {
  const e = ease(p);
  const active = e * 2;
  const racks = [0, 1, 2];
  return (
    <>
      <Ground y={130} rx={104} ry={9} />
      <g transform={`translate(0 ${-3 * Math.sin(Math.PI * p)})`}>
        {racks.map((i) => {
          const y = -112 + i * 74;
          const lit = Math.max(0, 1 - Math.abs(active - i));
          return (
            <g key={i} transform={`translate(0 ${y})`}>
              <rect x={-108} y={0} width={216} height={62} rx={16} fill={WHITE} />
              <rect x={-96} y={10} width={192} height={42} rx={10} fill={MINT} stroke="none" opacity={0.12 + 0.55 * lit} />
              <circle cx={-78} cy={31} r={8} fill={i === 0 ? RED : i === 1 ? GOLD : MINT} stroke="none" opacity={0.4 + 0.6 * (0.5 + 0.5 * Math.sin(TAU * (p + i / 3)))} />
              <circle cx={-52} cy={31} r={8} fill={i === 0 ? GOLD : i === 1 ? MINT : RED} stroke="none" opacity={0.4 + 0.6 * (0.5 + 0.5 * Math.sin(TAU * (p + i / 3 + 0.33)))} />
              <path d="M24 20 H78 M24 31 H78 M24 42 H62" strokeWidth={5} stroke={BLUE} />
            </g>
          );
        })}
        <path d="M112 -76 V94" stroke={BLUE} strokeWidth={5} {...dash(e)} />
        <circle cx={112} cy={-76 + 170 * e} r={9} fill={GOLD} stroke="none" />
        <Spark x={-122} y={-96} r={10} fill={MINT} rotate={18 * p} />
      </g>
    </>
  );
}

function Database({ p }: Ctx) {
  const e = ease(p);
  const spread = 4 * Math.sin(Math.PI * p);
  return (
    <>
      <Ground y={130} rx={96} ry={9} />
      <g transform={`translate(0 ${-3 * Math.sin(Math.PI * p)})`}>
        <path d="M-88 -82 V68 C-88 96 88 96 88 68 V-82 Z" fill={PALE_BLUE} />
        <path d="M-88 -42 C-88 -16 88 -16 88 -42" fill="none" />
        <path d="M-88 8 C-88 34 88 34 88 8" fill="none" />
        <ellipse cx={0} cy={-82} rx={88} ry={30} fill={SKY} />
        <path d="M-54 -94 Q0 -110 54 -94" fill="none" stroke={WHITE} strokeWidth={5} {...dash(e)} />
        <g transform={`translate(0 ${spread})`}>
          <circle cx={-52} cy={-28} r={6} fill={BLUE} stroke="none" />
          <circle cx={-52} cy={20} r={6} fill={MINT} stroke="none" />
          <circle cx={-52} cy={68} r={6} fill={GOLD} stroke="none" />
          <path d="M-28 -28 H44 M-28 20 H44 M-28 68 H44" stroke={WHITE} strokeWidth={6} {...dash(e)} />
        </g>
        <path d="M0 -110 V84" stroke={BLUE} strokeWidth={5} strokeDasharray="7 12" strokeDashoffset={-p * 38} />
        <circle cx={0} cy={-104 + 180 * e} r={10} fill={GOLD} strokeWidth={6} />
        <Spark x={104} y={-88} r={11} fill={RED} rotate={20 * p} />
      </g>
    </>
  );
}

function Laptop({ p }: Ctx) {
  const e = ease(p);
  const bars = [0.55, 0.85, 0.68, 0.95];
  const colors = [BLUE, MINT, GOLD, RED];
  return (
    <>
      <Ground y={118} rx={112} ry={9} />
      <g transform={`translate(0 ${-3 * Math.sin(Math.PI * p)})`}>
        <rect x={-102} y={-108} width={204} height={136} rx={18} fill={INK} />
        <rect x={-86} y={-92} width={172} height={104} rx={10} fill={PALE_BLUE} strokeWidth={5} />
        <rect x={-86} y={-92} width={172} height={24} rx={10} fill={BLUE} stroke="none" />
        <circle cx={-70} cy={-80} r={4} fill={RED} stroke="none" />
        <circle cx={-56} cy={-80} r={4} fill={GOLD} stroke="none" />
        <circle cx={-42} cy={-80} r={4} fill={MINT} stroke="none" />
        {bars.map((h, i) => {
          const bh = 46 * h * (0.18 + 0.82 * between(p, 0.1 + i * 0.12, 0.55 + i * 0.12));
          return <rect key={i} x={-66 + i * 30} y={-bh} width={18} height={Math.max(2, bh)} rx={5} fill={colors[i]} strokeWidth={4} />;
        })}
        <path d="M-70 0 H64" strokeWidth={5} />
        <path d={`M${-38 + 82 * e} -38 V-26`} stroke={INK} strokeWidth={5} />
        <path d="M-124 28 H124 L108 86 H-108 Z" fill={SKY} />
        <path d="M-100 40 H100 L94 68 H-94 Z" fill={WHITE} strokeWidth={5} />
        {[-76, -52, -28, -4, 20, 44, 68].map((x) => <path key={x} d={`M${x} 44 V64`} strokeWidth={3} stroke={BLUE} />)}
        <path d="M-18 76 H18" strokeWidth={5} />
        <Spark x={-116} y={-86} r={11} fill={GOLD} rotate={18 * p} />
      </g>
    </>
  );
}

function Phone({ p }: Ctx) {
  const colors = [BLUE, GOLD, RED, MINT, SKY, GOLD];
  return (
    <>
      <Ground y={136} rx={62} ry={8} />
      <g transform={`translate(0 ${-3 * Math.sin(Math.PI * p)})`}>
        <rect x={-72} y={-132} width={144} height={264} rx={32} fill={INK} />
        <rect x={-56} y={-112} width={112} height={222} rx={18} fill={CREAM} strokeWidth={5} />
        <path d="M-18 -122 H18" stroke={SKY} strokeWidth={6} />
        <path d="M-38 -92 V-84 M-29 -92 V-78 M-20 -92 V-72" stroke={BLUE} strokeWidth={5} />
        {colors.map((fill, i) => {
          const col = i % 2;
          const row = Math.floor(i / 2);
          const cx = -19 + col * 42;
          const cy = -41 + row * 44;
          const s = 0.72 + 0.28 * backOut(between(p, 0.08 + i * 0.09, 0.45 + i * 0.09));
          return (
            <rect
              key={i}
              x={-34 + col * 42}
              y={-56 + row * 44}
              width={30}
              height={30}
              rx={8}
              fill={fill}
              strokeWidth={5}
              transform={`translate(${cx} ${cy}) scale(${s}) translate(${-cx} ${-cy})`}
            />
          );
        })}
        <path d="M-22 92 H22" strokeWidth={6} />
        <g transform={`translate(60 -104) scale(${0.72 + 0.28 * backOut(between(p, 0.35, 0.8))})`}>
          <circle r={22} fill={RED} strokeWidth={6} />
          <Label x={0} y={8} size={26} fill={WHITE}>!</Label>
        </g>
        <Spark x={-88} y={-96} r={10} fill={GOLD} rotate={20 * p} />
      </g>
    </>
  );
}

function Cloud({ p }: Ctx) {
  const e = ease(p);
  const nodes = [
    { x: -84, y: 98, c: BLUE },
    { x: 0, y: 108, c: GOLD },
    { x: 84, y: 98, c: RED },
  ];
  return (
    <>
      <g transform={`translate(0 ${-4 * Math.sin(Math.PI * p)})`}>
        <path d="M-98 28 C-126 24 -130 -16 -100 -28 C-104 -64 -66 -88 -38 -68 C-18 -102 36 -104 56 -72 C90 -86 124 -54 106 -18 C128 -4 122 28 94 30 H-88 C-104 30 -110 28 -98 28 Z" fill={WHITE} />
        <path d="M-92 28 H94" stroke={BLUE} strokeWidth={6} {...dash(e)} />
        <g transform={`rotate(${p * 180})`}>
          <path d="M-26 -26 A 34 34 0 0 1 28 -16" fill="none" stroke={BLUE} strokeWidth={9} />
          <path d="M28 -16 l-13 -4 m13 4 -4 13" fill="none" stroke={BLUE} strokeWidth={7} />
          <path d="M26 26 A 34 34 0 0 1 -28 16" fill="none" stroke={BLUE} strokeWidth={9} />
          <path d="M-28 16 l13 4 m-13 -4 4 -13" fill="none" stroke={BLUE} strokeWidth={7} />
        </g>
        {nodes.map((n, i) => (
          <g key={i}>
            <path d={`M${n.x} 74 V${n.y - 16}`} strokeWidth={6} />
            <circle cx={n.x} cy={n.y} r={16} fill={n.c} strokeWidth={6} />
            <circle cx={n.x} cy={n.y} r={5} fill={CREAM} stroke="none" />
            <circle cx={n.x} cy={n.y - 28} r={6} fill={GOLD} stroke="none" opacity={0.4 + 0.6 * (0.5 + 0.5 * Math.sin(TAU * (p + i / 3)))} />
          </g>
        ))}
        <Spark x={118} y={-74} r={11} fill={GOLD} rotate={20 * p} />
      </g>
    </>
  );
}

function Key({ p }: Ctx) {
  const e = ease(p);
  const angle = -26 + 52 * e;
  return (
    <>
      <g transform={`rotate(${angle})`}>
        <circle cx={-88} cy={0} r={40} fill={GOLD} />
        <circle cx={-88} cy={0} r={17} fill={CREAM} strokeWidth={7} />
        <path d="M-50 -12 H96 V12 H102 V54 H84 V12 H78 V42 H58 V12 H-50 Z" fill={GOLD} />
        <path d="M-50 -4 H92" stroke={CREAM} strokeWidth={5} {...dash(e)} />
        <circle cx={-88} cy={-20} r={6} fill={WHITE} stroke="none" />
      </g>
      <Spark x={94} y={-98} r={12 + 4 * Math.sin(Math.PI * p)} fill={RED} rotate={24 * p} />
      <Spark x={-110} y={96} r={9} fill={BLUE} rotate={-16 * p} />
    </>
  );
}

function Lock({ p }: Ctx) {
  const e = ease(p);
  return (
    <>
      <Ground y={130} rx={92} ry={9} />
      <g transform={`translate(0 ${-3 * Math.sin(Math.PI * p)})`}>
        <g transform={`translate(${10 * e} ${-14 * e}) rotate(${8 * e} -48 -28)`}>
          <path d="M-48 -24 V-76 C-48 -120 48 -120 48 -76 V-24" fill="none" stroke={INK} strokeWidth={18} />
          <path d="M-48 -24 V-76 C-48 -120 48 -120 48 -76 V-24" fill="none" stroke={SKY} strokeWidth={6} />
        </g>
        <rect x={-92} y={-24} width={184} height={138} rx={30} fill={BLUE} />
        <path d="M-72 0 H72" stroke={CREAM} strokeWidth={5} {...dash(e)} />
        <circle cx={0} cy={38} r={18} fill={INK} stroke="none" />
        <path d="M0 48 V78" stroke={INK} strokeWidth={12} />
        <circle cx={62} cy={86} r={8} fill={e > 0.75 ? MINT : GOLD} stroke="none" />
        <Spark x={-108} y={-94} r={11} fill={GOLD} rotate={20 * p} />
      </g>
    </>
  );
}

function Book({ p }: Ctx) {
  const e = ease(p);
  const flip = Math.cos(Math.PI * e);
  return (
    <>
      <Ground y={120} rx={108} ry={9} />
      <g transform={`translate(0 ${-3 * Math.sin(Math.PI * p)})`}>
        <path d="M-122 -60 Q-62 -84 0 -62 Q62 -84 122 -60 V92 Q62 70 0 96 Q-62 70 -122 92 Z" fill={BLUE} />
        <path d="M-112 -54 Q-58 -76 0 -54 Q58 -76 112 -54 V80 Q58 60 0 84 Q-58 60 -112 80 Z" fill={CREAM} />
        <path d="M0 -54 V84" strokeWidth={7} />
        {[-92, -70].map((x) => (
          <g key={x}>
            <path d={`M${x} -34 H${x + 62}`} strokeWidth={5} stroke={BLUE} />
            <path d={`M${x} -14 H${x + 48}`} strokeWidth={5} stroke={BLUE} />
            <path d={`M${x} 8 H${x + 58}`} strokeWidth={5} stroke={BLUE} />
          </g>
        ))}
        {[14, 36, 58].map((y) => <path key={y} d={`M18 ${y} H90`} strokeWidth={5} stroke={BLUE} />)}
        <g transform={`scale(${(flip < 0 ? -1 : 1) * Math.max(0.04, Math.abs(flip))} 1)`} opacity={Math.abs(flip) > 0.08 ? 1 : 0.3}>
          <path d="M0 -66 Q58 -84 108 -60 V76 Q58 56 0 86 Z" fill={WHITE} />
          <path d="M16 -40 H82 M16 -18 H70 M16 4 H78" strokeWidth={4} stroke={RED} />
        </g>
        <path d="M-34 -58 Q-42 -74 -30 -90 L-16 -78 L-2 -90 Q-12 -74 -18 -58" fill={RED} transform={`rotate(${5 * Math.sin(TAU * p)} -26 -58)`} />
        <Spark x={102} y={-96} r={11 + 4 * Math.sin(Math.PI * p)} fill={GOLD} rotate={20 * p} />
      </g>
    </>
  );
}

function Apple({ p }: Ctx) {
  const e = ease(p);
  return (
    <>
      <Ground y={126} rx={86} ry={9} />
      <g transform={`translate(0 ${-4 * Math.sin(Math.PI * p)}) rotate(${3 * Math.sin(Math.PI * p)} 0 16)`}>
        <path d="M0 -64 C-22 -98 -68 -96 -88 -64 C-112 -28 -102 44 -66 86 C-44 112 -18 108 0 96 C18 108 44 112 66 86 C102 44 112 -28 88 -64 C68 -96 22 -98 0 -64 Z" fill={RED} />
        <path d="M0 -64 C-4 -88 2 -104 12 -116" fill="none" strokeWidth={10} />
        <path d="M14 -88 C40 -126 84 -124 96 -104 C72 -78 38 -74 14 -88 Z" fill={MINT} />
        <path d="M24 -94 Q58 -108 82 -106" fill="none" stroke={CREAM} strokeWidth={5} {...dash(e)} />
        <path d="M-66 -40 Q-80 -14 -72 18" fill="none" stroke={CREAM} strokeWidth={8} {...dash(between(p, 0.1, 0.8))} />
        <circle cx={34} cy={20} r={6} fill={GOLD} stroke="none" opacity={0.6 + 0.4 * Math.sin(Math.PI * p)} />
      </g>
      <Spark x={-102} y={-98} r={11 + 4 * Math.sin(Math.PI * p)} fill={GOLD} rotate={22 * p} />
      <Spark x={112} y={64} r={9} fill={BLUE} rotate={-16 * p} />
    </>
  );
}

function Cart({ p }: Ctx) {
  const e = ease(p);
  const roll = p * 360;
  const x = -6 + 12 * e;
  const bounce = 3 * Math.abs(Math.sin(TAU * p));
  return (
    <>
      <Ground y={126} rx={106} ry={9} />
      <path d={`M-128 ${26 - 10 * e} H-96`} stroke={BLUE} strokeWidth={6} {...dash(e)} />
      <path d="M-124 54 H-100" stroke={BLUE} strokeWidth={6} opacity={0.7} />
      <g transform={`translate(${x} ${-bounce})`}>
        <rect x={-28} y={-88} width={54} height={50} rx={10} fill={GOLD} transform="rotate(-6 -1 -63)" />
        <path d="M0 -78 H26" strokeWidth={5} />
        <circle cx={48} cy={-62} r={24} fill={RED} />
        <path d="M48 -84 Q54 -98 66 -98" fill="none" strokeWidth={6} />
        <path d="M-54 -76 L-40 -46 H-18 L-30 -76 Z" fill={MINT} />
        <path d="M-108 -102 H-84 L-70 -38" fill="none" />
        <path d="M-70 -42 H104 L84 48 H-48 Z" fill={SKY} />
        <path d="M-58 -14 H96 M-52 14 H90" strokeWidth={5} stroke={BLUE} />
        <path d="M-48 62 H70" strokeWidth={7} />
        {[-48, 70].map((cx) => (
          <g key={cx} transform={`translate(${cx} 84) rotate(${roll})`}>
            <circle r={22} fill={INK} />
            <circle r={9} fill={CREAM} strokeWidth={5} />
            <path d="M0 -22 V-14 M0 14 V22 M-22 0 H-14 M14 0 H22" stroke={CREAM} strokeWidth={4} />
          </g>
        ))}
        <Spark x={96} y={-92} r={11} fill={GOLD} rotate={18 * p} />
      </g>
    </>
  );
}

function Wallet({ p }: Ctx) {
  const e = ease(p);
  return (
    <>
      <Ground y={126} rx={104} ry={9} />
      <g transform={`translate(0 ${-3 * Math.sin(Math.PI * p)})`}>
        <g transform={`translate(-8 ${-6 * e}) rotate(${-5 + 4 * e} -40 -44)`}>
          <rect x={-86} y={-58} width={136} height={58} rx={10} fill={MINT} />
          <circle cx={-18} cy={-29} r={14} fill={CREAM} strokeWidth={5} />
        </g>
        <g transform={`translate(0 ${-18 * e}) rotate(${4 + 6 * e} 64 -42)`}>
          <rect x={8} y={-78} width={112} height={72} rx={12} fill={BLUE} />
          <rect x={24} y={-62} width={28} height={22} rx={5} fill={GOLD} strokeWidth={4} />
          <path d="M24 -20 H96" stroke={CREAM} strokeWidth={5} />
          <path d="M62 -38 H102" stroke={CREAM} strokeWidth={5} />
        </g>
        <path d="M-116 -44 H102 Q116 -44 116 -30 V82 Q116 96 102 96 H-102 Q-116 96 -116 82 Z" fill={GOLD} />
        <path d="M-94 -44 H64 Q80 -44 80 -28 V28 Q80 44 64 44 H-94" fill="none" strokeWidth={7} />
        <rect x={-72} y={-18} width={124} height={40} rx={12} fill={CREAM} strokeWidth={6} />
        <path d="M-48 2 H24" stroke={BLUE} strokeWidth={5} {...dash(e)} />
        <g transform={`translate(90 0) scale(${popIn(e)})`}>
          <rect x={-16} y={-18} width={32} height={36} rx={10} fill={RED} />
          <circle r={7} fill={CREAM} stroke="none" />
        </g>
        <Spark x={-108} y={-98} r={11} fill={BLUE} rotate={18 * p} />
      </g>
    </>
  );
}

function Coin({ p }: Ctx) {
  const e = ease(p);
  const spin = 0.74 + 0.26 * Math.cos(TAU * p);
  return (
    <>
      <Ground y={126} rx={88} ry={9} />
      <g transform={`translate(0 ${-4 * Math.sin(Math.PI * p)})`}>
        <ellipse cx={-34} cy={86 - 2 * e} rx={68} ry={18} fill={GOLD} />
        <ellipse cx={-34} cy={68 - 6 * e} rx={68} ry={18} fill={GOLD} />
        <ellipse cx={-34} cy={50 - 10 * e} rx={68} ry={18} fill={GOLD} />
        <g transform={`translate(16 -12) scale(${spin} 1)`}>
          <circle r={90} fill={GOLD} />
          <circle r={72} fill="none" stroke={CREAM} strokeWidth={6} />
          <Label x={0} y={32} size={94}>$</Label>
          <path d="M-54 -50 Q-20 -78 22 -72" fill="none" stroke={WHITE} strokeWidth={8} {...dash(e)} />
        </g>
        <Spark x={106} y={-82} r={12 + 4 * Math.sin(Math.PI * p)} fill={RED} rotate={24 * p} />
        <Spark x={-104} y={-48} r={9} fill={BLUE} rotate={-18 * p} />
      </g>
    </>
  );
}

function House({ p }: Ctx) {
  const e = ease(p);
  const smoke = 8 * e;
  return (
    <>
      <Ground y={128} rx={108} ry={9} />
      <g transform={`translate(0 ${-2 * Math.sin(Math.PI * p)})`}>
        <rect x={42} y={-104} width={32} height={58} rx={6} fill={INK} />
        <rect x={38} y={-112} width={40} height={14} rx={5} fill={RED} />
        <path d="M-96 -8 H96 V104 H-96 Z" fill={CREAM} />
        <path d="M-128 -8 L0 -108 L128 -8 Z" fill={RED} />
        <path d="M-36 -32 H36" stroke={BLUE} strokeWidth={5} {...dash(e)} />
        <rect x={-24} y={28} width={48} height={76} rx={10} fill={BLUE} />
        <circle cx={12} cy={68} r={5} fill={GOLD} stroke="none" />
        <rect x={-74} y={18} width={36} height={36} rx={8} fill={GOLD} />
        <path d="M-56 18 V54 M-74 36 H-38" strokeWidth={5} />
        <rect x={38} y={18} width={36} height={36} rx={8} fill={GOLD} />
        <path d="M56 18 V54 M38 36 H74" strokeWidth={5} />
        <path d="M-108 104 Q-94 76 -72 104 Z" fill={MINT} />
        <path d="M72 104 Q94 74 114 104 Z" fill={MINT} />
        <g opacity={0.75}>
          <circle cx={58 + smoke * 0.4} cy={-122 - smoke * 0.2} r={11} fill={SKY} strokeWidth={5} />
          <circle cx={72 + smoke * 0.6} cy={-130 + smoke * 0.3} r={7} fill={SKY} strokeWidth={4} />
        </g>
        <Spark x={-104} y={-82} r={10} fill={GOLD} rotate={20 * p} />
      </g>
    </>
  );
}

function Car({ p }: Ctx) {
  const e = ease(p);
  const x = -4 + 8 * e;
  const wheel = p * 360;
  const bounce = 2 * Math.abs(Math.sin(TAU * p));
  return (
    <>
      <Ground y={124} rx={114} ry={9} />
      <path d="M-128 108 H128" stroke={INK} strokeWidth={8} strokeDasharray="18 18" strokeDashoffset={-p * 36} />
      <g transform={`translate(${x} ${-bounce})`}>
        <path d="M-118 38 C-122 10 -110 -8 -86 -10 L-58 -10 L-34 -68 H36 L68 -10 H98 C118 -8 124 12 122 38 L116 64 H-114 Z" fill={RED} />
        <path d="M-50 -10 L-30 -56 H30 L58 -10 Z" fill={SKY} />
        <path d="M-10 -56 V-10" strokeWidth={6} />
        <path d="M-86 22 H104" stroke={CREAM} strokeWidth={5} {...dash(e)} />
        <rect x={92} y={16} width={24} height={22} rx={7} fill={GOLD} />
        <rect x={-122} y={16} width={18} height={22} rx={6} fill={GOLD} />
        {[-70, 70].map((cx) => (
          <g key={cx} transform={`translate(${cx} 66) rotate(${wheel})`}>
            <circle r={28} fill={INK} />
            <circle r={11} fill={CREAM} strokeWidth={5} />
            <path d="M0 -28 V-18 M0 18 V28 M-28 0 H-18 M18 0 H28" stroke={CREAM} strokeWidth={4} />
          </g>
        ))}
        <path d={`M-124 ${28 - 8 * e} H-136`} stroke={BLUE} strokeWidth={5} opacity={0.8} />
        <circle cx={-130} cy={46} r={8} fill={SKY} strokeWidth={5} opacity={0.7} />
      </g>
    </>
  );
}

function Person({ p }: Ctx) {
  const wave = -18 + 36 * Math.sin(Math.PI * p);
  return (
    <>
      <Ground y={128} rx={94} ry={9} />
      <g transform={`translate(0 ${-2 * Math.sin(Math.PI * p)})`}>
        <path d="M-104 116 C-100 66 -66 42 -28 38 H28 C66 42 100 66 104 116 Z" fill={BLUE} />
        <path d="M-24 38 L0 64 L24 38" fill={CREAM} strokeWidth={6} />
        <rect x={-20} y={0} width={40} height={44} rx={12} fill={SKIN} />
        <g transform={`rotate(${3 * Math.sin(Math.PI * p)} 0 20)`}>
          <circle cx={-54} cy={-42} r={14} fill={SKIN} />
          <circle cx={54} cy={-42} r={14} fill={SKIN} />
          <circle cx={0} cy={-48} r={58} fill={SKIN} />
          <path d="M-56 -66 C-42 -118 38 -124 60 -68 C32 -88 -18 -86 -56 -66 Z" fill={INK} />
          <circle cx={-20} cy={-42} r={7} fill={INK} stroke="none" />
          <circle cx={20} cy={-42} r={7} fill={INK} stroke="none" />
          <path d="M-18 -14 Q0 6 18 -14" fill="none" strokeWidth={7} />
        </g>
        <g transform={`rotate(${wave} 74 74)`}>
          <path d="M74 74 L102 26" stroke={INK} strokeWidth={18} />
          <path d="M74 74 L102 26" stroke={BLUE} strokeWidth={8} />
          <circle cx={106} cy={14} r={18} fill={SKIN} />
          <path d="M96 4 V-4 M106 0 V-10 M116 4 V-4" strokeWidth={5} />
        </g>
        <Spark x={-96} y={-94} r={11} fill={GOLD} rotate={18 * p} />
      </g>
    </>
  );
}

function Globe({ p }: Ctx) {
  const e = ease(p);
  const a = -Math.PI * 0.7 + TAU * e;
  const orbitTilt = (-22 * Math.PI) / 180;
  const ox = 126 * Math.cos(a);
  const oy = 44 * Math.sin(a);
  const satX = ox * Math.cos(orbitTilt) - oy * Math.sin(orbitTilt);
  const satY = ox * Math.sin(orbitTilt) + oy * Math.cos(orbitTilt);
  return (
    <>
      <ellipse cx={0} cy={0} rx={128} ry={44} fill="none" stroke={BLUE} strokeWidth={5} transform="rotate(-22)" opacity={0.7} />
      <g transform={`translate(0 ${-2 * Math.sin(Math.PI * p)}) rotate(${-3 + 6 * e})`}>
        <circle r={102} fill={SKY} />
        <path d="M-58 -62 C-42 -86 -8 -88 4 -66 C18 -46 -2 -34 -22 -40 C-42 -46 -66 -44 -58 -62 Z" fill={MINT} />
        <path d="M18 2 C44 -14 76 0 74 26 C72 52 48 66 26 54 C10 44 2 18 18 2 Z" fill={MINT} />
        <path d="M-68 14 C-50 6 -34 22 -38 40 C-42 58 -62 68 -74 52 C-82 40 -80 20 -68 14 Z" fill={MINT} />
        <path d="M-84 0 C-54 -42 54 -42 84 0 M-84 0 C-54 42 54 42 84 0" fill="none" stroke={BLUE} strokeWidth={5} />
        <path d="M0 -102 V102" fill="none" stroke={BLUE} strokeWidth={5} opacity={0.6} />
        <circle r={102} fill="none" />
        <circle cx={-28} cy={-18} r={5} fill={CREAM} stroke="none" />
        <g transform={`translate(46 -48) scale(${0.8 + 0.2 * backOut(e)})`}>
          <path d="M0 26 C-8 14 -24 -2 -24 -18 A24 24 0 1 1 24 -18 C24 -2 8 14 0 26 Z" fill={RED} strokeWidth={6} />
          <circle cy={-18} r={9} fill={CREAM} strokeWidth={4} />
        </g>
      </g>
      <path d="M-54 110 Q0 128 54 110" fill="none" />
      <path d="M0 112 V124" fill="none" />
      <rect x={-42} y={122} width={84} height={14} rx={7} fill={GOLD} />
      <circle cx={satX} cy={satY} r={11} fill={GOLD} strokeWidth={6} />
      <Spark x={-112} y={-92} r={10} fill={RED} rotate={20 * p} />
    </>
  );
}

function Sun({ p }: Ctx) {
  const e = ease(p);
  const pulse = 1 + 0.04 * Math.sin(Math.PI * p);
  return (
    <>
      <g transform={`rotate(${18 * e})`}>
        {Array.from({ length: 12 }, (_, i) => {
          const a = (i * TAU) / 12;
          const long = i % 2 === 0 ? 18 : 10;
          const r2 = 102 + long * (0.5 + 0.5 * Math.sin(Math.PI * p));
          return (
            <path
              key={i}
              d={`M${Math.cos(a) * 74} ${Math.sin(a) * 74} L${Math.cos(a) * r2} ${Math.sin(a) * r2}`}
              strokeWidth={i % 2 === 0 ? 9 : 7}
              stroke={i % 2 === 0 ? GOLD : RED}
            />
          );
        })}
      </g>
      <circle r={64 * pulse} fill={GOLD} />
      <path d="M-34 -20 Q-24 -32 -14 -20 M14 -20 Q24 -32 34 -20" fill="none" strokeWidth={6} />
      <path d="M-20 16 Q0 38 20 16" fill="none" strokeWidth={7} {...dash(e)} />
      <circle cx={-40} cy={6} r={7} fill={RED} stroke="none" opacity={0.65} />
      <circle cx={40} cy={6} r={7} fill={RED} stroke="none" opacity={0.65} />
      <Spark x={-102} y={-96} r={10 + 4 * Math.sin(Math.PI * p)} fill={GOLD} rotate={22 * p} />
    </>
  );
}

function Moon({ p }: Ctx) {
  const rock = -6 + 12 * Math.sin(Math.PI * p);
  return (
    <>
      <g transform={`translate(0 ${-3 * Math.sin(Math.PI * p)}) rotate(${rock})`}>
        <path d="M0 -90 A 60 60 0 0 0 90 0 A 90 90 0 1 1 0 -90 Z" fill={GOLD} />
        <circle cx={-32} cy={-22} r={13} fill={CREAM} strokeWidth={5} />
        <circle cx={-20} cy={36} r={10} fill={CREAM} strokeWidth={5} />
        <circle cx={-54} cy={10} r={6} fill={CREAM} stroke="none" />
        <path d="M-38 -56 Q-28 -66 -18 -56 M-30 18 Q-18 28 -6 18" fill="none" strokeWidth={5} />
      </g>
      <Spark x={74} y={-70} r={12 + 4 * Math.sin(Math.PI * p)} fill={GOLD} rotate={20 * p} />
      <Spark x={104} y={28} r={9 + 3 * Math.sin(TAU * p)} fill={BLUE} rotate={-16 * p} />
      <Spark x={-98} y={-64} r={8} fill={RED} rotate={14 * p} />
      <path d={`M-110 92 Q-82 70 -54 92 Q-26 114 2 92 Q30 70 58 92 Q86 114 110 92`} fill="none" stroke={SKY} strokeWidth={8} {...dash(between(p, 0.1, 0.9))} />
    </>
  );
}

function Planet({ p }: Ctx) {
  const e = ease(p);
  const ringTilt = -16 + 10 * Math.sin(Math.PI * p);
  const moonA = Math.PI * 1.1 + TAU * e;
  const mx = 116 * Math.cos(moonA);
  const my = 84 * Math.sin(moonA);
  return (
    <>
      <g transform={`translate(0 ${-2 * Math.sin(Math.PI * p)})`}>
        <g transform={`rotate(${ringTilt})`}>
          <ellipse rx={126} ry={34} fill="none" stroke={INK} strokeWidth={12} />
          <ellipse rx={126} ry={34} fill="none" stroke={MINT} strokeWidth={5} />
        </g>
        <circle r={74} fill={GOLD} />
        <path d="M-70 -22 Q0 0 70 -22" fill="none" stroke={CREAM} strokeWidth={10} />
        <path d="M-71 20 Q0 42 71 20" fill="none" stroke={RED} strokeWidth={10} />
        <g transform={`rotate(${ringTilt})`}>
          <path d="M-126 0 A 126 34 0 0 0 126 0" fill="none" stroke={INK} strokeWidth={12} />
          <path d="M-126 0 A 126 34 0 0 0 126 0" fill="none" stroke={MINT} strokeWidth={5} />
        </g>
        <path d="M-48 -46 Q-28 -64 -2 -64" fill="none" stroke={WHITE} strokeWidth={7} {...dash(e)} />
        <circle cx={mx} cy={my} r={13} fill={SKY} strokeWidth={6} />
        <Spark x={-112} y={-94} r={10} fill={GOLD} rotate={18 * p} />
      </g>
    </>
  );
}

function Rocket({ p }: Ctx) {
  const e = ease(p);
  const y = -6 + 12 * e;
  const tilt = -8 + 6 * Math.sin(Math.PI * p);
  const flame = 0.85 + 0.25 * Math.abs(Math.sin(TAU * p));
  return (
    <>
      <g transform={`translate(0 ${y}) rotate(${tilt} 0 20)`}>
        <g transform={`translate(0 66) scale(1 ${flame})`}>
          <path d="M-24 0 C-30 26 -12 42 0 58 C12 42 30 26 24 0 Z" fill={GOLD} />
          <path d="M-12 2 C-14 18 -6 28 0 38 C6 28 14 18 12 2 Z" fill={RED} strokeWidth={5} />
        </g>
        <path d="M-38 18 L-76 58 L-38 54 Z" fill={RED} />
        <path d="M38 18 L76 58 L38 54 Z" fill={RED} />
        <path d="M0 -128 C28 -98 42 -58 40 6 V58 H-40 V6 C-42 -58 -28 -98 0 -128 Z" fill={CREAM} />
        <path d="M0 -128 C-28 -98 -42 -58 -40 6 H-14 C-16 -52 -8 -94 0 -128 Z" fill={PALE_BLUE} stroke="none" />
        <path d="M-40 34 H40" strokeWidth={7} />
        <circle cx={0} cy={-28} r={23} fill={SKY} strokeWidth={7} />
        <circle cx={0} cy={-28} r={10} fill={BLUE} stroke="none" />
        <path d="M-40 58 H40" strokeWidth={8} />
      </g>
      <Spark x={92} y={-100} r={12 + 4 * Math.sin(Math.PI * p)} fill={GOLD} rotate={24 * p} />
      <Spark x={-100} y={-64} r={8} fill={SKY} rotate={-18 * p} />
      <Spark x={94} y={78} r={8} fill={RED} rotate={16 * p} />
    </>
  );
}

function Atom({ p }: Ctx) {
  const e = ease(p);
  const colors = [GOLD, MINT, RED];
  return (
    <>
      {[0, 60, 120].map((deg, i) => (
        <g key={deg} transform={`rotate(${deg})`}>
          <ellipse rx={122} ry={46} fill="none" stroke={BLUE} strokeWidth={7} />
          {(() => {
            const a = TAU * e + (i * TAU) / 3;
            return <circle cx={122 * Math.cos(a)} cy={46 * Math.sin(a)} r={11} fill={colors[i]} strokeWidth={6} />;
          })()}
        </g>
      ))}
      <g transform={`scale(${1 + 0.04 * Math.sin(Math.PI * p)})`}>
        <circle cx={-12} cy={2} r={16} fill={RED} strokeWidth={7} />
        <circle cx={12} cy={2} r={16} fill={BLUE} strokeWidth={7} />
        <circle cx={0} cy={-16} r={16} fill={GOLD} strokeWidth={7} />
      </g>
      <Spark x={100} y={-104} r={11} fill={MINT} rotate={22 * p} />
      <Spark x={-108} y={96} r={8} fill={GOLD} rotate={-16 * p} />
    </>
  );
}

function Cell({ p }: Ctx) {
  const e = ease(p);
  const pulse = 1 + 0.025 * Math.sin(Math.PI * p);
  const drift = 8 * e;
  return (
    <>
      <g transform={`scale(${pulse})`}>
        <path d="M-112 -12 C-122 -62 -84 -108 -34 -106 C2 -126 64 -112 92 -78 C128 -58 132 -8 110 26 C110 76 72 108 26 100 C-12 124 -68 112 -92 80 C-126 64 -134 22 -112 -12 Z" fill={MINT_PALE} />
        <path d="M-96 -12 C-104 -54 -70 -90 -30 -90 C4 -106 58 -96 80 -66 C108 -48 112 -8 94 20 C94 62 62 88 24 82 C-10 102 -56 94 -76 66 C-104 54 -112 20 -96 -12 Z" fill="none" stroke={MINT} strokeWidth={6} strokeDasharray="10 10" />
        <g transform={`rotate(${10 * e} -22 -14)`}>
          <circle cx={-22} cy={-14} r={38} fill={BLUE} strokeWidth={8} />
          <circle cx={-34} cy={-24} r={11} fill={SKY} stroke="none" />
          <circle cx={-12} cy={-4} r={8} fill={INK} stroke="none" />
        </g>
        <g transform={`translate(42 ${22 - drift * 0.4}) rotate(${-28 + 10 * e})`}>
          <rect x={-26} y={-13} width={52} height={26} rx={13} fill={GOLD} strokeWidth={6} />
          <path d="M-14 0 Q-4 -10 6 0 T24 0" fill="none" strokeWidth={5} />
        </g>
        <g transform={`translate(22 ${-70 + drift * 0.3}) rotate(${16 - 8 * e})`}>
          <rect x={-20} y={-10} width={40} height={20} rx={10} fill={RED} strokeWidth={6} />
          <path d="M-10 0 H10" fill="none" strokeWidth={4} />
        </g>
        <circle cx={-58 + drift} cy={58} r={14} fill={GOLD} strokeWidth={6} />
        <circle cx={-34 + drift} cy={72} r={8} fill={SKY} strokeWidth={5} />
        <circle cx={74} cy={-22} r={10} fill={MINT} strokeWidth={5} />
      </g>
      <Spark x={108} y={-102} r={10 + 4 * Math.sin(Math.PI * p)} fill={GOLD} rotate={18 * p} />
      <Spark x={-112} y={96} r={8} fill={RED} rotate={-16 * p} />
    </>
  );
}

function Plant({ p }: Ctx) {
  const e = ease(p);
  const grow = 0.62 + 0.38 * e;
  const leaves = [
    { y: -4, dir: -1, c: MINT, a: -34 },
    { y: -4, dir: 1, c: BLUE, a: 34 },
    { y: -52, dir: -1, c: MINT, a: -40 },
    { y: -52, dir: 1, c: GOLD, a: 40 },
  ];
  return (
    <>
      <Ground y={132} rx={88} ry={8} />
      <g transform={`rotate(${4 * Math.sin(Math.PI * p)} 0 112)`}>
        <path d="M-58 38 H58 L46 118 H-46 Z" fill={RED} />
        <rect x={-72} y={24} width={144} height={28} rx={10} fill={RED} />
        <path d="M-48 46 H48" stroke={CREAM} strokeWidth={6} {...dash(e)} />
        <path d="M0 24 C-6 -16 6 -52 0 -96" fill="none" strokeWidth={10} />
        {leaves.map((leaf, i) => (
          <g key={i} transform={`translate(0 ${leaf.y}) rotate(${leaf.dir * leaf.a * grow}) scale(${0.72 + 0.28 * grow})`}>
            <path d={`M0 0 C${leaf.dir * 36} -34 ${leaf.dir * 82} -30 ${leaf.dir * 104} 0 C${leaf.dir * 82} 32 ${leaf.dir * 34} 32 0 0 Z`} fill={leaf.c} />
            <path d={`M${leaf.dir * 10} 0 H${leaf.dir * 78}`} strokeWidth={5} />
          </g>
        ))}
        <g transform={`translate(0 -96) scale(${grow})`}>
          <path d="M0 4 C-18 -10 -16 -28 0 -38 C16 -28 18 -10 0 4 Z" fill={MINT} />
          <path d="M0 -6 V-26" strokeWidth={5} />
        </g>
        <Spark x={-98} y={-96} r={10 + 4 * Math.sin(Math.PI * p)} fill={GOLD} rotate={18 * p} />
      </g>
    </>
  );
}

function Leaf({ p }: Ctx) {
  const e = ease(p);
  const sway = -26 + 10 * Math.sin(Math.PI * p);
  const drop = -48 + 104 * e;
  return (
    <>
      <g transform={`rotate(${sway})`}>
        <path d="M0 -112 C74 -72 86 16 0 112 C-86 16 -74 -72 0 -112 Z" fill={MINT} />
        <path d="M0 -112 C-4 -134 10 -138 18 -124" fill="none" strokeWidth={8} />
        <path d="M0 -92 V92" fill="none" strokeWidth={8} />
        {[-56, -16, 24, 62].map((y) => (
          <g key={y}>
            <path d={`M0 ${y} Q-30 ${y - 14} -48 ${y - 34}`} fill="none" strokeWidth={5} />
            <path d={`M0 ${y + 12} Q30 ${y - 2} 48 ${y - 22}`} fill="none" strokeWidth={5} />
          </g>
        ))}
        <path d={`M0 ${drop - 10} C-8 ${drop} -12 ${drop + 8} 0 ${drop + 16} C12 ${drop + 8} 8 ${drop} 0 ${drop - 10} Z`} fill={SKY} strokeWidth={5} />
        <path d="M0 -96 Q40 -70 58 -28" fill="none" stroke={CREAM} strokeWidth={6} {...dash(e)} />
      </g>
      <path d={`M-128 ${-36 - 8 * e} Q-116 -48 -104 -36`} fill="none" stroke={BLUE} strokeWidth={6} {...dash(e)} />
      <path d="M-134 12 Q-120 0 -106 12" fill="none" stroke={BLUE} strokeWidth={6} opacity={0.75} />
      <Spark x={104} y={-98} r={11 + 4 * Math.sin(Math.PI * p)} fill={GOLD} rotate={18 * p} />
    </>
  );
}

function Water({ p }: Ctx) {
  const e = ease(p);
  const wave = Math.sin(TAU * p) * 7;
  const ripple = 0.7 + 0.3 * e;
  return (
    <>
      <ellipse cx={0} cy={132} rx={84 * ripple} ry={10 * ripple} fill="none" stroke={BLUE} strokeWidth={6} opacity={0.8} />
      <ellipse cx={0} cy={132} rx={50 * (0.6 + 0.4 * e)} ry={6 * (0.6 + 0.4 * e)} fill="none" stroke={SKY} strokeWidth={5} />
      <g transform={`translate(0 ${-4 * Math.sin(Math.PI * p)})`}>
        <path d="M0 -124 C-18 -88 -94 -26 -94 28 C-94 84 -52 120 0 120 C52 120 94 84 94 28 C94 -26 18 -88 0 -124 Z" fill={SKY} />
        <path d="M-58 50 Q-28 32 0 50 T58 50 Q50 86 0 94 Q-50 86 -58 50 Z" fill={BLUE} stroke="none" transform={`translate(${wave} 0)`} />
        <path d="M-60 28 Q-44 12 -28 28" fill="none" stroke={CREAM} strokeWidth={7} {...dash(e)} />
        <circle cx={24} cy={20 - 10 * e} r={9} fill={WHITE} strokeWidth={4} />
        <circle cx={42} cy={40 - 14 * e} r={6} fill={WHITE} strokeWidth={4} />
        <circle cx={-18} cy={32 - 8 * e} r={5} fill={CREAM} stroke="none" />
      </g>
      <Spark x={104} y={-82} r={11 + 4 * Math.sin(Math.PI * p)} fill={GOLD} rotate={18 * p} />
    </>
  );
}

function Heart({ p }: Ctx) {
  const e = ease(p);
  const beat = 1 + 0.045 * Math.sin(TAU * 2 * p) * (0.5 + 0.5 * Math.sin(Math.PI * p));
  return (
    <>
      <g transform={`scale(${beat})`}>
        <path d="M0 108 C-22 82 -118 24 -118 -36 C-118 -88 -82 -112 -48 -112 C-22 -112 -6 -96 0 -78 C6 -96 22 -112 48 -112 C82 -112 118 -88 118 -36 C118 24 22 82 0 108 Z" fill={RED} />
        <path d="M-78 -64 Q-60 -88 -32 -88" fill="none" stroke={CREAM} strokeWidth={9} {...dash(between(p, 0.1, 0.8))} />
        <path d="M-88 6 H-42 L-24 -28 L0 38 L22 -12 L36 6 H88" fill="none" stroke={CREAM} strokeWidth={8} opacity={0.35} />
        <path d="M-88 6 H-42 L-24 -28 L0 38 L22 -12 L36 6 H88" fill="none" stroke={CREAM} strokeWidth={8} {...dash(e)} />
      </g>
      <Spark x={-106} y={-104} r={11 + 4 * Math.sin(Math.PI * p)} fill={GOLD} rotate={20 * p} />
      <Spark x={108} y={96} r={9} fill={BLUE} rotate={-16 * p} />
    </>
  );
}

function Brain({ p }: Ctx) {
  const e = ease(p);
  const open = 3 + 4 * Math.sin(Math.PI * p);
  const pulse = 0.4 + 0.6 * (0.5 + 0.5 * Math.sin(TAU * p));
  return (
    <>
      <g transform={`translate(0 ${-2 * Math.sin(Math.PI * p)})`}>
        <path d="M-12 64 C-12 90 -18 104 -6 118 H16 C10 104 12 88 12 64 Z" fill={SKIN} />
        <g transform={`translate(${-open} 0) rotate(${-2 * e} -30 0)`}>
          <path d="M-8 -98 C-38 -120 -88 -110 -104 -74 C-132 -58 -132 -16 -110 4 C-128 34 -102 74 -66 74 C-50 98 -22 94 -8 72 Z" fill={CORAL} />
          <path d="M-78 -76 Q-58 -92 -34 -78 Q-16 -64 -32 -46" fill="none" stroke={BLUE} strokeWidth={6} />
          <path d="M-98 -32 Q-74 -44 -54 -28 Q-34 -12 -52 8" fill="none" stroke={BLUE} strokeWidth={6} />
          <path d="M-98 28 Q-72 14 -50 32 Q-32 46 -48 64" fill="none" stroke={BLUE} strokeWidth={6} />
          <path d="M-76 60 Q-60 44 -36 54" fill="none" stroke={BLUE} strokeWidth={6} />
          <circle cx={-64} cy={-58} r={5} fill={GOLD} stroke="none" opacity={pulse} />
        </g>
        <g transform={`translate(${open} 0) rotate(${2 * e} 30 0)`}>
          <path d="M8 -98 C38 -120 88 -110 104 -74 C132 -58 132 -16 110 4 C128 34 102 74 66 74 C50 98 22 94 8 72 Z" fill={CORAL} />
          <path d="M78 -76 Q58 -92 34 -78 Q16 -64 32 -46" fill="none" stroke={BLUE} strokeWidth={6} />
          <path d="M98 -32 Q74 -44 54 -28 Q34 -12 52 8" fill="none" stroke={BLUE} strokeWidth={6} />
          <path d="M98 28 Q72 14 50 32 Q32 46 48 64" fill="none" stroke={BLUE} strokeWidth={6} />
          <path d="M76 60 Q60 44 36 54" fill="none" stroke={BLUE} strokeWidth={6} />
          <circle cx={64} cy={-58} r={5} fill={GOLD} stroke="none" opacity={pulse} />
        </g>
        <Spark x={106} y={-104} r={11 + 4 * Math.sin(Math.PI * p)} fill={GOLD} rotate={18 * p} />
      </g>
    </>
  );
}

function Magnet({ p }: Ctx) {
  const e = ease(p);
  const shake = 3 * Math.sin(TAU * 2 * p) * Math.sin(Math.PI * p);
  return (
    <>
      <g transform={`rotate(${shake})`}>
        <path d={`M-114 -94 Q-134 -60 -114 -26`} fill="none" stroke={BLUE} strokeWidth={6} {...dash(between(p, 0.1, 0.8))} />
        <path d="M-122 -100 Q-140 -60 -122 -20" fill="none" stroke={BLUE} strokeWidth={5} opacity={0.6} />
        <path d="M-100 -100 V0 A 100 100 0 0 0 100 0 V-100 H56 V0 A 56 56 0 0 1 -56 0 V-100 Z" fill={RED} />
        <rect x={-104} y={-116} width={52} height={32} rx={8} fill={GOLD} />
        <rect x={52} y={-116} width={52} height={32} rx={8} fill={GOLD} />
        <path d="M-84 -100 V-4" fill="none" stroke={CREAM} strokeWidth={6} {...dash(e)} />
        <circle cx={-78} cy={-100} r={4} fill={INK} stroke="none" />
        <circle cx={78} cy={-100} r={4} fill={INK} stroke="none" />
        <g transform={`translate(${118 - 14 * e} ${-70 + 6 * e}) rotate(${10 * e})`}>
          <path d="M-10 14 V-12 A12 12 0 0 1 14 -12 V16 A8 8 0 0 1 -2 16 V-6" fill="none" stroke={BLUE} strokeWidth={7} />
        </g>
      </g>
      <Spark x={-102} y={84} r={10 + 4 * Math.sin(Math.PI * p)} fill={GOLD} rotate={18 * p} />
    </>
  );
}

function Battery({ p }: Ctx) {
  const e = ease(p);
  const fillW = Math.max(0.5, 180 * e);
  return (
    <>
      <g transform={`translate(0 ${-2 * Math.sin(Math.PI * p)})`}>
        <rect x={-120} y={-56} width={224} height={128} rx={26} fill={CREAM} />
        <rect x={104} y={-22} width={28} height={52} rx={10} fill={INK} />
        <rect x={-98} y={-38} width={184} height={92} rx={16} fill={PALE_BLUE} strokeWidth={6} />
        <rect x={-96} y={-36} width={fillW} height={88} rx={14} fill={MINT} stroke="none" />
        <path d="M-36 -36 V52 M24 -36 V52" stroke={INK} strokeWidth={6} />
        <rect x={-98} y={-38} width={184} height={92} rx={16} fill="none" strokeWidth={6} />
        <path d="M-82 -22 H-62" stroke={WHITE} strokeWidth={5} {...dash(e)} />
        <path d="M8 -122 L-22 -84 H-2 L-10 -56 L26 -92 H4 Z" fill={GOLD} transform={`translate(0 ${-4 * Math.sin(Math.PI * p)}) scale(${1 + 0.03 * Math.sin(Math.PI * p)})`} />
        <Spark x={-108} y={-100} r={10 + 4 * Math.sin(Math.PI * p)} fill={RED} rotate={18 * p} />
      </g>
    </>
  );
}

function Bulb({ p }: Ctx) {
  const e = ease(p);
  const glow = 1 + 0.035 * Math.sin(Math.PI * p);
  return (
    <>
      <g transform={`rotate(${8 * e})`}>
        {Array.from({ length: 8 }, (_, i) => {
          const a = (i * TAU) / 8;
          const r2 = 104 + 8 * Math.sin(Math.PI * p);
          return (
            <path
              key={i}
              d={`M${Math.cos(a) * 88} ${Math.sin(a) * 88 - 24} L${Math.cos(a) * r2} ${Math.sin(a) * r2 - 24}`}
              strokeWidth={6}
              stroke={i % 2 === 0 ? GOLD : BLUE}
            />
          );
        })}
      </g>
      <g transform={`translate(0 ${-2 * Math.sin(Math.PI * p)})`}>
        <circle cx={0} cy={-30} r={68 * glow} fill={GOLD} />
        <path d="M-34 22 C-44 42 -42 56 -30 68 H30 C42 56 44 42 34 22" fill={GOLD} />
        <path d="M-28 68 H28 V84 H-28 Z" fill={SKY} />
        <path d="M-24 84 H24 V100 H-24 Z" fill={SKY} />
        <path d="M-16 100 Q0 118 16 100 Z" fill={INK} />
        <path d="M-18 66 H18 M-14 82 H14 M-10 98 H10" strokeWidth={5} />
        <path d="M-18 4 C-24 18 -16 30 -8 22 C-2 16 2 16 8 22 C16 30 24 18 18 4 M-8 22 V42 M8 22 V42" fill="none" stroke={BLUE} strokeWidth={6} {...dash(e)} />
        <path d="M-44 -44 Q-34 -68 -10 -76" fill="none" stroke={CREAM} strokeWidth={7} {...dash(e)} />
        <Spark x={90} y={-98} r={11 + 4 * Math.sin(Math.PI * p)} fill={RED} rotate={20 * p} />
      </g>
    </>
  );
}

const gearPoints = (teeth: number, outer: number, inner: number) => {
  const points: string[] = [];
  const step = TAU / teeth;
  for (let i = 0; i < teeth; i++) {
    const a = i * step;
    const angles = [a - step * 0.28, a - step * 0.17, a + step * 0.17, a + step * 0.28];
    const radii = [inner, outer, outer, inner];
    angles.forEach((angle, j) => points.push(`${Math.cos(angle) * radii[j]} ${Math.sin(angle) * radii[j]}`));
  }
  return points.join(" ");
};

const GEAR_POINTS = gearPoints(8, 108, 84);

function Gear({ p }: Ctx) {
  const e = ease(p);
  const orbit = -Math.PI / 2 + TAU * e;
  return (
    <>
      <g transform={`rotate(${45 * e})`}>
        <polygon points={GEAR_POINTS} fill={BLUE} />
        <circle r={36 + 2 * Math.sin(Math.PI * p)} fill={CREAM} strokeWidth={8} />
        <circle r={16} fill={INK} />
        <path d="M-78 -42 Q-62 -68 -34 -76" fill="none" stroke={WHITE} strokeWidth={7} {...dash(e)} />
      </g>
      <Spark x={126 * Math.cos(orbit)} y={126 * Math.sin(orbit)} r={10} fill={GOLD} rotate={22 * p} />
    </>
  );
}

function Chart({ p }: Ctx) {
  const e = ease(p);
  const bars = [
    { x: -80, h: 42, c: BLUE },
    { x: -36, h: 68, c: MINT },
    { x: 8, h: 54, c: GOLD },
    { x: 52, h: 88, c: RED },
  ];
  const base = 76;
  return (
    <>
      <rect x={-120} y={-108} width={240} height={216} rx={24} fill={WHITE} />
      <path d="M-88 76 V-66 M-88 76 H88" fill="none" strokeWidth={7} />
      {bars.map((bar, i) => {
        const h = Math.max(7, bar.h * (0.18 + 0.82 * between(p, 0.08 + i * 0.12, 0.48 + i * 0.12)));
        return <rect key={i} x={bar.x} y={base - h} width={32} height={h} rx={8} fill={bar.c} strokeWidth={6} />;
      })}
      <path d="M-74 52 L-30 22 L14 34 L72 -34" fill="none" strokeWidth={7} {...dash(0.15 + 0.85 * e)} />
      <path d="M72 -34 l-18 2 m18 -2 l-4 18" fill="none" strokeWidth={7} opacity={between(p, 0.55, 1)} />
      <path d="M-88 76 H88" strokeWidth={7} />
      <Spark x={90} y={-84} r={10 + 4 * Math.sin(Math.PI * p)} fill={GOLD} rotate={18 * p} />
    </>
  );
}

function Graph({ p }: Ctx) {
  const e = ease(p);
  const nodes = [
    { x: -92, y: -64, c: BLUE },
    { x: 2, y: -104, c: GOLD },
    { x: 94, y: -58, c: RED },
    { x: -74, y: 54, c: MINT },
    { x: 14, y: 92, c: SKY },
    { x: 96, y: 42, c: GOLD },
  ];
  const edges: [number, number][] = [[0, 1], [1, 2], [0, 3], [1, 4], [2, 5], [3, 4], [4, 5], [0, 4]];
  return (
    <>
      {edges.map(([a, b], i) => {
        const from = nodes[a];
        const to = nodes[b];
        return <path key={i} d={`M${from.x} ${from.y} L${to.x} ${to.y}`} fill="none" stroke={BLUE} strokeWidth={7} {...dash(0.15 + 0.85 * between(p, i * 0.06, 0.55 + i * 0.06))} />;
      })}
      {nodes.map((n, i) => (
        <g key={i} transform={`translate(${n.x} ${n.y}) scale(${popIn(between(p, 0.12 + i * 0.08, 0.45 + i * 0.08))})`}>
          <circle r={22} fill={n.c} strokeWidth={7} />
          <circle r={6} fill={CREAM} stroke="none" />
        </g>
      ))}
      {(() => {
        const a = nodes[0];
        const b = nodes[1];
        return <circle cx={a.x + (b.x - a.x) * e} cy={a.y + (b.y - a.y) * e} r={8} fill={GOLD} strokeWidth={5} />;
      })()}
      <Spark x={-108} y={-100} r={10} fill={GOLD} rotate={18 * p} />
    </>
  );
}

function Scale({ p }: Ctx) {
  const e = ease(p);
  const tilt = -8 + 8 * e;
  const rad = (tilt * Math.PI) / 180;
  const endX = 90 * Math.cos(rad);
  const endY = -70 + 90 * Math.sin(rad);
  return (
    <>
      <Ground y={132} rx={96} ry={8} />
      <g transform={`translate(0 ${-2 * Math.sin(Math.PI * p)})`}>
        <path d="M0 -92 V118" fill="none" strokeWidth={10} />
        <path d="M-64 120 H64 L52 102 H-52 Z" fill={BLUE} />
        <circle cx={0} cy={-96} r={15} fill={GOLD} />
        <path d={`M${-endX} ${endY} L${endX} ${endY}`} strokeWidth={10} />
        <circle cx={0} cy={-70} r={10} fill={INK} />
        <g transform={`translate(${-endX} ${endY}) rotate(${-tilt})`}>
          <path d="M0 0 L-32 70 M0 0 L32 70" fill="none" strokeWidth={6} />
          <path d="M-42 70 H42 Q32 96 0 96 Q-32 96 -42 70 Z" fill={GOLD} />
          <circle cx={0} cy={62} r={16} fill={RED} />
        </g>
        <g transform={`translate(${endX} ${endY}) rotate(${-tilt})`}>
          <path d="M0 0 L-32 70 M0 0 L32 70" fill="none" strokeWidth={6} />
          <path d="M-42 70 H42 Q32 96 0 96 Q-32 96 -42 70 Z" fill={GOLD} />
          <circle cx={0} cy={62} r={16} fill={MINT} />
        </g>
        <Spark x={0} y={-122} r={9 + 5 * between(p, 0.55, 1)} fill={GOLD} rotate={18 * p} />
      </g>
    </>
  );
}

function Folder({ p }: Ctx) {
  const e = ease(p);
  const check = between(p, 0.45, 0.9);
  return (
    <>
      <Ground y={128} rx={102} ry={9} />
      <g transform={`translate(0 ${-2 * Math.sin(Math.PI * p)})`}>
        <path d="M-114 -76 H-40 Q-30 -76 -24 -66 L-14 -50 H110 Q122 -50 122 -38 V96 Q122 108 110 108 H-110 Q-122 108 -122 96 V-64 Q-122 -76 -114 -76 Z" fill={GOLD} />
        <g transform={`translate(0 ${-18 * e}) rotate(${3 * e} 0 -20)`}>
          <rect x={-82} y={-72} width={164} height={132} rx={12} fill={WHITE} />
          <path d="M-58 -44 H54 M-58 -18 H40 M-58 8 H48" strokeWidth={5} stroke={BLUE} {...dash(e)} />
          <circle cx={50} cy={34} r={10} fill={RED} stroke="none" />
        </g>
        <path d="M-122 -20 H122 V96 Q122 108 110 108 H-110 Q-122 108 -122 96 Z" fill={GOLD} />
        <path d="M-122 -20 H122" strokeWidth={8} />
        <path d="M-88 -6 H88" stroke={CREAM} strokeWidth={5} {...dash(e)} />
        <g transform={`translate(86 76) scale(${popIn(check)})`}>
          <circle r={24} fill={BLUE} />
          <path d="M-10 1 L-2 10 L12 -9" fill="none" stroke={WHITE} strokeWidth={7} {...dash(check)} />
        </g>
        <Spark x={-106} y={-98} r={10 + 4 * Math.sin(Math.PI * p)} fill={MINT} rotate={18 * p} />
      </g>
    </>
  );
}

function Envelope({ p }: Ctx) {
  const e = ease(p);
  const note = between(p, 0.35, 0.8);
  return (
    <>
      <Ground y={128} rx={106} ry={9} />
      <g transform={`translate(0 ${-2 * Math.sin(Math.PI * p)})`}>
        <rect x={-120} y={-40} width={240} height={146} rx={20} fill={CREAM} />
        <g transform={`translate(0 ${-16 * e}) scale(${0.96 + 0.04 * e})`}>
          <rect x={-88} y={-84} width={176} height={128} rx={10} fill={WHITE} />
          <path d="M-58 -54 H48 M-58 -30 H56 M-58 -6 H34" strokeWidth={5} stroke={BLUE} {...dash(e)} />
          <circle cx={54} cy={22} r={9} fill={RED} stroke="none" />
        </g>
        <path d="M-120 106 L-12 12 L120 106 Z" fill={PEACH} />
        <path d="M-120 -40 L-12 48 M120 -40 L12 48" fill="none" strokeWidth={7} />
        <path d="M-120 106 H120" strokeWidth={8} />
        <g transform={`translate(0 62) scale(${popIn(note)})`}>
          <circle r={22} fill={RED} />
          <path d="M0 -9 L3 -2 L10 0 L3 2 L0 9 L-3 2 L-10 0 L-3 -2 Z" fill={CREAM} stroke="none" />
        </g>
        <g transform={`translate(94 -82) scale(${0.7 + 0.3 * backOut(note)})`}>
          <circle r={18} fill={GOLD} />
          <Label x={0} y={6} size={20}>!</Label>
        </g>
        <Spark x={-104} y={-92} r={10 + 4 * Math.sin(Math.PI * p)} fill={BLUE} rotate={18 * p} />
      </g>
    </>
  );
}

function Shield({ p }: Ctx) {
  const e = ease(p);
  const check = between(p, 0.2, 0.8);
  const pulse = 1 + 0.025 * Math.sin(Math.PI * p);
  return (
    <>
      <g transform={`scale(${pulse})`}>
        <path d="M0 -112 C32 -94 68 -88 98 -88 V6 C98 62 52 98 0 118 C-52 98 -98 62 -98 6 V-88 C-68 -88 -32 -94 0 -112 Z" fill={BLUE} />
        <path d="M0 -90 C26 -76 54 -72 78 -72 V4 C78 50 42 80 0 96 C-42 80 -78 50 -78 4 V-72 C-54 -72 -26 -76 0 -90 Z" fill="none" stroke={CREAM} strokeWidth={5} />
        <path d="M-42 2 L-10 34 L50 -34" fill="none" stroke={INK} strokeWidth={20} {...dash(check)} />
        <path d="M-42 2 L-10 34 L50 -34" fill="none" stroke={MINT} strokeWidth={11} {...dash(check)} />
        <path d="M-66 -52 Q-48 -74 -22 -82" fill="none" stroke={WHITE} strokeWidth={7} {...dash(e)} />
      </g>
      <Spark x={102} y={-100} r={11 + 4 * Math.sin(Math.PI * p)} fill={GOLD} rotate={18 * p} />
      <Spark x={-106} y={88} r={8} fill={MINT} rotate={-16 * p} />
    </>
  );
}

function Network({ p }: Ctx) {
  const e = ease(p);
  const nodes = [
    { x: 0, y: -112, c: RED },
    { x: -106, y: -38, c: GOLD },
    { x: 106, y: -38, c: MINT },
    { x: -72, y: 86, c: SKY },
    { x: 72, y: 86, c: BLUE },
  ];
  return (
    <>
      <circle r={126} fill="none" stroke={SKY} strokeWidth={5} strokeDasharray="10 12" strokeDashoffset={-p * 44} />
      {nodes.map((n, i) => (
        <g key={i}>
          <path d={`M${n.x * 0.35} ${n.y * 0.35} L${n.x * 0.82} ${n.y * 0.82}`} strokeWidth={7} stroke={BLUE} {...dash(0.18 + 0.82 * between(p, i * 0.08, 0.55 + i * 0.08))} />
          {(() => {
            const t = (e * 1.2 + i * 0.2) % 1.2;
            return (
              <circle
                cx={n.x * 0.35 + n.x * 0.47 * t}
                cy={n.y * 0.35 + n.y * 0.47 * t}
                r={6}
                fill={GOLD}
                stroke="none"
                opacity={0.35 + 0.65 * Math.sin(Math.PI * (t / 1.2))}
              />
            );
          })()}
        </g>
      ))}
      <circle r={40} fill={BLUE} />
      <path d="M-18 -8 H18 M-18 8 H18" stroke={CREAM} strokeWidth={6} />
      <circle cx={-18} cy={-8} r={5} fill={GOLD} stroke="none" />
      <circle cx={18} cy={-8} r={5} fill={GOLD} stroke="none" />
      <circle cx={0} cy={8} r={5} fill={MINT} stroke="none" />
      {nodes.map((n, i) => (
        <g key={`node-${i}`} transform={`translate(${n.x} ${n.y}) scale(${popIn(between(p, 0.15 + i * 0.08, 0.45 + i * 0.08))})`}>
          <circle r={20} fill={n.c} strokeWidth={7} />
          <circle r={5} fill={CREAM} stroke="none" />
        </g>
      ))}
      <Spark x={-104} y={-98} r={10 + 4 * Math.sin(Math.PI * p)} fill={GOLD} rotate={18 * p} />
    </>
  );
}

function Calculator({ p, state }: Ctx) {
  const value = valueText(state, "0");
  const size = fitTextSize(value, 92, 40);
  const press = 4 * Math.sin(Math.PI * between(p, 0.12, 0.58));
  const solved = between(p, 0.55, 0.95);
  const colors = [CREAM, CREAM, CREAM, GOLD, CREAM, CREAM, CREAM, GOLD, CREAM, CREAM, CREAM, RED, MINT, CREAM, GOLD, MINT];
  return (
    <>
      <Ground y={132} rx={76} ry={8} />
      <g transform={`translate(0 ${-2 * Math.sin(Math.PI * p)})`}>
        <rect x={-88} y={-126} width={176} height={252} rx={28} fill={BLUE} />
        <rect x={-64} y={-98} width={128} height={54} rx={10} fill={CREAM} strokeWidth={6} />
        <Label x={50} y={-58} size={size} anchor="end">{value}</Label>
        <path d="M-52 -78 H-28" stroke={BLUE} strokeWidth={5} opacity={0.5} />
        {colors.map((fill, i) => {
          const col = i % 4;
          const row = Math.floor(i / 4);
          const x = -58 + col * 32;
          const y = -20 + row * 34;
          const active = i === 9;
          return <rect key={i} x={x} y={y + (active ? press : 0)} width={24} height={24} rx={7} fill={active ? RED : fill} strokeWidth={5} />;
        })}
        <g transform={`translate(62 108) scale(${popIn(solved)})`}>
          <circle r={12} fill={MINT} strokeWidth={5} />
          <path d="M-5 0 L-1 4 L6 -4" fill="none" stroke={INK} strokeWidth={4} {...dash(solved)} />
        </g>
        <Spark x={82} y={-114} r={10 + 4 * Math.sin(Math.PI * p)} fill={GOLD} rotate={18 * p} />
      </g>
    </>
  );
}

const ART = {
  milk: Milk,
  store: Store,
  cache: Cache,
  clock: Clock,
  price: Price,
  server: Server,
  database: Database,
  laptop: Laptop,
  phone: Phone,
  cloud: Cloud,
  key: Key,
  lock: Lock,
  book: Book,
  apple: Apple,
  cart: Cart,
  wallet: Wallet,
  coin: Coin,
  house: House,
  car: Car,
  person: Person,
  globe: Globe,
  sun: Sun,
  moon: Moon,
  planet: Planet,
  rocket: Rocket,
  atom: Atom,
  cell: Cell,
  plant: Plant,
  leaf: Leaf,
  water: Water,
  heart: Heart,
  brain: Brain,
  magnet: Magnet,
  battery: Battery,
  bulb: Bulb,
  gear: Gear,
  chart: Chart,
  graph: Graph,
  scale: Scale,
  folder: Folder,
  envelope: Envelope,
  shield: Shield,
  network: Network,
  calculator: Calculator,
} satisfies Record<string, (ctx: Ctx) => ReactNode>;

type AssetName = keyof typeof ART;
const ASSET_NAMES = new Set<string>(Object.keys(ART));

const isAsset = (asset: string): asset is AssetName => ASSET_NAMES.has(asset);

export const Art = ({ asset, progress, state }: ArtProps) => {
  const p = clamp01(progress);
  const Renderer = isAsset(asset) ? ART[asset] : null;
  return (
    <g
      stroke={INK}
      strokeWidth={8}
      strokeLinecap="round"
      strokeLinejoin="round"
      fill="none"
      fontFamily="Arial, Helvetica, sans-serif"
    >
      {Renderer ? (
        <Renderer p={p} state={state} />
      ) : (
        <>
          <circle r={72} fill={CREAM} />
          <path d="M-28 -18 Q0 -54 28 -18 Q28 6 0 18 V34" fill="none" strokeWidth={12} />
          <circle cx={0} cy={58} r={10} fill={INK} stroke="none" />
        </>
      )}
    </g>
  );
};
