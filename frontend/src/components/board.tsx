"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useAuth } from "@clerk/nextjs";
import { ChevronLeft, ChevronRight, Pause, Play, RotateCcw } from "lucide-react";
import { cn } from "cn";

import {
  actionProgress,
  actionSpans,
  beatHoldMs,
  beatWriteMs,
  BOARD_H,
  BOARD_W,
  easeInOutCubic,
  easeOutCubic,
} from "@/lib/board";
import { compilePattern } from "@/lib/patterns";
import {
  type Beat,
  type BoardAction,
  type BoardScene,
  type IconName,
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
  unlockSpeech,
  type SpeakHandle,
} from "@/lib/speech";
import { audioDurationMs, beatAudioUrl } from "@/lib/tts";

const TONES: Tone[] = ["muted", 1, 2, 3, 4, 5];
const REDUCED = "(prefers-reduced-motion: reduce)";

const toneColor = (tone: Tone = "muted") =>
  tone === "muted" ? "var(--muted-foreground)" : `var(--figure-${tone})`;

function subscribeReduced(onChange: () => void) {
  const query = window.matchMedia(REDUCED);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

const pathOf = (points: readonly Point[]) =>
  points.map(([x, y], i) => `${i ? "L" : "M"} ${x} ${y}`).join(" ");

const ICONS: Record<IconName, string> = {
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

function IconGlyph({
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

type Shown = {
  action: Exclude<BoardAction, { op: "clear" | "move" }>;
  progress: number;
  key: string;
  dimmed: boolean;
  focused: boolean;
};

type MoveShown = { key: string; target: string; dx: number; dy: number };

const anchorOf = (action: Exclude<BoardAction, { op: "clear" | "move" }>): Point | null => {
  switch (action.op) {
    case "box":
      return [action.at[0] + action.w / 2, action.at[1] + action.h / 2];
    case "circle":
    case "icon":
      return action.at;
    case "text":
      return action.at;
    default:
      return null;
  }
};

function visibleMarks(
  beats: Beat[],
  beatIndex: number,
  beatProgress: number,
  reduced: boolean,
  durations: (number | null)[],
): Shown[] {
  const marks: Shown[] = [];
  const current = beatIndex < beats.length ? beats[beatIndex] : undefined;
  const focus = new Set(current?.focus ?? []);

  for (let b = 0; b < beats.length && b <= beatIndex; b++) {
    const beat = beats[b];
    const done = b < beatIndex || beatIndex >= beats.length;
    const writeMs = durations[b] ?? beatWriteMs(beat);
    const holdMs = reduced ? 0 : beatHoldMs(beat);
    const writeFraction = writeMs / Math.max(1, writeMs + holdMs);
    const writeProgress = Math.min(1, beatProgress / Math.max(1e-6, writeFraction));
    const spans = actionSpans(beat, writeMs);
    beat.write.forEach((action, i) => {
      const progress = done || reduced ? 1 : actionProgress(spans[i], writeProgress);
      if (action.op === "clear") {
        if (progress >= 1) marks.length = 0;
        return;
      }
      if (action.op === "move") return;
      if (progress > 0) {
        const id = action.id;
        const focused = focus.size > 0 && id !== undefined && focus.has(id);
        const dimmed = focus.size > 0 && !focused;
        marks.push({ action, progress, key: `${b}-${i}`, dimmed, focused });
      }
    });
  }
  return marks;
}

function visibleMoves(
  beats: Beat[],
  beatIndex: number,
  beatProgress: number,
  reduced: boolean,
  durations: (number | null)[],
): MoveShown[] {
  const anchors = new Map<string, Point>();
  for (let b = 0; b < beats.length && b <= beatIndex; b++) {
    for (const action of beats[b].write) {
      if (action.op === "clear" || action.op === "move" || !action.id) continue;
      const anchor = anchorOf(action);
      if (anchor && !anchors.has(action.id)) anchors.set(action.id, anchor);
    }
  }

  const positions = new Map<string, Point>();
  const offsets = new Map<string, { dx: number; dy: number }>();
  for (let b = 0; b < beats.length && b <= beatIndex; b++) {
    const beat = beats[b];
    const done = b < beatIndex || beatIndex >= beats.length;
    const writeMs = durations[b] ?? beatWriteMs(beat);
    const holdMs = reduced ? 0 : beatHoldMs(beat);
    const writeFraction = writeMs / Math.max(1, writeMs + holdMs);
    const writeProgress = Math.min(1, beatProgress / Math.max(1e-6, writeFraction));
    const spans = actionSpans(beat, writeMs);
    beat.write.forEach((action, i) => {
      if (action.op !== "move") return;
      const anchor = anchors.get(action.target);
      if (!anchor) return;
      const start = positions.get(action.target) ?? anchor;
      positions.set(action.target, start);
      const progress = done || reduced ? 1 : actionProgress(spans[i], writeProgress);
      if (progress <= 0) return;
      const eased = easeInOutCubic(progress);
      const next: Point = [
        start[0] + (action.to[0] - start[0]) * eased,
        start[1] + (action.to[1] - start[1]) * eased,
      ];
      if (progress >= 1) positions.set(action.target, action.to);
      offsets.set(action.target, { dx: next[0] - anchor[0], dy: next[1] - anchor[1] });
    });
  }
  return [...offsets.entries()].map(([target, offset]) => ({
    key: `move-${target}`,
    target,
    ...offset,
  }));
}

function Mark({ mark, markers }: { mark: Shown; markers: string }) {
  const { action, progress } = mark;
  const color = toneColor(action.tone);
  const ink = { fontFamily: "var(--font-marker)" } as const;
  const eased = easeOutCubic(progress);
  const halo = {
    fill: color,
    stroke: "var(--background)",
    strokeWidth: 4,
    strokeLinejoin: "round",
    paintOrder: "stroke",
  } as const;

  switch (action.op) {
    case "text": {
      const size = action.small ? 12 : 16;
      const width = Math.max(8, labelTextWidth(action.text, size) + 6);
      const clip = `${markers}-clip-${mark.key}`;
      return (
        <g>
          <defs>
            <clipPath id={clip}>
              <rect x={action.at[0] - 2} y={action.at[1] - 4} width={width * eased} height={size * 1.5} />
            </clipPath>
          </defs>
          <text
            x={action.at[0]}
            y={action.at[1] + size * 0.85}
            fontSize={size}
            fill={color}
            style={ink}
            clipPath={`url(#${clip})`}
          >
            {action.text}
          </text>
        </g>
      );
    }
    case "stroke": {
      const last = action.points[action.points.length - 1];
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
          {action.label && (
            <text x={last[0] + 6} y={last[1] - 8} fontSize={11} style={ink} opacity={eased} {...halo}>
              {action.label}
            </text>
          )}
        </g>
      );
    }
    case "arrow": {
      let d = pathOf([action.from, action.to]);
      let labelAt: Point | undefined = action.labelAt;
      if (action.curve) {
        const dx = action.to[0] - action.from[0];
        const dy = action.to[1] - action.from[1];
        const len = Math.hypot(dx, dy) || 1;
        const mx = (action.from[0] + action.to[0]) / 2;
        const my = (action.from[1] + action.to[1]) / 2;
        const ctrl: Point = [mx + (dy / len) * 32, my - (dx / len) * 32];
        d = `M ${action.from[0]} ${action.from[1]} Q ${ctrl[0]} ${ctrl[1]} ${action.to[0]} ${action.to[1]}`;
        labelAt ??= [ctrl[0], ctrl[1] - 8];
      } else if (action.label) {
        labelAt ??= [(action.from[0] + action.to[0]) / 2, (action.from[1] + action.to[1]) / 2 - 10];
      }
      return (
        <g>
          <path
            d={d}
            fill="none"
            stroke={color}
            strokeWidth={2.5}
            strokeLinecap="round"
            pathLength={1}
            strokeDasharray="1"
            strokeDashoffset={1 - eased}
            markerEnd={progress >= 0.999 ? `url(#${markers}-${action.tone ?? "muted"})` : undefined}
          />
          {action.label && labelAt && (
            <text
              x={labelAt[0]}
              y={labelAt[1]}
              textAnchor="middle"
              fontSize={11}
              style={ink}
              opacity={eased}
              {...halo}
            >
              {action.label}
            </text>
          )}
        </g>
      );
    }
    case "box": {
      const cx = action.at[0] + action.w / 2;
      const cy = action.at[1] + action.h / 2;
      return (
        <g>
          <rect
            x={action.at[0]}
            y={action.at[1]}
            width={action.w}
            height={action.h}
            rx={8}
            fill={color}
            fillOpacity={0.08}
            stroke={color}
            strokeWidth={2.25}
            pathLength={1}
            strokeDasharray="1"
            strokeDashoffset={1 - eased}
          />
          {action.icon && (
            <IconGlyph
              name={action.icon}
              at={[cx, action.label ? cy - 7 : cy]}
              size={action.label ? 22 : 28}
              color={color}
              opacity={eased}
            />
          )}
          {action.label && (
            <text
              x={cx}
              y={action.icon ? cy + 13 : cy}
              textAnchor="middle"
              dominantBaseline="central"
              fontSize={action.icon ? 13 : 15}
              fill="var(--foreground)"
              style={ink}
              opacity={eased}
            >
              {action.label}
            </text>
          )}
        </g>
      );
    }
    case "circle":
      return (
        <g>
          <circle
            cx={action.at[0]}
            cy={action.at[1]}
            r={action.r}
            fill={color}
            fillOpacity={0.08}
            stroke={color}
            strokeWidth={2.25}
            pathLength={1}
            strokeDasharray="1"
            strokeDashoffset={1 - eased}
          />
          {action.label && (
            <text
              x={action.at[0]}
              y={action.at[1]}
              textAnchor="middle"
              dominantBaseline="central"
              fontSize={15}
              fill="var(--foreground)"
              style={ink}
              opacity={eased}
            >
              {action.label}
            </text>
          )}
        </g>
      );
    case "icon": {
      const size = action.size ?? 28;
      return (
        <g>
          <IconGlyph name={action.name} at={action.at} size={size} color={color} opacity={eased} />
          {action.label && (
            <text
              x={action.at[0]}
              y={action.at[1] + size / 2 + 12}
              textAnchor="middle"
              fontSize={12}
              fill="var(--foreground)"
              style={ink}
              opacity={eased}
            >
              {action.label}
            </text>
          )}
        </g>
      );
    }
  }
}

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
};

export function BoardPlayer({ scene, active = true, className, preview = false }: BoardPlayerProps) {
  const compiled = useMemo(() => (isPatternScene(scene) ? compilePattern(scene) : scene), [scene]);
  return <Player key={sceneId(scene)} scene={compiled} active={active} className={className} preview={preview} />;
}

function Player({
  scene,
  active = true,
  className,
  preview = false,
}: {
  scene: BoardScene;
  active?: boolean;
  className?: string;
  preview?: boolean;
}) {
  const markers = useId();
  const beats = scene.beats;
  const reduced = useSyncExternalStore(
    subscribeReduced,
    () => window.matchMedia(REDUCED).matches,
    () => false,
  );

  const [beatIndex, setBeatIndex] = useState(preview ? beats.length : 0);
  const [progress, setProgress] = useState(preview ? 1 : 0);
  const [playing, setPlaying] = useState(active && !preview);
  const [blocked, setBlocked] = useState(false);
  const [audioDurations, setAudioDurations] = useState<(number | null)[]>([]);
  const { getToken } = useAuth();
  const tokenRef = useRef(getToken);
  useEffect(() => {
    tokenRef.current = getToken;
  }, [getToken]);

  const reducedRef = useRef(reduced);
  const playingRef = useRef(active && !preview);
  const beatIndexRef = useRef(preview ? beats.length : 0);
  const elapsedRef = useRef(0);
  const beatStartRef = useRef<number | null>(null);
  const genRef = useRef(0);
  const timerRef = useRef<number | null>(null);
  const frameRef = useRef<number | null>(null);
  const speechRef = useRef<SpeakHandle | null>(null);
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const audioUrlsRef = useRef<(string | null)[]>([]);
  const audioDurationsRef = useRef<(number | null)[]>([]);
  const advanceRef = useRef<(gen: number) => void>(() => {});

  const stopAudio = useCallback(() => {
    const el = audioElRef.current;
    if (!el) return;
    el.onended = null;
    el.pause();
    audioElRef.current = null;
  }, []);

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
        if (audioElRef.current === el) setBlocked(false);
      },
      () => {
        if (audioElRef.current === el && playingRef.current) setBlocked(true);
      },
    );
  }, []);

  const scheduleAdvance = useCallback((gen: number, delayMs: number) => {
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => advanceRef.current(gen), Math.max(0, delayMs));
  }, []);

  const startLoop = useCallback((writeDuration: number, holdMs: number, gen: number) => {
    const total = writeDuration + holdMs;
    const start = performance.now() - elapsedRef.current;
    const tick = (now: number) => {
      if (genRef.current !== gen) return;
      const elapsed = Math.min(total, now - start);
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
      const knownWrite = audioDurationsRef.current[index] ?? beatWriteMs(beat);
      if (genRef.current > 0 || fromElapsed > 0) {
        setProgress(reducedRef.current ? 1 : Math.min(1, fromElapsed / Math.max(1, knownWrite)));
      }
      stopAudio();
      const begin = (url: string | null) => {
        if (genRef.current !== gen) return;
        const writeDuration = audioDurationsRef.current[index] ?? beatWriteMs(beat);
        const holdMs = reducedRef.current ? 0 : beatHoldMs(beat);
        const total = writeDuration + holdMs;
        beatStartRef.current = performance.now() - fromElapsed;
        if (url) {
          speechRef.current?.stop();
          speechRef.current = null;
          cancelSpeech();
          const el = new Audio(url);
          audioElRef.current = el;
          el.onended = () => {
            if (genRef.current === gen && playingRef.current) scheduleAdvance(gen, holdMs);
          };
          if (fromElapsed > 0) el.currentTime = Math.min(writeDuration, fromElapsed) / 1000;
          playCurrentAudio();
        } else {
          setBlocked(false);
          if (resuming) {
            resumeSpeech();
          } else {
            speechRef.current?.stop();
            speechRef.current = speak(beat.say, () => {
              if (playingRef.current) scheduleAdvance(gen, holdMs);
            });
          }
        }
        const next = beats[index + 1];
        if (next) void beatAudioUrl(next, () => tokenRef.current());
        scheduleAdvance(gen, total - fromElapsed);
        if (!reducedRef.current) startLoop(writeDuration, holdMs, gen);
      };
      const known = audioUrlsRef.current[index];
      if (known !== undefined) {
        begin(known);
        return;
      }
      void beatAudioUrl(beat, () => tokenRef.current()).then(async (url) => {
        if (genRef.current !== gen) return;
        audioUrlsRef.current[index] = url;
        const ms = url ? await audioDurationMs(url) : null;
        if (genRef.current !== gen) return;
        audioDurationsRef.current[index] = ms;
        setAudioDurations([...audioDurationsRef.current]);
        begin(url);
      });
    },
    [beats, clearTimers, playCurrentAudio, scheduleAdvance, startLoop, stopAudio],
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
      const next = beatIndexRef.current + 1;
      if (next >= beats.length) {
        beatIndexRef.current = next;
        setBeatIndex(next);
        setProgress(1);
        playingRef.current = false;
        setPlaying(false);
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
      const duration = (audioDurationsRef.current[index] ?? beatWriteMs(beat)) + beatHoldMs(beat);
      const el = audioElRef.current;
      const startedAt = beatStartRef.current;
      elapsedRef.current = el
        ? Math.min(duration, Math.max(0, el.currentTime * 1000))
        : startedAt === null
          ? Math.min(duration, elapsedRef.current)
          : Math.min(duration, Math.max(0, performance.now() - startedAt));
    }
    clearTimers();
    audioElRef.current?.pause();
    pauseSpeech();
    setBlocked(false);
  }, [beats, clearTimers]);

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
    [clearTimers, startBeat, stopAudio],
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
    if (frameRef.current === null) {
      const writeDuration = audioDurationsRef.current[beatIndexRef.current] ?? beatWriteMs(beat);
      startLoop(writeDuration, beatHoldMs(beat), genRef.current);
    }
  }, [reduced, beats, startLoop]);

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
  const current = beats[Math.min(beatIndex, beats.length - 1)];
  const finished = beatIndex >= beats.length;

  return (
    <div className={cn("board-player", className)}>
      <svg
        role="img"
        aria-label={scene.title}
        viewBox={`0 0 ${BOARD_W} ${BOARD_H}`}
        className="board-player-svg"
        onPointerDown={() => unlockSpeech()}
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
        {marks.map((mark) => {
          const id = mark.action.id;
          const move = id ? moveByTarget.get(id) : undefined;
          return (
            <g
              key={mark.key}
              className={mark.focused ? "board-mark is-focus" : "board-mark"}
              transform={move ? `translate(${move.dx} ${move.dy})` : undefined}
              style={{
                opacity: mark.dimmed ? 0.32 : 1,
                transition: reduced ? "none" : "opacity 240ms ease-out",
              }}
            >
              <Mark mark={mark} markers={markers} />
            </g>
          );
        })}
      </svg>
      <div className="board-player-bar">
        <button
          type="button"
          className="board-player-button"
          aria-label={playing ? "Pause" : finished ? "Replay" : "Play"}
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
        <button type="button" className="board-player-button" aria-label="Replay" onClick={replay}>
          <RotateCcw size={14} aria-hidden="true" />
        </button>
        <button
          type="button"
          className="board-player-button"
          aria-label="Previous step"
          disabled={beatIndex <= 0}
          onClick={() => seek(Math.max(0, beatIndex - 1))}
        >
          <ChevronLeft size={14} aria-hidden="true" />
        </button>
        <button
          type="button"
          className="board-player-button"
          aria-label="Next step"
          disabled={beatIndex >= beats.length - 1}
          onClick={() => seek(Math.min(beats.length - 1, beatIndex + 1))}
        >
          <ChevronRight size={14} aria-hidden="true" />
        </button>
        <span className="board-player-step" aria-hidden="true">
          {Math.min(beatIndex + 1, beats.length)} / {beats.length}
        </span>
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
      <p className="sr-only" aria-live="polite" aria-atomic="true">
        {current?.say}
      </p>
    </div>
  );
}
