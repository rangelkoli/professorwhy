"use client";

import { memo, useCallback, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useAuth } from "@clerk/nextjs";
import { ChevronLeft, ChevronRight, Pause, Play, RotateCcw, SkipBack } from "lucide-react";
import { cn } from "cn";

import { BeatSimulationArt } from "@/components/beat-simulation";
import {
  audioAdvanceMs,
  beatHoldMs,
  beatWriteMs,
  BOARD_H,
  BOARD_W,
  easeOutCubic,
  pathPointAt,
  visibleFocusFrame,
  visibleMarks,
  visibleMoves,
  type MoveShown,
  type Shown,
} from "@/lib/board";
import { compilePattern } from "@/lib/patterns";
import {
  type BoardScene,
  type IconName,
  isBeatSimulation,
  isPatternScene,
  type PatternScene,
  type Point,
  type Tone,
} from "@/lib/scene";
import {
  cancelSpeech,
  pauseSpeech,
  resumeSpeech,
  speak,
  speakable,
  speechAvailable,
  unlockSpeech,
  type SpeakHandle,
} from "@/lib/speech";
import { audioDurationMs, beatAudioUrl, warmBeats } from "@/lib/tts";

const TONES: Tone[] = ["muted", 1, 2, 3, 4, 5];
const REDUCED = "(prefers-reduced-motion: reduce)";

export const toneColor = (tone: Tone = "muted") =>
  tone === "muted" ? "var(--muted-foreground)" : `var(--figure-${tone})`;

function subscribeReduced(onChange: () => void) {
  const query = window.matchMedia(REDUCED);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

const pathOf = (points: readonly Point[]) =>
  points.map(([x, y], i) => `${i ? "L" : "M"} ${x} ${y}`).join(" ");

export const ICONS: Record<IconName, string> = {
  database: "M4 6c0-1.7 3.6-3 8-3s8 1.3 8 3-3.6 3-8 3-8-1.3-8-3Zm0 0v6c0 1.7 3.6 3 8 3s8-1.3 8-3V6m-16 6v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6",
  browser: "M3 5h18v14H3V5Zm0 4h18M7 7h.01M10 7h.01",
  server: "M4 4h16v6H4V4Zm0 10h16v6H4v-6ZM8 7h.01M8 17h.01",
  clock: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm0-13v4l3 2",
  lock: "M6 11h12v9H6v-9Zm3 0V8a3 3 0 0 1 6 0v3",
  key: "M14 7a4 4 0 1 0-3.5 6H13l2 2 2-2 2 2 2-2-5-5",
  cache: "M5 7h14v10H5V7Zm0 4h14M9 15h2",
  cloud: "M7 18a4 4 0 0 1-.5-8 5.5 5.5 0 0 1 10.6 1.5A3.5 3.5 0 0 1 17 18H7Z",
  user: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm-7 8a7 7 0 0 1 14 0",
  file: "M6 3h8l4 4v14H6V3Zm8 0v4h4",
  network: "M12 4v5m0 0L6 14m6-5 6 5M6 14a2 2 0 1 0 0 4 2 2 0 0 0 0-4Zm12 0a2 2 0 1 0 0 4 2 2 0 0 0 0-4ZM12 2a2 2 0 1 0 0 4 2 2 0 0 0 0-4Z",
  gear: "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm7.4-3a7.4 7.4 0 0 0-.1-1.2l2-1.6-2-3.4-2.4 1a7.5 7.5 0 0 0-2-1.2L14.4 3h-4.8l-.5 2.6a7.5 7.5 0 0 0-2 1.2l-2.4-1-2 3.4 2 1.6a7.4 7.4 0 0 0 0 2.4l-2 1.6 2 3.4 2.4-1a7.5 7.5 0 0 0 2 1.2l.5 2.6h4.8l.5-2.6a7.5 7.5 0 0 0 2-1.2l2.4 1 2-3.4-2-1.6c.1-.4.1-.8.1-1.2Z",
};

export function IconGlyph({
  name,
  at,
  size,
  color,
  opacity = 1,
}: {
  name: IconName;
  at: Point;
  size: number;
  color: string;
  opacity?: number;
}) {
  return (
    <g
      transform={`translate(${at[0] - size / 2} ${at[1] - size / 2}) scale(${size / 24})`}
      fill="none"
      stroke={color}
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      opacity={opacity}
    >
      <path d={ICONS[name]} />
    </g>
  );
}

const labelTextWidth = (text: string, size: number) => text.length * size * 0.58;

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

const fitText = (raw: unknown, maxWidth: number, baseSize: number, minSize: number) => {
  const text = typeof raw === "string" ? raw : String(raw ?? "");
  let fontSize = baseSize;
  while (fontSize > minSize && labelTextWidth(text, fontSize) > maxWidth) fontSize -= 1;
  if (labelTextWidth(text, fontSize) <= maxWidth) return { text, fontSize };
  const maxChars = Math.max(1, Math.floor(maxWidth / (fontSize * 0.58)));
  return { text: maxChars <= 1 ? "…" : `${text.slice(0, maxChars - 1)}…`, fontSize };
};

function PillLabel({
  at,
  text,
  color,
  opacity,
  anchor = "middle",
}: {
  at: Point;
  text: string;
  color: string;
  opacity: number;
  anchor?: "start" | "middle";
}) {
  const size = 11;
  const width = labelTextWidth(text, size) + 16;
  const height = 20;
  const left = anchor === "middle" ? at[0] - width / 2 : at[0];
  return (
    <g className="board-label-pill" opacity={opacity}>
      <rect
        className="board-pill-bg"
        x={left}
        y={at[1] - height / 2}
        width={width}
        height={height}
        rx={height / 2}
        stroke={color}
        strokeWidth={1.25}
      />
      <text
        x={anchor === "middle" ? at[0] : left + 8}
        y={at[1]}
        textAnchor={anchor}
        dominantBaseline="central"
        fontSize={size}
        fill="var(--foreground)"
        style={{ fontFamily: "var(--font-marker)" }}
      >
        {text}
      </text>
    </g>
  );
}

function BoardTitle({ title }: { title: string }) {
  const fitted = fitText(title, 484, 15, 11);
  const width = clamp(labelTextWidth(fitted.text, fitted.fontSize) * 0.6, 28, 140);
  return (
    <g className="board-title" pointerEvents="none">
      <text
        x={18}
        y={26}
        fontSize={fitted.fontSize}
        fontWeight={600}
        fill="var(--foreground)"
        style={{ fontFamily: "var(--font-marker)" }}
      >
        {fitted.text}
      </text>
      <rect
        className="board-title-underline"
        x={18}
        y={32}
        width={width}
        height={3}
        rx={1.5}
        fill="var(--figure-1)"
      />
    </g>
  );
}

const wrapWords = (text: string, maxWidth: number, size: number, maxLines: number): string[] | null => {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (labelTextWidth(next, size) <= maxWidth) {
      line = next;
      continue;
    }
    if (!line) return null;
    lines.push(line);
    if (lines.length >= maxLines) return null;
    line = word;
  }
  if (line) lines.push(line);
  return lines.length <= maxLines ? lines : null;
};

const fitNote = (text: string, maxWidth: number, maxHeight: number) => {
  for (const size of [11, 10, 9]) {
    if (labelTextWidth(text, size) <= maxWidth) return { lines: [text], text, fontSize: size };
  }
  if (maxHeight >= 54) {
    for (const size of [10, 9]) {
      const lines = wrapWords(text, maxWidth, size, 2);
      if (lines) return { lines, text: lines.join(" "), fontSize: size };
    }
  }
  const fitted = fitText(text, maxWidth, 11, 9);
  return { lines: [fitted.text], text: fitted.text, fontSize: fitted.fontSize };
};

export const Mark = memo(function Mark({ mark, markers }: { mark: Shown; markers: string }) {
  const { action, progress } = mark;
  const color = toneColor(action.tone);
  const ink = { fontFamily: "var(--font-marker)" } as const;
  const eased = easeOutCubic(progress);
  const labelEased = easeOutCubic(clamp((progress - 0.55) / 0.45, 0, 1));
  const boardBg = "var(--ls-board, var(--background))";

  switch (action.op) {
    case "text": {
      const size = action.small ? 12 : 16;
      const fitted = fitText(action.text, Math.max(40, BOARD_W - action.at[0] - 8), size, 10);
      const width = Math.max(8, labelTextWidth(fitted.text, fitted.fontSize) + 12);
      const clip = `${markers}-clip-${mark.key}`;
      return (
        <g>
          <defs>
            <clipPath id={clip}>
              <rect
                x={action.at[0] - 2}
                y={action.at[1] - 6}
                width={width * eased}
                height={fitted.fontSize * 1.8}
              />
            </clipPath>
          </defs>
          <text
            x={action.at[0]}
            y={action.at[1] + fitted.fontSize * 0.85}
            fontSize={fitted.fontSize}
            fill={color}
            style={ink}
            paintOrder="stroke"
            stroke={boardBg}
            strokeWidth={3}
            strokeLinejoin="round"
            clipPath={`url(#${clip})`}
          >
            {fitted.text}
          </text>
        </g>
      );
    }
    case "stroke": {
      const last = action.points[action.points.length - 1];
      const tip = progress < 1 ? pathPointAt(action.points, eased) : null;
      return (
        <g>
          <path
            d={pathOf(action.points)}
            fill="none"
            stroke={color}
            strokeWidth={2.5}
            strokeLinecap="round"
            strokeLinejoin="round"
            pathLength={1}
            strokeDasharray="1"
            strokeDashoffset={1 - eased}
            markerEnd={
              action.arrow && progress >= 0.999 ? `url(#${markers}-${action.tone ?? "muted"})` : undefined
            }
          />
          {tip && progress > 0 && progress < 1 && (
            <circle cx={tip[0]} cy={tip[1]} r={3.25} fill={color} stroke={boardBg} strokeWidth={1.5} />
          )}
          {action.label && (
            <PillLabel at={[last[0] + 6, last[1] - 12]} text={action.label} color={color} opacity={eased} anchor="start" />
          )}
        </g>
      );
    }
    case "arrow": {
      let d = pathOf([action.from, action.to]);
      let points: Point[] = [action.from, action.to];
      let labelAt: Point | undefined = action.labelAt;
      if (action.curve) {
        const dx = action.to[0] - action.from[0];
        const dy = action.to[1] - action.from[1];
        const len = Math.hypot(dx, dy) || 1;
        const mx = (action.from[0] + action.to[0]) / 2;
        const my = (action.from[1] + action.to[1]) / 2;
        const bend = action.bend ?? 32;
        const ctrl: Point = [mx + (dy / len) * bend, my - (dx / len) * bend];
        d = `M ${action.from[0]} ${action.from[1]} Q ${ctrl[0]} ${ctrl[1]} ${action.to[0]} ${action.to[1]}`;
        points = Array.from({ length: 25 }, (_, index) => {
          const t = index / 24;
          const inverse = 1 - t;
          return [
            inverse * inverse * action.from[0] + 2 * inverse * t * ctrl[0] + t * t * action.to[0],
            inverse * inverse * action.from[1] + 2 * inverse * t * ctrl[1] + t * t * action.to[1],
          ];
        });
        labelAt ??= [ctrl[0], ctrl[1] - 8];
      } else if (action.label) {
        labelAt ??= [(action.from[0] + action.to[0]) / 2, (action.from[1] + action.to[1]) / 2 - 10];
      }
      const tip = progress < 1 ? pathPointAt(points, eased) : null;
      return (
        <g>
          <path
            d={d}
            fill="none"
            stroke={color}
            strokeWidth={2.75}
            strokeLinecap="round"
            strokeLinejoin="round"
            pathLength={1}
            strokeDasharray="1"
            strokeDashoffset={1 - eased}
            markerEnd={progress >= 0.999 ? `url(#${markers}-${action.tone ?? "muted"})` : undefined}
          />
          {tip && progress > 0 && progress < 1 && (
            <circle cx={tip[0]} cy={tip[1]} r={3.25} fill={color} stroke={boardBg} strokeWidth={1.5} />
          )}
          {action.label && labelAt && (
            <PillLabel at={[labelAt[0], labelAt[1] - 4]} text={action.label} color={color} opacity={eased} />
          )}
        </g>
      );
    }
    case "box": {
      const { at, w, h } = action;
      const x = at[0];
      const y = at[1];
      const cx = x + w / 2;
      const cy = y + h / 2;
      const rx = clamp(Math.min(w, h) / 4, 3, 12);
      const focused = mark.focused;
      const hasLabel = Boolean(action.label);
      const hasNote = Boolean(action.note);
      const hasIcon = Boolean(action.icon);
      const marked = hasLabel || hasNote || hasIcon;
      const iconSide = hasIcon && w >= 180 && h >= 40;
      const iconTop = hasIcon && !iconSide && w >= 60 && h >= 46;
      const showIcon = iconSide || iconTop;
      const chipR = iconSide
        ? clamp(h * 0.24, 8, 15)
        : clamp((h - (hasNote ? 36 : 24)) / 2, 8, 15);
      const accentInset = clamp(h * 0.16, 3, 10);

      let chip: Point | null = null;
      let labelX = cx;
      let labelAnchor: "start" | "middle" = "middle";
      let labelY = cy;
      let noteY = cy;
      let labelMax = w - 24;
      let noteMax = w - 22;

      if (iconSide) {
        chip = [x + 15 + chipR, cy];
        labelX = chip[0] + chipR + 8;
        labelAnchor = "start";
        labelMax = Math.max(16, x + w - 12 - labelX);
        noteMax = labelMax;
        if (hasLabel && hasNote) {
          labelY = cy - 7;
          noteY = cy + 9;
        } else if (hasLabel) {
          labelY = cy;
        } else {
          noteY = cy;
        }
      } else if (iconTop) {
        const totalH =
          chipR * 2 + 3 + (hasLabel ? 13 : 0) + (hasLabel && hasNote ? 2 : 0) + (hasNote ? 11 : 0);
        const top = y + (h - totalH) / 2;
        chip = [cx, top + chipR];
        const labelTop = top + chipR * 2 + 3;
        labelY = labelTop + 6.5;
        noteY = labelTop + (hasLabel ? 15 : 0) + 5.5;
        labelMax = w - 20;
        noteMax = w - 16;
      } else if (hasLabel && hasNote) {
        const tight = h < 44;
        labelY = cy - (tight ? 6 : 7);
        noteY = cy + (tight ? 8 : 9);
      } else if (!hasLabel) {
        noteY = cy;
      }

      const fittedLabel = action.label
        ? fitText(action.label, Math.max(12, labelMax), iconSide ? 15 : 15.5, 10)
        : null;
      const fittedNote = action.note ? fitNote(action.note, Math.max(12, noteMax), h) : null;
      if (fittedNote && fittedNote.lines.length > 1) {
        if (iconSide) {
          labelY = cy - 12;
          noteY = cy - 1;
        } else if (iconTop) {
          noteY = labelY + 10;
        } else if (hasLabel) {
          labelY = cy - 13;
          noteY = cy - 1;
        } else {
          noteY = cy - 5;
        }
      }

      return (
        <g>
          <rect
            className="board-card-shadow"
            x={x + 0.5}
            y={y + 2.5}
            width={w}
            height={h}
            rx={rx}
            opacity={eased}
          />
          <rect
            className="board-card-body"
            x={x}
            y={y}
            width={w}
            height={h}
            rx={rx}
            fill={color}
            fillOpacity={(focused ? 0.2 : 0.11) * eased}
          />
          {marked && h >= 16 && w >= 16 && (
            <rect
              className="board-card-accent"
              x={x + 5.5}
              y={y + accentInset}
              width={3.5}
              height={Math.max(4, h - accentInset * 2)}
              rx={1.75}
              fill={color}
              opacity={eased}
            />
          )}
          <rect
            className="board-card-frame"
            x={x}
            y={y}
            width={w}
            height={h}
            rx={rx}
            fill="none"
            stroke={color}
            strokeWidth={focused ? 3.25 : 2.5}
            pathLength={1}
            strokeDasharray="1"
            strokeDashoffset={1 - eased}
          />
          {focused && (
            <rect
              className="board-focus-ring"
              x={x - 4}
              y={y - 4}
              width={w + 8}
              height={h + 8}
              rx={rx + 3}
              fill="none"
              stroke={color}
              strokeWidth={2}
              strokeOpacity={0.4 * eased}
            />
          )}
          {showIcon && chip && action.icon && (
            <g opacity={eased}>
              <circle
                className="board-icon-chip"
                cx={chip[0]}
                cy={chip[1]}
                r={chipR}
                fill={color}
                fillOpacity={focused ? 0.28 : 0.18}
                stroke={color}
                strokeWidth={1.75}
              />
              <IconGlyph name={action.icon} at={chip} size={chipR * 1.3} color={color} />
            </g>
          )}
          {fittedLabel && (
            <text
              x={labelX}
              y={labelY}
              textAnchor={labelAnchor}
              dominantBaseline="central"
              fontSize={fittedLabel.fontSize}
              fontWeight={600}
              fill="var(--foreground)"
              style={ink}
              opacity={labelEased}
            >
              {fittedLabel.text}
            </text>
          )}
          {fittedNote &&
            fittedNote.lines.map((line, index) => (
              <text
                key={index}
                x={labelX}
                y={noteY + index * (fittedNote.fontSize + 2)}
                textAnchor={labelAnchor}
                dominantBaseline="central"
                fontSize={fittedNote.fontSize}
                fill="var(--muted-foreground)"
                style={ink}
                opacity={labelEased}
              >
                {line}
              </text>
            ))}
        </g>
      );
    }
    case "circle": {
      const focused = mark.focused;
      const pointer = !action.label;
      const fitted = action.label ? fitText(action.label, action.r * 1.8, 15, 9) : null;
      return (
        <g>
          {focused && (
            <circle
              className="board-focus-ring"
              cx={action.at[0]}
              cy={action.at[1]}
              r={action.r + 4}
              fill="none"
              stroke={color}
              strokeWidth={2}
              strokeOpacity={0.4 * eased}
            />
          )}
          <circle
            className="board-disc"
            cx={action.at[0]}
            cy={action.at[1]}
            r={action.r}
            fill={color}
            fillOpacity={(pointer ? 0.92 : focused ? 0.26 : 0.16) * eased}
            stroke={color}
            strokeWidth={focused ? 3.25 : 2.5}
            pathLength={1}
            strokeDasharray="1"
            strokeDashoffset={1 - eased}
          />
          {fitted && (
            <text
              x={action.at[0]}
              y={action.at[1]}
              textAnchor="middle"
              dominantBaseline="central"
              fontSize={fitted.fontSize}
              fontWeight={700}
              fill="var(--foreground)"
              style={ink}
              opacity={labelEased}
            >
              {fitted.text}
            </text>
          )}
        </g>
      );
    }
    case "icon": {
      const size = action.size ?? 28;
      const focused = mark.focused;
      const chipR = Math.max(15, size * 0.55);
      const glyph = Math.min(size, chipR * 1.3);
      const fittedLabel = action.label ? fitText(action.label, 150, 13, 10) : null;
      const fittedNote = action.note ? fitText(action.note, 170, 11, 9) : null;
      return (
        <g>
          {focused && (
            <circle
              className="board-focus-ring"
              cx={action.at[0]}
              cy={action.at[1]}
              r={chipR + 4}
              fill="none"
              stroke={color}
              strokeWidth={2}
              strokeOpacity={0.4 * eased}
            />
          )}
          <circle
            className="board-icon-chip"
            cx={action.at[0]}
            cy={action.at[1]}
            r={chipR}
            fill={color}
            fillOpacity={(focused ? 0.28 : 0.16) * eased}
            stroke={color}
            strokeWidth={focused ? 3 : 2.5}
            pathLength={1}
            strokeDasharray="1"
            strokeDashoffset={1 - eased}
          />
          <IconGlyph name={action.name} at={action.at} size={glyph} color={color} opacity={labelEased} />
          {fittedLabel && (
            <text
              x={action.at[0]}
              y={action.at[1] + chipR + 15}
              textAnchor="middle"
              dominantBaseline="central"
              fontSize={fittedLabel.fontSize}
              fontWeight={600}
              fill="var(--foreground)"
              style={ink}
              opacity={labelEased}
            >
              {fittedLabel.text}
            </text>
          )}
          {fittedNote && (
            <text
              x={action.at[0]}
              y={action.at[1] + chipR + (fittedLabel ? 28 : 15)}
              textAnchor="middle"
              dominantBaseline="central"
              fontSize={fittedNote.fontSize}
              fill="var(--muted-foreground)"
              style={ink}
              opacity={labelEased}
            >
              {fittedNote.text}
            </text>
          )}
        </g>
      );
    }
  }
},
// The loop re-renders the board every frame; only the mark being written changes.
(prev, next) =>
  prev.markers === next.markers &&
  prev.mark.key === next.mark.key &&
  prev.mark.action === next.mark.action &&
  prev.mark.progress === next.mark.progress &&
  prev.mark.focused === next.mark.focused &&
  prev.mark.fade === next.mark.fade);

const sceneIds = new WeakMap<object, number>();
let nextSceneId = 0;
function sceneId(scene: object) {
  let id = sceneIds.get(scene);
  if (id === undefined) {
    id = ++nextSceneId;
    sceneIds.set(scene, id);
  }
  return id;
}

type BoardPlayerProps = {
  scene: BoardScene | PatternScene;
  active?: boolean;
  className?: string;
  preview?: boolean;
  muted?: boolean;
  /** Beat to start on; read at mount only, so remount to seek. */
  startBeat?: number;
  paused?: boolean;
  rate?: number;
  /** Hides the built-in controls and transcript. */
  bare?: boolean;
  onBeat?: (index: number, progress: number) => void;
  onEnded?: () => void;
};

export function BoardPlayer({
  scene,
  active = true,
  paused = false,
  startBeat,
  ...rest
}: BoardPlayerProps) {
  const compiled = useMemo(() => (isPatternScene(scene) ? compilePattern(scene) : scene), [scene]);
  return (
    <Player key={sceneId(scene)} scene={compiled} active={active && !paused} initialBeat={startBeat} {...rest} />
  );
}

function Player({
  scene,
  active = true,
  className,
  preview = false,
  muted = false,
  initialBeat = 0,
  rate = 1,
  bare = false,
  onBeat,
  onEnded,
}: {
  scene: BoardScene;
  active?: boolean;
  className?: string;
  preview?: boolean;
  muted?: boolean;
  initialBeat?: number;
  rate?: number;
  bare?: boolean;
  onBeat?: (index: number, progress: number) => void;
  onEnded?: () => void;
}) {
  const markers = useId();
  const beats = scene.beats;
  const reduced = useSyncExternalStore(
    subscribeReduced,
    () => window.matchMedia(REDUCED).matches,
    () => false,
  );

  const firstBeat = preview ? beats.length : Math.min(Math.max(0, initialBeat), Math.max(0, beats.length - 1));
  const [beatIndex, setBeatIndex] = useState(firstBeat);
  const [progress, setProgress] = useState(preview ? 1 : 0);
  const [playing, setPlaying] = useState(active && !preview);
  const [blocked, setBlocked] = useState(false);
  const [fallbackVoice, setFallbackVoice] = useState(false);
  const [audioDurations, setAudioDurations] = useState<(number | null)[]>([]);
  const { getToken } = useAuth();
  const tokenRef = useRef(getToken);
  useEffect(() => {
    tokenRef.current = getToken;
  }, [getToken]);
  const getAudioToken = useCallback(
    (refresh?: boolean) => tokenRef.current(refresh ? { skipCache: true } : undefined),
    [],
  );

  const mutedRef = useRef(muted);
  useEffect(() => {
    mutedRef.current = muted;
  }, [muted]);

  const reducedRef = useRef(reduced);
  const playingRef = useRef(active && !preview);
  const beatIndexRef = useRef(firstBeat);
  const elapsedRef = useRef(0);
  const beatStartRef = useRef<number | null>(null);
  const genRef = useRef(0);
  const timerRef = useRef<number | null>(null);
  const frameRef = useRef<number | null>(null);
  const speechRef = useRef<SpeakHandle | null>(null);
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const audioUrlsRef = useRef<(string | null)[]>([]);
  const audioDurationsRef = useRef<(number | null)[]>([]);
  const resumeClockRef = useRef<(() => void) | null>(null);
  const advanceRef = useRef<(gen: number) => void>(() => {});
  const rateRef = useRef(rate);
  const onBeatRef = useRef(onBeat);
  const onEndedRef = useRef(onEnded);
  useEffect(() => {
    onBeatRef.current = onBeat;
    onEndedRef.current = onEnded;
  }, [onBeat, onEnded]);
  // Narration is timed at 1x; wall-clock time at `rate` is that divided by the rate.
  const at = useCallback((ms: number) => ms / rateRef.current, []);

  const stopAudio = useCallback(() => {
    const el = audioElRef.current;
    if (!el) return;
    el.onended = null;
    el.pause();
    audioElRef.current = null;
  }, []);

  useEffect(() => {
    if (!muted) return;
    stopAudio();
    speechRef.current?.stop();
    speechRef.current = null;
    cancelSpeech();
  }, [muted, stopAudio]);

  const clearTimers = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (frameRef.current !== null) {
      cancelAnimationFrame(frameRef.current);
      frameRef.current = null;
    }
  }, []);

  const playCurrentAudio = useCallback(() => {
    const el = audioElRef.current;
    if (!el) {
      setBlocked(false);
      return;
    }
    el.play().then(
      () => {
        if (audioElRef.current === el) {
          setBlocked(false);
          resumeClockRef.current?.();
        }
      },
      () => {
        if (audioElRef.current === el && playingRef.current) {
          setBlocked(true);
          clearTimers();
        }
      },
    );
  }, [clearTimers]);

  const scheduleAdvance = useCallback((gen: number, delayMs: number) => {
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => advanceRef.current(gen), Math.max(0, delayMs));
  }, []);

  const startLoop = useCallback((writeDuration: number, holdMs: number, gen: number) => {
    const total = writeDuration + holdMs;
    const start = performance.now() - elapsedRef.current;
    const tick = (now: number) => {
      if (genRef.current !== gen) return;
      const el = audioElRef.current;
      const clock =
        el && !el.paused && !el.ended
          ? (el.currentTime * 1000) / rateRef.current
          : Math.max(0, now - start);
      const elapsed = Math.min(total, Math.max(0, clock));
      elapsedRef.current = elapsed;
      setProgress(Math.min(1, elapsed / Math.max(1, writeDuration)));
      if (elapsed < total) frameRef.current = requestAnimationFrame(tick);
    };
    frameRef.current = requestAnimationFrame(tick);
  }, []);

  const startBeat = useCallback(
    (index: number, fromElapsed: number, resuming: boolean) => {
      clearTimers();
      const beat = beats[index];
      if (!beat) return;
      const gen = genRef.current;
      elapsedRef.current = fromElapsed;
      beatStartRef.current = null;
      const knownWrite = at(audioDurationsRef.current[index] ?? beatWriteMs(beat));
      if (genRef.current > 0 || fromElapsed > 0) {
        setProgress(reducedRef.current ? 1 : Math.min(1, fromElapsed / Math.max(1, knownWrite)));
      }
      stopAudio();
      const begin = (url: string | null) => {
        if (genRef.current !== gen) return;
        const writeDuration = at(audioDurationsRef.current[index] ?? beatWriteMs(beat));
        const holdMs = reducedRef.current ? 0 : at(beatHoldMs(beat));
        const total = writeDuration + holdMs;
        const startClock = (delayMs: number) => {
          beatStartRef.current = performance.now() - fromElapsed;
          if (!reducedRef.current) startLoop(writeDuration, holdMs, gen);
          scheduleAdvance(gen, delayMs);
        };
        resumeClockRef.current = null;
        if (mutedRef.current) {
          setBlocked(false);
          setFallbackVoice(false);
          startClock(total - fromElapsed);
        } else if (url) {
          setFallbackVoice(false);
          speechRef.current?.stop();
          speechRef.current = null;
          cancelSpeech();
          if (fromElapsed < writeDuration) {
            const el = new Audio(url);
            audioElRef.current = el;
            el.playbackRate = rateRef.current;
            el.onended = () => {
              if (genRef.current === gen && playingRef.current) {
                const elapsed = (el.currentTime * 1000) / rateRef.current;
                scheduleAdvance(gen, audioAdvanceMs(writeDuration, elapsed, holdMs));
              }
            };
            if (fromElapsed > 0) {
              const seek = () => {
                el.currentTime = (fromElapsed * rateRef.current) / 1000;
              };
              if (el.readyState >= 1) seek();
              else el.addEventListener("loadedmetadata", seek, { once: true });
            }
            let started = false;
            resumeClockRef.current = () => {
              if (started || genRef.current !== gen) return;
              started = true;
              startClock(Math.max(0, total - fromElapsed) * 2 + 5000);
            };
            playCurrentAudio();
          } else {
            startClock(total - fromElapsed);
          }
        } else {
          setBlocked(false);
          setFallbackVoice(speechAvailable());
          const finish = () => {
            if (!playingRef.current) return;
            const elapsed =
              beatStartRef.current === null
                ? 0
                : Math.max(0, performance.now() - beatStartRef.current);
            scheduleAdvance(genRef.current, Math.max(0, writeDuration - elapsed) + holdMs);
          };
          if (resuming) {
            resumeSpeech();
          } else {
            speechRef.current?.stop();
            speechRef.current = speak(speakable(beat.say), finish, rateRef.current, finish);
          }
          beatStartRef.current = performance.now() - fromElapsed;
          if (!reducedRef.current) startLoop(writeDuration, holdMs, gen);
          scheduleAdvance(
            gen,
            speechAvailable()
              ? Math.max(0, total - fromElapsed) * 2 + 5000
              : Math.max(0, total - fromElapsed),
          );
        }
        const next = beats[index + 1];
        if (next) void beatAudioUrl(next, getAudioToken);
      };
      const known = audioUrlsRef.current[index];
      if (known !== undefined) {
        begin(known);
        return;
      }
      void beatAudioUrl(beat, getAudioToken).then(async (url) => {
        if (genRef.current !== gen) return;
        audioUrlsRef.current[index] = url;
        const ms = url ? await audioDurationMs(url) : null;
        if (genRef.current !== gen) return;
        audioDurationsRef.current[index] = ms;
        setAudioDurations([...audioDurationsRef.current]);
        begin(url);
      });
    },
    [at, beats, clearTimers, getAudioToken, playCurrentAudio, scheduleAdvance, startLoop, stopAudio],
  );

  const advance = useCallback(
    (gen: number) => {
      if (gen !== genRef.current) return;
      genRef.current++;
      clearTimers();
      stopAudio();
      speechRef.current?.stop();
      speechRef.current = null;
      cancelSpeech();
      onBeatRef.current?.(beatIndexRef.current, 1);
      const next = beatIndexRef.current + 1;
      if (next >= beats.length) {
        beatIndexRef.current = next;
        setBeatIndex(next);
        setProgress(1);
        playingRef.current = false;
        setPlaying(false);
        onEndedRef.current?.();
        return;
      }
      beatIndexRef.current = next;
      setBeatIndex(next);
      startBeat(next, 0, false);
    },
    [beats.length, clearTimers, startBeat, stopAudio],
  );

  useEffect(() => {
    advanceRef.current = advance;
  }, [advance]);

  const pause = useCallback(() => {
    genRef.current++;
    const index = beatIndexRef.current;
    const beat = beats[index];
    if (beat) {
      const writeMs = at(audioDurationsRef.current[index] ?? beatWriteMs(beat));
      const holdMs = reducedRef.current ? 0 : at(beatHoldMs(beat));
      const duration = writeMs + holdMs;
      const el = audioElRef.current;
      const startedAt = beatStartRef.current;
      const audioTime = el ? (el.currentTime * 1000) / rateRef.current : Infinity;
      elapsedRef.current =
        el && !el.ended && audioTime < writeMs
          ? Math.min(duration, Math.max(0, audioTime))
          : startedAt !== null
            ? Math.min(duration, Math.max(0, performance.now() - startedAt))
            : Math.min(duration, elapsedRef.current);
    }
    clearTimers();
    audioElRef.current?.pause();
    pauseSpeech();
    setBlocked(false);
  }, [at, beats, clearTimers]);

  const stop = useCallback(() => {
    playingRef.current = false;
    setPlaying(false);
    pause();
  }, [pause]);

  const resume = useCallback(() => {
    playingRef.current = true;
    setPlaying(true);
    const elapsed = elapsedRef.current;
    startBeat(beatIndexRef.current, elapsed, elapsed > 0);
  }, [startBeat]);

  const seek = useCallback(
    (index: number) => {
      if (preview) {
        genRef.current++;
        clearTimers();
        beatIndexRef.current = index;
        setBeatIndex(index);
        setProgress(1);
        return;
      }
      unlockSpeech();
      genRef.current++;
      clearTimers();
      stopAudio();
      speechRef.current?.stop();
      speechRef.current = null;
      cancelSpeech();
      elapsedRef.current = 0;
      beatIndexRef.current = index;
      setBeatIndex(index);
      setProgress(0);
      playingRef.current = true;
      setPlaying(true);
      startBeat(index, 0, false);
    },
    [clearTimers, preview, startBeat, stopAudio],
  );

  const replay = useCallback(() => seek(0), [seek]);

  const toggle = useCallback(() => {
    if (playingRef.current) {
      stop();
      return;
    }
    unlockSpeech();
    if (beatIndexRef.current >= beats.length) {
      replay();
      return;
    }
    resume();
  }, [beats.length, replay, resume, stop]);

  useEffect(() => {
    if (playingRef.current) startBeat(beatIndexRef.current, 0, false);
  }, [startBeat]);

  useEffect(() => {
    if (active && !preview) warmBeats(beats, getAudioToken);
  }, [active, preview, beats, getAudioToken]);

  useEffect(
    () => () => {
      genRef.current++;
      clearTimers();
      stopAudio();
      speechRef.current?.stop();
      speechRef.current = null;
      cancelSpeech();
    },
    [clearTimers, stopAudio],
  );

  useEffect(() => {
    if (!active) {
      if (playingRef.current) stop();
      return;
    }
    if (playingRef.current || beatIndexRef.current >= beats.length) return;
    resume();
  }, [active, beats.length, resume, stop]);

  useEffect(() => {
    if (!blocked) return;
    const onGesture = () => {
      unlockSpeech();
      playCurrentAudio();
    };
    window.addEventListener("pointerdown", onGesture, { once: true });
    window.addEventListener("keydown", onGesture, { once: true });
    return () => {
      window.removeEventListener("pointerdown", onGesture);
      window.removeEventListener("keydown", onGesture);
    };
  }, [blocked, playCurrentAudio]);

  useEffect(() => {
    reducedRef.current = reduced;
    if (!playingRef.current) return;
    const beat = beats[beatIndexRef.current];
    if (!beat) return;
    if (reduced) {
      if (frameRef.current !== null) {
        cancelAnimationFrame(frameRef.current);
        frameRef.current = null;
      }
      return;
    }
    if (frameRef.current === null && beatStartRef.current !== null) {
      elapsedRef.current = Math.max(0, performance.now() - beatStartRef.current);
      const writeDuration = at(audioDurationsRef.current[beatIndexRef.current] ?? beatWriteMs(beat));
      startLoop(writeDuration, at(beatHoldMs(beat)), genRef.current);
    }
  }, [at, reduced, beats, startLoop]);

  useEffect(() => {
    const old = rateRef.current;
    if (old === rate) return;
    if (!playingRef.current) {
      elapsedRef.current *= old / rate;
      rateRef.current = rate;
      return;
    }
    pause();
    elapsedRef.current *= old / rate;
    rateRef.current = rate;
    resume();
  }, [rate, pause, resume]);

  useEffect(() => {
    onBeatRef.current?.(beatIndex, progress);
  }, [beatIndex, progress]);

  const marks = useMemo(
    () => visibleMarks(beats, beatIndex, progress, reduced, audioDurations),
    [beats, beatIndex, progress, reduced, audioDurations],
  );
  const moves = useMemo(
    () => visibleMoves(beats, beatIndex, progress, reduced, audioDurations),
    [beats, beatIndex, progress, reduced, audioDurations],
  );
  const moveByTarget = useMemo(() => {
    const map = new Map<string, MoveShown>();
    for (const move of moves) map.set(move.target, move);
    return map;
  }, [moves]);
  const focusFrame = visibleFocusFrame(beats, beatIndex, progress, reduced, audioDurations);
  const current = beats[Math.min(beatIndex, beats.length - 1)];
  const simulation = current && isBeatSimulation(current.simulation) ? current.simulation : null;
  const finished = beatIndex >= beats.length;
  const focusIds = new Set(current?.focus ?? []);
  let focusTone: Tone = "muted";
  for (let b = 0; b <= Math.min(beatIndex, beats.length - 1); b++) {
    const action = beats[b].write.find(
      (item) => item.op !== "clear" && item.op !== "move" && item.id && focusIds.has(item.id),
    );
    if (action && action.op !== "clear" && action.op !== "move") {
      focusTone = action.tone ?? "muted";
      break;
    }
  }
  const focusColor = toneColor(focusTone);

  return (
    <div className={cn("board-player", className)}>
      <svg
        role="img"
        aria-label={scene.title}
        viewBox={`0 0 ${BOARD_W} ${BOARD_H}`}
        className="board-player-svg"
        onPointerDown={() => unlockSpeech()}
      >
        <desc>{beats.map((beat) => beat.say).join(" ")}</desc>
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
        {scene.title && <BoardTitle title={scene.title} />}
        {simulation ? (
          <BeatSimulationArt simulation={simulation} progress={progress} reduced={reduced} />
        ) : (
          <>
            {focusFrame && (
              <rect
                className="board-focus-travel"
                x={focusFrame.x}
                y={focusFrame.y}
                width={focusFrame.width}
                height={focusFrame.height}
                rx={focusFrame.radius + 1}
                fill={focusColor}
                fillOpacity={0.05}
                stroke={focusColor}
                strokeWidth={3}
                strokeLinecap="round"
                strokeOpacity={0.95 - 0.55 * Math.sin(Math.PI * progress)}
                strokeDasharray="9 6"
                vectorEffect="non-scaling-stroke"
                pointerEvents="none"
              />
            )}
            {marks.map((mark) => {
              const id = mark.action.id;
              const move = id ? moveByTarget.get(id) : undefined;
              return (
                <g
                  key={mark.key}
                  className={mark.focused ? "board-mark is-focus" : "board-mark"}
                  transform={move ? `translate(${move.dx} ${move.dy})` : undefined}
                  style={{
                    opacity: mark.fade ?? (mark.dimmed ? 0.25 : 1),
                    transition: reduced || mark.fade !== undefined ? "none" : "opacity 240ms ease-out",
                  }}
                >
                  <Mark mark={mark} markers={markers} />
                </g>
              );
            })}
          </>
        )}
      </svg>
      {!preview && (!bare || blocked) && (
      <div className="board-player-bar">
        {!bare && (
        <>
        <button
          type="button"
          className="board-player-button"
          aria-label={playing ? "Pause" : finished ? "Play again" : "Play"}
          title={playing ? "Pause" : finished ? "Play again" : "Play"}
          onClick={toggle}
        >
          {playing ? (
            <Pause size={14} aria-hidden="true" />
          ) : finished ? (
            <RotateCcw size={14} aria-hidden="true" />
          ) : (
            <Play size={14} aria-hidden="true" />
          )}
        </button>
        <button type="button" className="board-player-button" aria-label="Replay from start" title="Replay from start" onClick={replay}>
          <SkipBack size={14} aria-hidden="true" />
        </button>
        <button
          type="button"
          className="board-player-button"
          aria-label="Previous step"
          title="Previous step"
          disabled={beatIndex <= 0}
          onClick={() => seek(Math.max(0, beatIndex - 1))}
        >
          <ChevronLeft size={14} aria-hidden="true" />
        </button>
        <button
          type="button"
          className="board-player-button"
          aria-label="Next step"
          title="Next step"
          disabled={beatIndex >= beats.length - 1}
          onClick={() => seek(Math.min(beats.length - 1, beatIndex + 1))}
        >
          <ChevronRight size={14} aria-hidden="true" />
        </button>
        <span className="board-player-step" aria-hidden="true">
          {Math.min(beatIndex + 1, beats.length)} / {beats.length}
        </span>
        </>
        )}
        {fallbackVoice && (
          <span className="board-player-step" role="status">
            Browser voice
          </span>
        )}
        {blocked && (
          <button
            type="button"
            className="board-player-button board-player-voice"
            aria-label="Play narration"
            onClick={() => {
              unlockSpeech();
              playCurrentAudio();
            }}
          >
            Tap for voice
          </button>
        )}
      </div>
      )}
      {!bare && (
      <ol className="board-player-transcript" aria-label="Narration transcript">
        {beats.map((beat, index) => (
          <li key={index}>
            <button
              type="button"
              className={cn("board-player-line", index === beatIndex && "is-active")}
              aria-current={index === beatIndex ? "true" : undefined}
              onClick={() => seek(index)}
            >
              {beat.say}
            </button>
          </li>
        ))}
      </ol>
      )}
      <p className="sr-only" aria-live="polite" aria-atomic="true">
        {current?.say}
      </p>
    </div>
  );
}
