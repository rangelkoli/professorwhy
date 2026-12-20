import React from "react";
import {
  AbsoluteFill,
  Audio,
  Sequence,
  interpolate,
  spring,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";

export type ReelNode = {
  id: string;
  label: string;
  note?: string;
  tone?: 1 | 2 | 3 | 4 | 5;
  icon?: string;
  column?: 0 | 1;
  role?: "trigger" | "mechanism" | "effect";
};

export type ReelBeat = {
  say: string;
  caption?: string;
  from: number;
  reveal?: string[];
  focus?: string;
  audio?: string;
};

export type ReelLink = { from: string; to: string };

export type ReelStyle = {
  palette?: "paper" | "dark" | "blueprint" | "sunset" | "mint";
  background?: "dots" | "grid" | "rings" | "plain";
  layout?: "center" | "left";
  motion?: "pop" | "slide" | "fade";
  accent?: "violet" | "blue" | "green" | "amber" | "red";
};

export type ReelProps = {
  template: "flow" | "compare" | "cause";
  title: string;
  concept: string;
  columns?: [string, string];
  nodes: ReelNode[];
  links?: ReelLink[];
  beats: ReelBeat[];
  durationInFrames: number;
  fps: number;
  style?: ReelStyle;
};

type Palette = {
  bg: string;
  ink: string;
  muted: string;
  card: string;
  border: string;
  dot: string;
  tones: string[];
};

const PALETTES: Record<string, Palette> = {
  paper: {
    bg: "#FAFAF7",
    ink: "#1f1f23",
    muted: "#6b6b76",
    card: "#ffffff",
    border: "rgba(31,31,35,0.12)",
    dot: "rgba(31,31,35,0.10)",
    tones: ["#6d4bd8", "#2f7fb8", "#2f8f5b", "#c98a2e", "#c0392b"],
  },
  dark: {
    bg: "#14161c",
    ink: "#f4f4f6",
    muted: "#a4a7b3",
    card: "#1f232d",
    border: "rgba(255,255,255,0.16)",
    dot: "rgba(255,255,255,0.09)",
    tones: ["#9b82ff", "#5db4e8", "#57c98a", "#e8b35a", "#ef7d6d"],
  },
  blueprint: {
    bg: "#eef4fb",
    ink: "#10233a",
    muted: "#4f6680",
    card: "#ffffff",
    border: "rgba(16,35,58,0.18)",
    dot: "rgba(16,35,58,0.12)",
    tones: ["#3f6fd8", "#1f8fb5", "#2f8f6b", "#c98a2e", "#c0392b"],
  },
  sunset: {
    bg: "#fff6ee",
    ink: "#2a1c16",
    muted: "#7a5c4f",
    card: "#fffdfb",
    border: "rgba(42,28,22,0.14)",
    dot: "rgba(42,28,22,0.10)",
    tones: ["#b04bd8", "#e06a3b", "#c98a2e", "#2f8f5b", "#c0392b"],
  },
  mint: {
    bg: "#f1faf5",
    ink: "#12251d",
    muted: "#567065",
    card: "#ffffff",
    border: "rgba(18,37,29,0.14)",
    dot: "rgba(18,37,29,0.10)",
    tones: ["#2f8f6b", "#2f7fb8", "#6d4bd8", "#c98a2e", "#c0392b"],
  },
};

const ACCENTS: Record<string, string> = {
  violet: "#6d4bd8",
  blue: "#2f7fb8",
  green: "#2f8f5b",
  amber: "#c98a2e",
  red: "#c0392b",
};

const clamp = { extrapolateLeft: "clamp" as const, extrapolateRight: "clamp" as const };

function beatIndexAt(beats: ReelBeat[], frame: number): number {
  let index = 0;
  for (let i = 0; i < beats.length; i++) if (frame >= beats[i].from) index = i;
  return index;
}

function layoutNodes(props: ReelProps): Record<string, { x: number; y: number; w: number; h: number }> {
  const out: Record<string, { x: number; y: number; w: number; h: number }> = {};
  if (props.template === "flow") {
    const n = props.nodes.length;
    const gap = n > 4 ? 190 : 220;
    const top = n > 4 ? 360 : 420;
    const left = props.style?.layout === "left";
    props.nodes.forEach((node, i) => {
      out[node.id] = left
        ? { x: 90, y: top + i * gap, w: 760, h: 150 }
        : { x: 190, y: top + i * gap, w: 700, h: 150 };
    });
  } else if (props.template === "compare") {
    const rows: Record<number, number> = { 0: 0, 1: 0 };
    props.nodes.forEach((node) => {
      const col = node.column ?? 0;
      const row = rows[col] ?? 0;
      rows[col] = row + 1;
      out[node.id] = { x: col === 0 ? 90 : 570, y: 470 + row * 190, w: 420, h: 150 };
    });
  } else {
    const mechs = props.nodes.filter((node) => node.role === "mechanism");
    const trigger = props.nodes.find((node) => node.role === "trigger");
    const effect = props.nodes.find((node) => node.role === "effect");
    if (trigger) out[trigger.id] = { x: 290, y: 350, w: 500, h: 150 };
    mechs.forEach((node, i) => {
      const w = mechs.length === 1 ? 560 : 420;
      const x = mechs.length === 1 ? 260 : i === 0 ? 90 : 570;
      out[node.id] = { x, y: 760, w, h: 170 };
    });
    if (effect) out[effect.id] = { x: 290, y: 1180, w: 500, h: 150 };
    props.nodes.forEach((node) => {
      if (!out[node.id]) out[node.id] = { x: 290, y: 760, w: 500, h: 150 };
    });
  }
  return out;
}

function edgePoint(a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }) {
  const ac = { x: a.x + a.w / 2, y: a.y + a.h / 2 };
  const bc = { x: b.x + b.w / 2, y: b.y + b.h / 2 };
  const dx = bc.x - ac.x;
  const dy = bc.y - ac.y;
  const sx = dx === 0 ? Infinity : a.w / 2 / Math.abs(dx);
  const sy = dy === 0 ? Infinity : a.h / 2 / Math.abs(dy);
  const s = Math.min(sx, sy);
  return { x: ac.x + dx * s, y: ac.y + dy * s };
}

const NodeCard: React.FC<{
  node: ReelNode;
  box: { x: number; y: number; w: number; h: number };
  frame: number;
  fps: number;
  revealedAt: number;
  focused: boolean;
  dimmed: boolean;
  palette: Palette;
  accent: string;
  motion: string;
  left: boolean;
}> = ({ node, box, frame, fps, revealedAt, focused, dimmed, palette, accent, motion, left }) => {
  const appear = spring({ frame: frame - revealedAt, fps, config: { damping: 14, stiffness: 140, mass: 0.7 } });
  const scale = motion === "pop" ? interpolate(appear, [0, 1], [0.86, 1], clamp) : 1;
  const rise = motion === "slide" ? interpolate(appear, [0, 1], [50, 0], clamp) : 0;
  const opacity = interpolate(appear, [0, 1], [0, 1], clamp) * (dimmed ? 0.35 : 1);
  const color = palette.tones[Math.max(0, Math.min(4, (node.tone ?? 1) - 1))];
  const cx = box.x + box.w / 2;
  const cy = box.y + box.h / 2;
  const textX = left && box.w > 600 ? box.x + 70 : cx;
  const anchor = left && box.w > 600 ? "start" : "middle";
  return (
    <g
      transform={`translate(${cx} ${cy + rise}) scale(${scale}) translate(${-cx} ${-cy})`}
      opacity={opacity}
    >
      {focused && (
        <rect
          x={box.x - 10}
          y={box.y - 10}
          width={box.w + 20}
          height={box.h + 20}
          rx={30}
          fill="none"
          stroke={accent}
          strokeWidth={7}
        />
      )}
      <rect x={box.x} y={box.y + 6} width={box.w} height={box.h} rx={24} fill={palette.ink} opacity={0.08} />
      <rect x={box.x} y={box.y} width={box.w} height={box.h} rx={24} fill={palette.card} stroke={color} strokeWidth={5} />
      {left && box.w > 600 && (
        <rect x={box.x + 22} y={box.y + 26} width={10} height={box.h - 52} rx={5} fill={color} />
      )}
      <text
        x={textX}
        y={node.note ? cy - 14 : cy + 14}
        textAnchor={anchor}
        fontFamily="'Comic Sans MS', 'Chalkboard SE', system-ui, sans-serif"
        fontWeight={700}
        fontSize={50}
        fill={palette.ink}
      >
        {node.label}
      </text>
      {node.note && (
        <text x={textX} y={cy + 44} textAnchor={anchor} fontFamily="system-ui, sans-serif" fontSize={30} fill={palette.muted}>
          {node.note}
        </text>
      )}
    </g>
  );
};

const Highlighted: React.FC<{ text: string; concept: string; accent: string }> = ({ text, concept, accent }) => {
  const word = concept.trim();
  if (!word) return <>{text}</>;
  const parts = text.split(new RegExp(`(${word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")})`, "i"));
  return (
    <>
      {parts.map((part, i) =>
        part.toLowerCase() === word.toLowerCase() ? (
          <span
            key={i}
            style={{
              background: `linear-gradient(transparent 58%, ${accent}66 0)`,
              fontWeight: 700,
            }}
          >
            {part}
          </span>
        ) : (
          <React.Fragment key={i}>{part}</React.Fragment>
        ),
      )}
    </>
  );
};

function backgroundImage(kind: string | undefined, dot: string): string {
  if (kind === "grid") {
    return `linear-gradient(${dot} 2px, transparent 2px), linear-gradient(90deg, ${dot} 2px, transparent 2px)`;
  }
  if (kind === "rings") {
    return `repeating-radial-gradient(circle at 50% 45%, transparent 0, transparent 70px, ${dot} 70px, ${dot} 74px)`;
  }
  if (kind === "plain") return "none";
  return `radial-gradient(${dot} 2px, transparent 2px)`;
}

export const TemplateReel: React.FC<ReelProps> = (props) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const style = props.style ?? {};
  const palette = PALETTES[style.palette ?? "paper"] ?? PALETTES.paper;
  const accent = ACCENTS[style.accent ?? "violet"] ?? ACCENTS.violet;
  const motion = style.motion ?? "pop";
  const left = style.layout === "left";
  const beats = props.beats ?? [];
  const nodes = props.nodes ?? [];
  const links = props.links ?? [];
  const index = beatIndexAt(beats, frame);
  const beat = beats[index];
  const boxes = layoutNodes(props);

  const revealed = new Set<string>();
  const revealedAt: Record<string, number> = {};
  beats.slice(0, index + 1).forEach((b, i) => {
    (b.reveal ?? []).forEach((id) => {
      revealed.add(id);
      if (revealedAt[id] === undefined) revealedAt[id] = b.from;
    });
    if (i === 0 && (b.reveal ?? []).length === 0 && nodes[0]) {
      revealed.add(nodes[0].id);
      revealedAt[nodes[0].id] = b.from;
    }
  });
  const focus = beat?.focus;
  const caption = beat?.caption ?? beat?.say ?? "";
  const captionIn = beat ? interpolate(frame - beat.from, [0, 10], [0, 1], clamp) : 1;

  const visibleLinks = links.filter((link) => revealed.has(link.from) && revealed.has(link.to));

  return (
    <AbsoluteFill style={{ background: palette.bg, color: palette.ink, fontFamily: "system-ui, sans-serif" }}>
      <AbsoluteFill
        style={{
          backgroundImage: backgroundImage(style.background, palette.dot),
          backgroundSize: style.background === "grid" ? "64px 64px" : "48px 48px",
        }}
      />
      <svg width={1080} height={1920} viewBox="0 0 1080 1920" style={{ position: "absolute" }}>
        <text
          x={left ? 90 : 540}
          y={165}
          textAnchor={left ? "start" : "middle"}
          fontFamily="system-ui, sans-serif"
          fontWeight={800}
          fontSize={54}
          fill={palette.ink}
        >
          {props.title}
        </text>
        <text
          x={left ? 90 : 540}
          y={225}
          textAnchor={left ? "start" : "middle"}
          fontFamily="'Comic Sans MS', 'Chalkboard SE', cursive"
          fontSize={36}
          fill={palette.muted}
        >
          {props.template === "compare"
            ? `${props.columns?.[0] ?? "One"} vs ${props.columns?.[1] ?? "Two"}`
            : "one idea, one minute"}
        </text>

        {props.template === "compare" && props.columns && (
          <>
            <text x={300} y={410} textAnchor="middle" fontFamily="'Comic Sans MS', 'Chalkboard SE', cursive" fontWeight={700} fontSize={42} fill={palette.tones[0]}>
              {props.columns[0]}
            </text>
            <text x={780} y={410} textAnchor="middle" fontFamily="'Comic Sans MS', 'Chalkboard SE', cursive" fontWeight={700} fontSize={42} fill={palette.tones[1]}>
              {props.columns[1]}
            </text>
          </>
        )}

        {visibleLinks.map((link, i) => {
          const a = boxes[link.from];
          const b = boxes[link.to];
          if (!a || !b) return null;
          const start = edgePoint(a, b);
          const end = edgePoint(b, a);
          const linkReveal = Math.max(revealedAt[link.from] ?? 0, revealedAt[link.to] ?? 0);
          const draw = interpolate(frame - linkReveal, [0, 16], [0, 1], clamp);
          const angle = Math.atan2(end.y - start.y, end.x - start.x);
          const head = 24;
          const tip = { x: start.x + (end.x - start.x) * draw, y: start.y + (end.y - start.y) * draw };
          const hx = tip.x - Math.cos(angle) * head;
          const hy = tip.y - Math.sin(angle) * head;
          return (
            <g key={i}>
              <line x1={start.x} y1={start.y} x2={start.x + (end.x - start.x) * draw} y2={start.y + (end.y - start.y) * draw} stroke={palette.tones[1]} strokeWidth={7} strokeLinecap="round" />
              {draw > 0.95 && (
                <polyline
                  points={`${hx - Math.sin(angle) * head * 0.7},${hy + Math.cos(angle) * head * 0.7} ${tip.x},${tip.y} ${hx + Math.sin(angle) * head * 0.7},${hy - Math.cos(angle) * head * 0.7}`}
                  fill="none"
                  stroke={palette.tones[1]}
                  strokeWidth={7}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              )}
            </g>
          );
        })}

        {nodes.map((node) =>
          revealed.has(node.id) ? (
            <NodeCard
              key={node.id}
              node={node}
              box={boxes[node.id]}
              frame={frame}
              fps={fps}
              revealedAt={revealedAt[node.id] ?? 0}
              focused={focus === node.id}
              dimmed={Boolean(focus) && focus !== node.id}
              palette={palette}
              accent={accent}
              motion={motion}
              left={left}
            />
          ) : null,
        )}
      </svg>

      <div
        style={{
          position: "absolute",
          left: 60,
          right: 60,
          top: 1520,
          minHeight: 220,
          borderRadius: style.palette === "dark" ? 14 : 30,
          background: palette.card,
          border: `3px solid ${palette.border}`,
          padding: "32px 40px",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          opacity: captionIn,
          transform: `translateY(${(1 - captionIn) * 14}px)`,
        }}
      >
        <p style={{ margin: 0, fontSize: 52, lineHeight: 1.32, fontWeight: 600, textAlign: "center", color: palette.ink }}>
          <Highlighted text={caption} concept={props.concept} accent={accent} />
        </p>
      </div>

      <div style={{ position: "absolute", left: 60, top: 1440, display: "flex", gap: 14 }}>
        {beats.map((b, i) => (
          <div
            key={i}
            style={{
              width: 86,
              height: 12,
              borderRadius: 99,
              background: i <= index ? accent : palette.dot,
            }}
          />
        ))}
      </div>

      {beats.map((b, i) =>
        b.audio ? (
          <Sequence key={i} from={b.from}>
            <Audio src={staticFile(b.audio)} />
          </Sequence>
        ) : null,
      )}
    </AbsoluteFill>
  );
};
