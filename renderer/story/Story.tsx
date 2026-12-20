import React, { useId } from "react";
import { AbsoluteFill, useCurrentFrame, useVideoConfig } from "remotion";
import { Art } from "./Art";
import type { Storyboard } from "./types";

type Beat = Storyboard["beats"][number];
type ObjectArt = Beat["objects"][number];
type Point = { x: number; y: number };
type Slot = Point & { size: number; labelWidth: number; labelOffset: number };
type Motion = { dx?: number; dy?: number; scale?: number; tilt?: number; opacity?: number; wipe?: number };
type Cue = { p: number; enter: number; time: number; i: number; count: number };
type Pose = Slot & { scale: number; tilt: number; opacity: number; wipe: number; progress: number };

const ink = "#172c46";
const cream = "#fff8e7";
const blue = "#3165df";
const red = "#e95339";
const gold = "#ffcb48";
const paper = ["#fff0bd", "#e2f2fe", "#daf4e6"];
const sand = "#f5f0e5";
const rule = "#d3caba";
const mono = "Menlo, Monaco, monospace";
const margin = 96;
const safeWidth = 1080 - 2 * margin;
const accent = [blue, red, "#217859"];
const clamp = (n: number) => Math.max(0, Math.min(1, n));
const mix = (a: number, b: number, p: number) => a + (b - a) * p;
const ease = (p: number) => (1 - Math.cos(Math.PI * clamp(p))) / 2;
const sparkle = "M0 -1Q.12 -.12 1 0Q.12 .12 0 1Q-.12 .12 -1 0Q-.12 -.12 0 -1Z";
const slot = (x: number, y: number, size: number, labelWidth = 230, labelOffset = size * 157 + 53): Slot =>
  ({ x, y, size, labelWidth, labelOffset });

const layout = (fn: (n: number) => Slot[]): ((n: number) => Slot[]) => (n) => n > 0 ? fn(n) : [];
const layouts = {
  analogy: layout((n) => n === 1 ? [slot(540, 895, 1.98, 420)] : n === 2
    ? [slot(300, 810, 1.2, 280), slot(770, 1078, 1.05, 270)]
    : [slot(540, 650, 1.02, 310), slot(295, 1115, 0.94), slot(785, 1115, 0.94)]),
  simulation: layout((n) => n === 1 ? [slot(540, 845, 1.65, 380)] : n === 2
    ? [slot(320, 840, 1.04), slot(760, 840, 1.04)]
    : [slot(540, 650, 1.02, 310), slot(295, 1115, 0.94), slot(785, 1115, 0.94)]),
  journey: layout((n) => n === 1 ? [slot(540, 870, 1.71)] : n === 2
    ? [slot(240, 735, 0.91), slot(840, 1195, 0.91)]
    : [slot(210, 690, 0.74), slot(540, 960, 0.74), slot(870, 1230, 0.74)]),
  beforeAfter: layout((n) => n === 1 ? [slot(540, 920, 1.72, 350)] : n === 2
    ? [slot(292, 943, 1.0), slot(788, 943, 1.0)]
    : [slot(292, 943, 1.0), slot(788, 730, 0.85), slot(788, 1146, 0.85)]),
  comparison: layout((n) => Array.from({ length: n }, (_, i) => slot(540 + (i - (n - 1) / 2) * (n === 3 ? 310 : 430), 915, n === 1 ? 1.67 : n === 2 ? 1.06 : 0.76))),
  inside: layout((n) => n === 1 ? [slot(540, 908, 1.68, 360)] : n === 2
    ? [slot(328, 918, 1.03), slot(736, 918, 0.84)]
    : [slot(328, 918, 1.03), slot(736, 715, 0.82), slot(736, 1120, 0.82)]),
  derivation: layout((n) => n === 1 ? [slot(540, 844, 1.42, 360)] : n === 2
    ? [slot(370, 681, 0.61, 212), slot(710, 901, 0.61, 212)]
    : [slot(322, 835, 0.57, 212), slot(756, 696, 0.56, 212), slot(756, 1142, 0.56, 212)]),
  timeline: layout((n) => Array.from({ length: n }, (_, i) => slot(540 + (i - (n - 1) / 2) * (n === 3 ? 305 : 432), 830, n === 1 ? 1.45 : n === 2 ? 1.04 : 0.76))),
};

type Format = keyof typeof layouts;
type ArtDirection = { label: string; accent: string; wash: string; texture: "grid" | "dots" | "rule" };

const direction: Record<Format, ArtDirection> = {
  analogy: { label: "ANALOGY", accent: "#9c572b", wash: "#f8e8c9", texture: "dots" },
  simulation: { label: "SIMULATION", accent: "#2856a1", wash: "#dfebfb", texture: "grid" },
  journey: { label: "FOLLOW THE PATH", accent: "#654498", wash: "#ede7f7", texture: "dots" },
  beforeAfter: { label: "BEFORE & AFTER", accent: "#984530", wash: "#f4e8dc", texture: "rule" },
  comparison: { label: "SIDE BY SIDE", accent: "#35579b", wash: "#e9edf6", texture: "rule" },
  inside: { label: "LOOK INSIDE", accent: "#216751", wash: "#dcefe5", texture: "grid" },
  derivation: { label: "WORK IT OUT", accent: "#975234", wash: "#f4e8d4", texture: "rule" },
  timeline: { label: "FOLLOW THE SEQUENCE", accent: "#405d83", wash: "#e2ecf1", texture: "grid" },
};

const storyFormat = (value: string | undefined): Format =>
  value && Object.prototype.hasOwnProperty.call(layouts, value) ? value as Format : "analogy";
const ordinal = (value: number) => String(value).padStart(2, "0");

const motions: Record<string, (cue: Cue) => Motion> = {
  pop: ({ enter, time }) => ({
    scale: 0.87 + 0.13 * enter + 0.12 * Math.sin(Math.PI * enter) + 0.03 * Math.sin(time * 2.8),
    dy: 10 * Math.sin(time * 2.4),
  }),
  draw: ({ p, time }) => ({
    wipe: clamp(p / 0.88),
    dy: 9 * Math.sin(time * 2.4),
    scale: 1 + 0.025 * Math.sin(time * 2.8),
  }),
  travel: ({ time, i }) => ({
    dy: 9 * Math.sin(time * 2.4 + i * 0.9),
    scale: 1 + 0.025 * Math.sin(time * 2.8 + i),
  }),
  transform: ({ p, time }) => ({
    scale: 1 - 0.31 * Math.sin(Math.PI * p) ** 2 + 0.015 * Math.sin(time * 2.5),
    tilt: 27 * Math.sin(2 * Math.PI * p) + 2 * Math.sin(time * 2.2),
    dy: 5 * Math.sin(time * 2.4),
  }),
  countdown: ({ time }) => ({
    dy: 7 * Math.sin(time * 2.4),
    scale: 1 + 0.02 * Math.sin(time * 2.8),
  }),
  highlight: ({ p, i, count, time }) => ({
    scale: 0.93 + 0.07 * Math.sin(Math.PI * clamp(p * count - i)) + 0.02 * Math.sin(time * 2.8),
    dy: 6 * Math.sin(time * 2.4),
  }),
  split: ({ p, i, time }) => ({
    tilt: (i % 2 ? -1 : 1) * 13 * Math.sin(Math.PI * p) + 2 * Math.sin(time * 2.3),
    dy: 5 * Math.sin(time * 2.4 + i),
  }),
  zoom: ({ p, time }) => ({
    scale: 1 + 0.22 * clamp(p) + 0.02 * Math.sin(time * 2.7),
    tilt: -5 * (1 - clamp(p)) + 1.5 * Math.sin(time * 2.2),
    dy: 6 * Math.sin(time * 2.4),
  }),
  simulate: ({ time, i, p }) => ({
    dy: -36 * Math.abs(Math.sin(time * 4.8 - i * 0.9)) * Math.sin(Math.PI * p) + 4 * Math.sin(time * 2.4 + i),
    tilt: 7 * Math.sin(time * 5 - i * 0.9),
  }),
  changeState: ({ p, time }) => ({
    scale: 1 + 0.17 * Math.sin(Math.PI * p) ** 6 + 0.025 * Math.sin(time * 2.8),
    tilt: 3 * Math.sin(time * 2.5),
  }),
  orbit: ({ p, i, time }) => ({
    tilt: 10 * Math.sin(2 * Math.PI * p + i * 0.6) + 2 * Math.sin(time * 2.3),
    dy: 5 * Math.sin(time * 2.4 + i),
  }),
  pulse: ({ time, i }) => ({
    scale: 1 + 0.1 * Math.sin(time * 4.2 + i * 0.7) ** 2,
    dy: 6 * Math.sin(time * 2.4 + i),
  }),
  reveal: ({ p, time }) => {
    const settled = ease(p / 0.55);
    return { dy: 35 * (1 - settled) + 10 * Math.sin(time * 2.4) * settled, opacity: settled };
  },
  swap: ({ p, i, time }) => ({
    tilt: (i % 2 ? 1 : -1) * 12 * Math.sin(Math.PI * p) + 2 * Math.sin(time * 2.3),
    dy: 5 * Math.sin(time * 2.4 + i),
  }),
  rise: ({ p, i, time }) => ({
    dy: 48 * (1 - clamp(p)) + 9 * Math.sin(time * 2.4 + i * 0.9),
  }),
  trace: ({ time }) => ({
    dy: 6 * Math.sin(time * 2.4),
    scale: 1 + 0.02 * Math.sin(time * 2.8),
  }),
};

function pose(beat: Beat, target: Slot, i: number, elapsed: number, duration: number, fps: number): Pose {
  const p = clamp(elapsed / Math.max(1, duration - 1));
  const enter = ease(elapsed / Math.max(1, Math.min(fps * 0.42, duration - 1)));
  const { dx = 0, dy = 0, scale = 1, tilt = 0, opacity = 1, wipe = 1 } =
    motions[beat.action]?.({ p, enter, i, time: elapsed / fps, count: beat.objects.length }) ?? {};
  return { ...target, x: target.x + dx, y: target.y + dy, scale: target.size * scale, tilt, opacity, wipe, progress: p };
}

function matches(before: readonly ObjectArt[], after: readonly ObjectArt[]) {
  const result = after.map(() => -1);
  const used = new Set<number>();
  for (const exact of [true, false]) {
    after.forEach((object, i) => {
      if (result[i] !== -1) return;
      const j = before.findIndex((old, j) => !used.has(j) && old.asset === object.asset &&
        (exact ? old.label === object.label : object.asset !== "custom" || JSON.stringify(old.paths) === JSON.stringify(object.paths)));
      if (j < 0) return;
      result[i] = j;
      used.add(j);
    });
  }
  return result;
}

const shorten = (value: string, limit: number) => {
  const chars = Array.from(value.trim());
  return chars.length > limit ? `${chars.slice(0, limit - 1).join("").trimEnd()}…` : chars.join("");
};
const units = (value: string) => Array.from(value).reduce((total, c) =>
  total + (/\s/.test(c) ? 0.34 : /[ilI1.,:;'!|]/.test(c) ? 0.37 : /[mwMW@%—]/.test(c) ? 1 : /[a-z0-9]/.test(c) ? 0.65 : 1.12), 0);
const fit = (value: string, size: number, width: number) => Math.min(size, width / Math.max(1, units(value)));

function captionLines(value: string) {
  const parts = value.trim().split(/\s*(?:\||\n)\s*/).filter(Boolean);
  const text = shorten(parts.join(" ").replace(/\s+/g, " "), 62);
  if (parts.length === 2 && parts.join(" ") === text) return parts;
  if (units(text) < 19) return [text];
  const words = text.split(" ");
  let best = [text];
  let score = units(text);
  for (let i = 1; i < words.length; i++) {
    const a = words.slice(0, i).join(" ");
    const b = words.slice(i).join(" ");
    const width = Math.max(units(a), units(b));
    if (width < score) {
      score = width;
      best = [a, b];
    }
  }
  return best;
}

function Frame({ format, slots, progress, id }: { format: Format; slots: Slot[]; progress: number; id: string }) {
  const style = direction[format];
  const nodes = slots.map(({ x, y }) => `${x} ${y}`).join("L");
  const track = slots.length > 1 ? `M${nodes}` : "M225 1140Q490 1135 822 703";
  switch (format) {
    case "simulation":
      return <g>
        <rect x="130" y="511" width="820" height="837" rx="30" fill="#f3f8ff" stroke={style.accent} strokeWidth="3" />
        <rect x="149" y="531" width="782" height="795" rx="18" fill={`url(#${id}-grid)`} stroke="none" />
        <path d="M151 568h778M151 1302h778" stroke={style.accent} strokeWidth="3" opacity=".25" />
        <path d="M165 545h29m-14-9v18m703-9h29m-14-9v18" stroke={style.accent} strokeWidth="3" />
        <path d="M166 1235h748" fill="none" stroke={style.accent} strokeWidth="3" strokeDasharray="1 21" opacity=".42" />
        <path d="M166 1302h748" stroke={style.accent} pathLength="1" strokeDasharray={`${progress} 1`} strokeWidth="5" />
      </g>;
    case "journey":
      return <g>
        <path d={track} stroke="#d8c9ec" strokeWidth="82" fill="none" />
        <path d={track} stroke={style.accent} strokeWidth="4" strokeDasharray="8 18" fill="none" />
        <path d={track} stroke={style.accent} strokeWidth="6" pathLength="1" strokeDasharray={`${ease(progress)} 1`} fill="none" />
        {slots.map(({ x, y, size }, i) => <circle key={i} cx={x} cy={y} r={size * 153} fill={paper[i]} stroke={style.accent} strokeWidth="3" />)}
      </g>;
    case "beforeAfter":
      return <g>
        {slots.length > 1 && [false, true].map((after, i) => <g key={i}>
          <rect x={120 + i * 432} y="520" width="408" height="833" rx="28" fill={after ? paper[2] : paper[0]} stroke={style.accent} strokeWidth="2" />
          <path d={`M${149 + i * 432} 619h350`} stroke={after ? accent[2] : style.accent} strokeWidth="3" opacity=".35" />
          <text x={324 + i * 432} y="587" fill={after ? accent[2] : style.accent} fontFamily={mono} fontSize="24" letterSpacing="4" stroke="none">{after ? "AFTER" : "BEFORE"}</text>
        </g>)}
        {slots.length > 1 && <g transform="translate(540 939)">
          <circle r="35" fill={cream} stroke={style.accent} strokeWidth="3" />
          <path d="M-15 0h30M4-11l11 11L4 11" fill="none" stroke={style.accent} strokeWidth="4" />
        </g>}
      </g>;
    case "comparison":
      return <g>
        <rect x="119" y="616" width="842" height="716" rx="28" fill="#f9faff" stroke={style.accent} strokeWidth="2" />
        <path d="M142 716h796M142 1251h796" stroke={style.accent} strokeWidth="2" opacity=".25" />
        {slots.slice(1).map((s, i) => <path key={i} d={`M${(slots[i].x + s.x) / 2} 717v534`} stroke={style.accent} strokeWidth="2" opacity=".35" />)}
        {slots.map(({ x }, i) => <g key={i} transform={`translate(${x} 672)`}>
          <circle r="22" fill={accent[i]} stroke="none" />
          <text y="7" fill="#fff" fontFamily={mono} fontSize="20" stroke="none">{String.fromCharCode(65 + i)}</text>
        </g>)}
      </g>;
    case "inside":
      return <g>
        <ellipse cx={slots[0]?.x ?? 540} cy={slots[0]?.y ?? 908} rx={slots.length > 1 ? 206 : 344} ry={slots.length > 1 ? 206 : 344} fill="#edf8ee" stroke={style.accent} strokeWidth="3" />
        <ellipse cx={slots[0]?.x ?? 540} cy={slots[0]?.y ?? 908} rx={slots.length > 1 ? 224 : 363} ry={slots.length > 1 ? 224 : 363} fill="none" stroke={style.accent} strokeWidth="3" strokeDasharray="3 14" opacity=".6" />
        {slots.length > 1 && <>
          <rect x="561" y="549" width="358" height="805" rx="28" fill="#f4fbf5" stroke={style.accent} strokeWidth="3" />
          {slots.length === 3 && <path d="M582 946h316" stroke={style.accent} strokeWidth="3" opacity=".3" />}
          <path d="M501 918h60" stroke={style.accent} strokeWidth="6" />
          <circle cx="562" cy="918" r="10" fill={cream} stroke={style.accent} strokeWidth="3" />
        </>}
      </g>;
    case "derivation":
      return <g>
        <rect x="171" y="497" width="754" height="890" rx="34" fill="#dacfb7" stroke="none" />
        <rect x="154" y="479" width="754" height="890" rx="34" fill="#fffff7" />
        {Array.from({ length: 11 }, (_, i) => <path key={i} d={`M177 ${570 + i * 74}H883`} stroke="#dbe6f5" strokeWidth="4" />)}
        <path d="M256 504v838" stroke="#f3b9a6" strokeWidth="4" />
        {slots.length > 1 && <path d={track} stroke={red} strokeWidth="5" strokeDasharray="9 17" fill="none" />}
      </g>;
    case "timeline":
      return <g>
        <path d="M127 1260H953" stroke="#d6dfed" strokeWidth="16" />
        <path d="M127 1260H953" stroke={blue} strokeWidth="10" pathLength="1" strokeDasharray={`${progress} 1`} />
        {slots.map(({ x }, i) => <g key={i}>
          <path d={`M${x} 1206v42`} stroke="#8b9baa" strokeWidth="4" strokeDasharray="4 10" />
          <circle cx={x} cy="1260" r="25" fill={i / Math.max(1, slots.length - 1) <= progress ? gold : cream} strokeWidth="5" />
          <text x={x} y="1333" fill={style.accent} fontFamily={mono} fontSize="28" stroke="none">{ordinal(i + 1)}</text>
        </g>)}
      </g>;
    default:
      return <g>
        <ellipse cx="540" cy="905" rx="338" ry="361" fill="#fff5d9" stroke="none" transform="rotate(-14 540 905)" />
        <ellipse cx="540" cy="905" rx="357" ry="380" fill="none" stroke={style.accent} strokeWidth="3" strokeDasharray="8 18" opacity=".5" transform="rotate(-14 540 905)" />
        {slots.length > 1 && <path d={track} stroke={style.accent} strokeWidth="5" strokeDasharray="7 17" fill="none" />}
        {[{ x: 173, y: 625, r: 24 }, { x: 900, y: 1150, r: 19 }].map(({ x, y, r }) =>
          <path key={x} d={sparkle} transform={`translate(${x} ${y}) scale(${r})`} fill={style.accent} stroke="none" opacity=".65" />)}
      </g>;
  }
}

function ActionMark({ name, target, i, count, p, time }: { name: string; target: Slot; i: number; count: number; p: number; time: number }) {
  const { x, y, size } = target;
  if (name === "countdown" && i !== 0) return null;
  const r = 160 * size + 22;
  const color = accent[i];
  switch (name) {
    case "countdown":
      return <g transform={`translate(${x + r * 0.78} ${y - r - 64})`}>
        <circle r="54" fill={cream} strokeWidth="5" />
        <circle r="43" fill="none" pathLength="1" strokeDasharray={`${1 - p} 1`} stroke={p > 0.75 ? red : blue} strokeWidth="7" transform="rotate(-90)" />
        <path d={`M0 -21V-8M0 8V21M-21 0H-8M8 0H21`} fill="none" stroke={ink} strokeWidth="5" />
      </g>;
    case "highlight": {
      if (i !== Math.min(count - 1, Math.floor(p * count))) return null;
      const pulse = 12 * Math.sin(time * 3.2);
      const sweep = (time * 0.32) % 1;
      return <g>
        <circle cx={x} cy={y} r={r + pulse} fill="none" stroke={gold} strokeWidth="16" />
        <circle cx={x} cy={y} r={r + 24} fill="none" stroke={gold} strokeWidth="7" pathLength="1" strokeDasharray="0.22 0.78" strokeDashoffset={-sweep} transform={`rotate(-90 ${x} ${y})`} />
      </g>;
    }
    case "trace":
      return <ellipse cx={x} cy={y} rx={r} ry={r * 0.87} transform={`rotate(-12 ${x} ${y})`} fill="none" stroke={red} strokeWidth="9" pathLength="1" strokeDasharray={`${clamp(p)} 1`} />;
    case "orbit": {
      const angle = -Math.PI / 2 + 2 * Math.PI * p;
      return <g transform={`rotate(-16 ${x} ${y})`}>
        <ellipse cx={x} cy={y} rx={r} ry={r * 0.78} fill="none" stroke={color} strokeWidth="4" strokeDasharray="6 15" />
        <circle cx={x + r * Math.cos(angle)} cy={y + r * 0.78 * Math.sin(angle)} r="14" fill={color} strokeWidth="5" />
      </g>;
    }
    case "swap":
      return i === 0 ? <g transform="translate(540 430)">
        <circle r="43" fill={gold} strokeWidth="5" />
        <path d="M-20 -3A21 21 0 0 1 19 -10M11 -19L20 -10L8 -8M20 3A21 21 0 0 1 -19 10M-11 19L-20 10L-8 8" fill="none" strokeWidth="5" />
      </g> : null;
    case "pulse": {
      const phase = (time * 1.15) % 1;
      return <circle cx={x} cy={y} r={r + 25 * phase} opacity={1 - phase} fill="none" stroke={color} strokeWidth="5" />;
    }
    case "changeState":
    case "transform":
      return <path d={sparkle} fill={gold} stroke="none" opacity={Math.sin(Math.PI * p)} transform={`translate(${x + r * 0.82} ${y - r * 0.8}) scale(${17 + 36 * Math.sin(Math.PI * p)})`} />;
    case "draw":
      return <path d={`M${x - r * 0.8} ${y + r * 0.86}h${1.6 * r}`} stroke={color} strokeWidth="7" pathLength="1" strokeDasharray={`${clamp(p)} 1`} />;
    default:
      return null;
  }
}

function Artwork({ object, progress }: { object: ObjectArt; progress: number }) {
  if (object.asset === "custom") return <g>{object.paths?.map(({ d, fill }, i) => <path key={i} d={d} fill={fill} />)}</g>;
  const asset = object.asset === "planet" && /\bearth\b/i.test(object.label) ? "globe" : object.asset;
  return <Art asset={asset} progress={progress} state={object.state} />;
}

function Figure({ object, at, id, previous, blend = 1 }: { object: ObjectArt; at: Pose; id: string; previous?: ObjectArt; blend?: number }) {
  const label = shorten(object.label, 16);
  const oldLabel = previous ? shorten(previous.label, 16) : label;
  const artChanged = previous && (previous.state !== object.state ||
    (object.asset === "custom" && JSON.stringify(previous.paths) !== JSON.stringify(object.paths)));
  const shown = artChanged && blend < 0.5 ? previous : object;
  const artOverhang = Math.max(0, at.scale * (1 + 0.35 * Math.abs(Math.sin(at.tilt * Math.PI / 180))) - at.size);
  const labelY = at.y + at.labelOffset + 153 * artOverhang;
  const labelAt = (text: string) => {
    if (!text) return null;
    const width = Math.min(at.labelWidth, 44 + 32 * units(text));
    return <g>
      <rect x={at.x - width / 2} y={labelY - 27} width={width} height="54" rx="12" fill="#fffcf2" stroke={ink} strokeWidth="2.5" />
      <text x={at.x} y={labelY + 10} fill={ink} stroke="none" fontWeight="700" fontSize={fit(text, 32, width - 29)}>{text}</text>
    </g>;
  };
  if (at.opacity <= 0) return null;
  return <g opacity={at.opacity}>
    <ellipse cx={at.x} cy={at.y + 150 * at.size + 20} rx={122 * at.size} ry={13 * at.size} opacity=".31" fill="#b9a78c" stroke="none" />
    <g transform={`translate(${at.x} ${at.y}) rotate(${at.tilt}) scale(${at.scale})`}>
      {at.wipe < 1 && <clipPath id={id}><rect x="-161" y="-161" width={322 * at.wipe} height="322" stroke="none" /></clipPath>}
      <g clipPath={at.wipe < 1 ? `url(#${id})` : undefined}>
        <Artwork object={shown} progress={at.progress} />
      </g>
    </g>
    {labelAt(blend < 0.5 ? oldLabel : label)}
  </g>;
}

export const Story = ({ story }: { story: Storyboard }) => {
  const frame = useCurrentFrame();
  const { fps, durationInFrames } = useVideoConfig();
  const id = `story-${useId().replace(/[^\w-]/g, "")}`;
  const end = Math.max(1, story.durationInFrames || durationInFrames);
  const index = Math.max(0, story.beats.findLastIndex((beat) => beat.from <= frame));
  const beat = story.beats[index];
  const before = story.beats[index - 1];
  const elapsed = Math.max(0, frame - (beat?.from ?? 0));
  const duration = Math.max(1, (story.beats[index + 1]?.from ?? end) - (beat?.from ?? 0));
  const priorDuration = before && beat ? Math.max(1, beat.from - before.from) : 1;
  const p = clamp(elapsed / Math.max(1, duration - 1));
  const cut = clamp(elapsed / Math.max(1, Math.min(fps * 0.36, duration - 1)));
  const blend = before && duration > 1 ? ease(cut) : 1;
  const move = ease((cut - 0.26) / 0.74);
  const format = storyFormat(beat?.format);
  const oldFormat = storyFormat(before?.format);
  const style = direction[format];
  const slots = layouts[format](beat?.objects.length ?? 0);
  const oldSlots = layouts[oldFormat](before?.objects.length ?? 0);
  const links = matches(before?.objects ?? [], beat?.objects ?? []);
  const oldAt = (i: number) => pose(before!, oldSlots[i], i, priorDuration - 1, priorDuration, fps);
  const heading = shorten(beat?.heading || story.title, 24);
  const headSize = fit(heading, 110, safeWidth);
  const lines = captionLines(beat?.caption ?? "");
  const capSize = Math.min(...lines.map((line) => fit(line, 62, safeWidth - 88)));
  const headerRise = (before?.heading === beat?.heading ? 0 : 18 * (1 - ease(elapsed / (fps * 0.24))));
  const panelTravel = before && oldFormat !== format ? 26 * (1 - blend) : 0;
  const chapterCount = Math.max(1, story.beats.length);
  const chapterGap = Math.min(8, safeWidth / (2 * chapterCount));
  const chapterWidth = (safeWidth - (chapterCount - 1) * chapterGap) / chapterCount;
  const time = frame / fps;
  const route = beat?.action === "travel" ? slots.map(({ x, y, size }) => ({ x, y: y - 149 * size })) : [];
  if (route.length === 1) {
    const center = route[0];
    route.splice(0, 1, {x: center.x - 240, y: center.y}, {x: center.x + 240, y: center.y});
  }
  const previousFrame = before && oldFormat !== format && blend < 0.5;
  const figures = (beat?.objects ?? []).map((object, i) => {
    const target = pose(beat!, slots[i], i, elapsed, duration, fps);
    const j = links[i];
    const old = before && j >= 0 && blend < 1 ? oldAt(j) : undefined;
    const at: Pose = old ? {
      ...target,
      x: mix(old.x, target.x, move),
      y: mix(old.y, target.y, move) + (j === i ? 0 : Math.sign(j - i) * 48 * Math.sin(Math.PI * move)),
      size: mix(old.size, target.size, move),
      labelOffset: mix(old.labelOffset, target.labelOffset, move), labelWidth: mix(old.labelWidth, target.labelWidth, move),
      scale: mix(old.scale, target.scale, move), tilt: mix(old.tilt, target.tilt, move), opacity: blend < 0.5 ? old.opacity : target.opacity,
      wipe: mix(old.wipe, target.wipe, move), progress: blend < 0.5 ? old.progress : target.progress,
    } : {
      ...target,
      y: target.y + (before && j < 0 ? 32 * (1 - blend) : 0),
      opacity: target.opacity * (before && j < 0 ? clamp(2 * blend - 1) : 1),
    };
    return { object, at, old: old ? before?.objects[j] : undefined };
  });

  return <AbsoluteFill style={{ background: sand }}>
    <svg viewBox="0 0 1080 1920" width="100%" height="100%" style={{ fontFamily: "Arial, sans-serif", fontWeight: 800, textAnchor: "middle", stroke: ink, strokeWidth: 8, strokeLinejoin: "round", strokeLinecap: "round" }}>
      <defs>
        <pattern id={`${id}-dots`} width="33" height="33" patternUnits="userSpaceOnUse"><circle cx="5" cy="5" r="1.75" fill="#697180" fillOpacity=".26" stroke="none" /></pattern>
        <pattern id={`${id}-grid`} width="33" height="33" patternUnits="userSpaceOnUse"><path d="M33 0H0V33" fill="none" stroke="#73869b" strokeOpacity=".28" strokeWidth="2" /></pattern>
        <pattern id={`${id}-rule`} width="32" height="47" patternUnits="userSpaceOnUse"><path d="M0 46H32" stroke="#748091" strokeOpacity=".16" strokeWidth="2" /></pattern>
      </defs>
      <g transform={`translate(${margin} 129)`} stroke="none">
        <rect y="-32" width="44" height="44" rx="11" fill={ink} />
        <path d={sparkle} transform="translate(22 -10) scale(13)" fill={cream} />
        <text x="63" y="-1" fill={ink} textAnchor="start" fontSize="26" letterSpacing="3.5">PROFESSOR WHY</text>
        <text x={safeWidth} y="-1" fill={ink} textAnchor="end" fontFamily={mono} fontSize="26" letterSpacing="2">{ordinal(index + 1)} / {ordinal(story.beats.length)}</text>
      </g>
      <path d={`M${margin} 168h${safeWidth}`} stroke={rule} strokeWidth="3" />
      <text x={margin} y="313" transform={`translate(0 ${headerRise})`} fill={ink} textAnchor="start" fontFamily="Georgia, serif" fontWeight="700" letterSpacing="-3" fontSize={headSize} stroke="none">{heading}</text>
      <rect x={margin} y="390" width={safeWidth} height="1083" rx="37" fill={previousFrame ? direction[oldFormat].wash : style.wash} stroke="none" />
      <rect x={margin} y="390" width={safeWidth} height="1083" rx="37" fill={`url(#${id}-${previousFrame ? direction[oldFormat].texture : style.texture})`} stroke="none" />
      <path d={`M${margin + 29} 470h${safeWidth - 58}`} stroke={previousFrame ? direction[oldFormat].accent : style.accent} strokeWidth="2" opacity=".38" />
      <g fill={style.accent} stroke="none">
        <circle cx={margin + 37} cy="435" r="6" />
        <text x={margin + 58} y="443" textAnchor="start" fontFamily={mono} fontSize="23" letterSpacing="2.5">{style.label}</text>
      </g>
      <g transform={`translate(0 ${previousFrame ? -22 * blend : panelTravel})`} opacity={before && oldFormat !== format ? 0.6 + 0.4 * Math.abs(2 * blend - 1) : 1}>
        {previousFrame
          ? <Frame format={oldFormat} slots={oldSlots} progress={1} id={id} />
          : <Frame format={format} slots={slots} progress={p} id={id} />}
      </g>
      {route.length > 1 && <g fill="none" strokeWidth="6">
        <path d={`M${route.map(({ x, y }) => `${x} ${y}`).join("L")}`} stroke="#b6c4d9" strokeDasharray="7 15" />
        <path d={`M${route.map(({ x, y }) => `${x} ${y}`).join("L")}`} pathLength="1" stroke={blue} strokeDasharray={`${ease(p / 0.85)} 1`} />
        {Array.from({ length: Math.min(3, Math.max(1, slots.length - 1)) }, (_, i) => {
          const span = Math.max(1, route.length - 1);
          const at = ease((p - i * 0.12) / 0.78) * span;
          const j = Math.min(span - 1, Math.floor(at));
          const local = at - j;
          const x = mix(route[j].x, route[j + 1].x, local);
          const y = mix(route[j].y, route[j + 1].y, local) - 31 * Math.abs(Math.sin(Math.PI * local));
          return <g key={i} transform={`translate(${x} ${y}) rotate(${mix(-8, 8, local)})`} opacity={ease((p - 0.02) / 0.12) * (1 - ease((p - 0.85) / 0.12))}>
            <rect x="-19" y="-19" width="38" height="38" rx="10" fill={i === 1 ? red : gold} />
            <path d="M-8 0H8M0 -8V8" stroke={ink} strokeWidth="4" />
          </g>;
        })}
      </g>}
      {beat && figures.map(({ at }, i) => at.opacity > 0 ? <ActionMark key={i} name={beat.action} target={{ ...slots[i], x: at.x, y: at.y }} i={i} count={slots.length} p={p} time={time} /> : null)}
      {before && blend < 0.5 && before.objects.map((object, i) => {
        if (links.includes(i)) return null;
        const at = oldAt(i);
        return <Figure key={`out-${i}`} id={`${id}-out-${i}`} object={object} at={{ ...at, y: at.y - 24 * blend, scale: at.scale * (1 - 0.12 * blend), opacity: at.opacity * (1 - 2 * blend) }} />;
      })}
      {figures.map(({ object, at, old }, i) => <Figure key={i} object={object} id={`${id}-art-${i}`} at={at} previous={old} blend={blend} />)}
      <g textAnchor="start" stroke="none">
        <rect x={margin} y="1511" width={safeWidth} height="220" rx="30" fill={ink} />
        <path d={`M${margin + 27} 1560v122`} stroke={style.wash} strokeWidth="4" opacity=".75" />
        {lines.map((line, i) => <text key={i} x={margin + 53} y={1603 + i * 67 + (2 - lines.length) * 33.5} fontWeight="700" fontSize={capSize} fill="#fffdf5">{line}</text>)}
      </g>
      <g stroke="none">
        {story.beats.map((_, i) => {
          const x = margin + i * (chapterWidth + chapterGap);
          const progress = i < index ? 1 : i === index ? Math.max(0.06, p) : 0;
          return <g key={i}>
            <rect x={x} y="1782" width={chapterWidth} height="7" rx="3.5" fill={rule} />
            {progress > 0 && <rect x={x} y="1782" width={chapterWidth * progress} height="7" rx="3.5" fill={i === index ? style.accent : ink} />}
          </g>;
        })}
      </g>
    </svg>
  </AbsoluteFill>;
};
