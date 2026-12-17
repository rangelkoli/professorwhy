"use client";

import { memo, useCallback, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useAuth } from "@clerk/nextjs";
import { ChevronLeft, ChevronRight, Pause, Play, RotateCcw, SkipBack } from "lucide-react";
import { cn } from "cn";

import {
  beatHoldMs,
  beatWriteMs,
  BOARD_H,
  BOARD_W,
  easeOutCubic,
  visibleMarks,
  visibleMoves,
  type MoveShown,
  type Shown,
} from "@/lib/board";
import { compilePattern } from "@/lib/patterns";
import {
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

const fitText = (raw: unknown, maxWidth: number, baseSize: number, minSize: number) => {
  const text = typeof raw === "string" ? raw : String(raw ?? "");
  let fontSize = baseSize;
  while (fontSize > minSize && labelTextWidth(text, fontSize) > maxWidth) fontSize -= 1;
  if (labelTextWidth(text, fontSize) <= maxWidth) return { text, fontSize };
  const maxChars = Math.max(1, Math.floor(maxWidth / (fontSize * 0.58)));
  return { text: maxChars <= 1 ? "…" : `${text.slice(0, maxChars - 1)}…`, fontSize };
};

export const Mark = memo(function Mark({ mark, markers }: { mark: Shown; markers: string }) {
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
        const bend = action.bend ?? 32;
        const ctrl: Point = [mx + (dy / len) * bend, my - (dx / len) * bend];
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
      const showIcon = Boolean(action.icon) && !(action.note && action.h < 56);
      const baseSize = showIcon ? 13 : 15;
      const fittedLabel = action.label
        ? fitText(action.label, action.w - 10, baseSize, 9)
        : null;
      const fittedNote = action.note ? fitText(action.note, action.w - 8, 11, 8) : null;
      const compact = action.h < 42;
      const iconSize = action.note ? 20 : action.label ? (compact ? 16 : 22) : 28;
      const iconY = action.note ? cy - 16 : action.label ? (compact ? cy - 6 : cy - 7) : cy;
      const labelY = showIcon ? (action.note ? cy + 2 : compact ? cy + 9 : cy + 13) : action.note ? cy - 7 : cy;
      const noteY = showIcon ? cy + 15 : cy + 9;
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
          {showIcon && action.icon && (
            <IconGlyph
              name={action.icon}
              at={[cx, iconY]}
              size={iconSize}
              color={color}
              opacity={eased}
            />
          )}
          {fittedLabel && (
            <text
              x={cx}
              y={labelY}
              textAnchor="middle"
              dominantBaseline="central"
              fontSize={fittedLabel.fontSize}
              fill="var(--foreground)"
              style={ink}
              opacity={eased}
            >
              {fittedLabel.text}
            </text>
          )}
          {fittedNote && (
            <text
              x={cx}
              y={noteY}
              textAnchor="middle"
              dominantBaseline="central"
              fontSize={fittedNote.fontSize}
              fill="var(--muted-foreground)"
              style={ink}
              opacity={eased}
            >
              {fittedNote.text}
            </text>
          )}
        </g>
      );
    }
    case "circle": {
      const fitted = action.label ? fitText(action.label, action.r * 1.8, 15, 9) : null;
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
          {fitted && (
            <text
              x={action.at[0]}
              y={action.at[1]}
              textAnchor="middle"
              dominantBaseline="central"
              fontSize={fitted.fontSize}
              fill="var(--foreground)"
              style={ink}
              opacity={eased}
            >
              {fitted.text}
            </text>
          )}
        </g>
      );
    }
    case "icon": {
      const size = action.size ?? 28;
      const fittedLabel = action.label ? fitText(action.label, 140, 12, 9) : null;
      const fittedNote = action.note ? fitText(action.note, 160, 11, 8) : null;
      return (
        <g>
          <IconGlyph name={action.name} at={action.at} size={size} color={color} opacity={eased} />
          {fittedLabel && (
            <text
              x={action.at[0]}
              y={action.at[1] + size / 2 + 12}
              textAnchor="middle"
              fontSize={fittedLabel.fontSize}
              fill="var(--foreground)"
              style={ink}
              opacity={eased}
            >
              {fittedLabel.text}
            </text>
          )}
          {fittedNote && (
            <text
              x={action.at[0]}
              y={action.at[1] + size / 2 + 25}
              textAnchor="middle"
              fontSize={fittedNote.fontSize}
              fill="var(--muted-foreground)"
              style={ink}
              opacity={eased}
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
  prev.mark.progress === next.mark.progress);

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
};

export function BoardPlayer({ scene, active = true, className, preview = false, muted = false }: BoardPlayerProps) {
  const compiled = useMemo(() => (isPatternScene(scene) ? compilePattern(scene) : scene), [scene]);
  return (
    <Player key={sceneId(scene)} scene={compiled} active={active} className={className} preview={preview} muted={muted} />
  );
}

function Player({
  scene,
  active = true,
  className,
  preview = false,
  muted = false,
}: {
  scene: BoardScene;
  active?: boolean;
  className?: string;
  preview?: boolean;
  muted?: boolean;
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
        if (mutedRef.current) {
          setBlocked(false);
        } else if (url) {
          speechRef.current?.stop();
          speechRef.current = null;
          cancelSpeech();
          if (fromElapsed < writeDuration) {
            const el = new Audio(url);
            audioElRef.current = el;
            el.onended = () => {
              if (genRef.current === gen && playingRef.current) scheduleAdvance(gen, holdMs);
            };
            if (fromElapsed > 0) el.currentTime = fromElapsed / 1000;
            playCurrentAudio();
          }
        } else {
          setBlocked(false);
          if (resuming) {
            resumeSpeech();
          } else {
            speechRef.current?.stop();
            speechRef.current = speak(beat.say, () => {
              if (!playingRef.current) return;
              const elapsed =
                beatStartRef.current === null
                  ? 0
                  : Math.max(0, performance.now() - beatStartRef.current);
              scheduleAdvance(genRef.current, Math.max(0, writeDuration - elapsed) + holdMs);
            });
          }
        }
        const next = beats[index + 1];
        if (next) void beatAudioUrl(next, getAudioToken);
        scheduleAdvance(gen, total - fromElapsed);
        if (!reducedRef.current) startLoop(writeDuration, holdMs, gen);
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
    [beats, clearTimers, getAudioToken, playCurrentAudio, scheduleAdvance, startLoop, stopAudio],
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
      const writeMs = audioDurationsRef.current[index] ?? beatWriteMs(beat);
      const holdMs = reducedRef.current ? 0 : beatHoldMs(beat);
      const duration = writeMs + holdMs;
      const el = audioElRef.current;
      const startedAt = beatStartRef.current;
      const audioTime = el ? el.currentTime * 1000 : Infinity;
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
          aria-label={playing ? "Pause" : finished ? "Play again" : "Play"}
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
        <button type="button" className="board-player-button" aria-label="Replay from start" onClick={replay}>
          <SkipBack size={14} aria-hidden="true" />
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
