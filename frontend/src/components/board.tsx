"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useAuth } from "@clerk/nextjs";
import { Pause, Play, RotateCcw } from "lucide-react";
import { cn } from "cn";

import { actionProgress, actionSpans, beatDurationMs, BOARD_H, BOARD_W } from "@/lib/board";
import { type Beat, type BoardAction, type BoardScene, type Point, type Tone } from "@/lib/scene";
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

type Shown = { action: Exclude<BoardAction, { op: "clear" }>; progress: number; key: string };

function visibleMarks(
  beats: Beat[],
  beatIndex: number,
  beatProgress: number,
  reduced: boolean,
  durations: (number | null)[],
): Shown[] {
  const marks: Shown[] = [];
  for (let b = 0; b < beats.length && b <= beatIndex; b++) {
    const beat = beats[b];
    const done = b < beatIndex || beatIndex >= beats.length;
    const spans = actionSpans(beat, durations[b] ?? beatDurationMs(beat));
    beat.write.forEach((action, i) => {
      const progress = done || reduced ? 1 : actionProgress(spans[i], beatProgress);
      if (action.op === "clear") {
        if (progress >= 1) marks.length = 0;
        return;
      }
      if (progress > 0) marks.push({ action, progress, key: `${b}-${i}` });
    });
  }
  return marks;
}

function Mark({ mark, markers }: { mark: Shown; markers: string }) {
  const { action, progress } = mark;
  const color = toneColor(action.tone);
  const ink = { fontFamily: "var(--font-marker)" } as const;

  switch (action.op) {
    case "text": {
      const size = 16;
      const width = Math.max(8, action.text.length * size * 0.58 + 6);
      const clip = `${markers}-clip-${mark.key}`;
      return (
        <g>
          <defs>
            <clipPath id={clip}>
              <rect x={action.at[0] - 2} y={action.at[1] - 4} width={width * progress} height={size * 1.5} />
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
    case "stroke":
      return (
        <path
          d={pathOf(action.points)}
          fill="none"
          stroke={color}
          strokeWidth={2.5}
          strokeLinecap="round"
          strokeLinejoin="round"
          pathLength={1}
          strokeDasharray="1"
          strokeDashoffset={1 - progress}
          markerEnd={
            action.arrow && progress >= 0.999 ? `url(#${markers}-${action.tone ?? "muted"})` : undefined
          }
        />
      );
    case "arrow":
      return (
        <path
          d={pathOf([action.from, action.to])}
          fill="none"
          stroke={color}
          strokeWidth={2.5}
          strokeLinecap="round"
          pathLength={1}
          strokeDasharray="1"
          strokeDashoffset={1 - progress}
          markerEnd={progress >= 0.999 ? `url(#${markers}-${action.tone ?? "muted"})` : undefined}
        />
      );
    case "box":
      return (
        <g>
          <rect
            x={action.at[0]}
            y={action.at[1]}
            width={action.w}
            height={action.h}
            rx={8}
            fill={color}
            fillOpacity={0.06}
            stroke={color}
            strokeWidth={2.25}
            pathLength={1}
            strokeDasharray="1"
            strokeDashoffset={1 - progress}
          />
          {action.label && (
            <text
              x={action.at[0] + action.w / 2}
              y={action.at[1] + action.h / 2}
              textAnchor="middle"
              dominantBaseline="central"
              fontSize={15}
              fill="var(--foreground)"
              style={ink}
              opacity={progress}
            >
              {action.label}
            </text>
          )}
        </g>
      );
    case "circle":
      return (
        <g>
          <circle
            cx={action.at[0]}
            cy={action.at[1]}
            r={action.r}
            fill={color}
            fillOpacity={0.06}
            stroke={color}
            strokeWidth={2.25}
            pathLength={1}
            strokeDasharray="1"
            strokeDashoffset={1 - progress}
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
              opacity={progress}
            >
              {action.label}
            </text>
          )}
        </g>
      );
  }
}

const sceneIds = new WeakMap<BoardScene, number>();
let nextSceneId = 0;
function sceneId(scene: BoardScene) {
  let id = sceneIds.get(scene);
  if (id === undefined) {
    id = ++nextSceneId;
    sceneIds.set(scene, id);
  }
  return id;
}

type BoardPlayerProps = { scene: BoardScene; active?: boolean; className?: string };

export function BoardPlayer({ scene, active = true, className }: BoardPlayerProps) {
  return <Player key={sceneId(scene)} scene={scene} active={active} className={className} />;
}

function Player({ scene, active = true, className }: BoardPlayerProps) {
  const markers = useId();
  const beats = scene.beats;
  const reduced = useSyncExternalStore(
    subscribeReduced,
    () => window.matchMedia(REDUCED).matches,
    () => false,
  );

  const [beatIndex, setBeatIndex] = useState(0);
  const [progress, setProgress] = useState(0);
  const [playing, setPlaying] = useState(active);
  const [blocked, setBlocked] = useState(false);
  const [audioTick, setAudioTick] = useState(0);
  const { getToken } = useAuth();
  const tokenRef = useRef(getToken);
  useEffect(() => {
    tokenRef.current = getToken;
  }, [getToken]);

  const reducedRef = useRef(reduced);
  const playingRef = useRef(active);
  const beatIndexRef = useRef(0);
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

  const startLoop = useCallback((duration: number, gen: number) => {
    const start = performance.now() - elapsedRef.current;
    const tick = (now: number) => {
      if (genRef.current !== gen) return;
      const elapsed = Math.min(duration, now - start);
      elapsedRef.current = elapsed;
      setProgress(elapsed / duration);
      if (elapsed < duration) frameRef.current = requestAnimationFrame(tick);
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
      if (genRef.current > 0 || fromElapsed > 0) {
        const duration = audioDurationsRef.current[index] ?? beatDurationMs(beat);
        setProgress(reducedRef.current ? 1 : Math.min(1, fromElapsed / duration));
      }
      stopAudio();
      const begin = (url: string | null) => {
        if (genRef.current !== gen) return;
        const duration = audioDurationsRef.current[index] ?? beatDurationMs(beat);
        beatStartRef.current = performance.now() - fromElapsed;
        if (url) {
          speechRef.current?.stop();
          speechRef.current = null;
          cancelSpeech();
          const el = new Audio(url);
          audioElRef.current = el;
          el.onended = () => {
            if (genRef.current === gen && playingRef.current) advanceRef.current(gen);
          };
          if (fromElapsed > 0) el.currentTime = fromElapsed / 1000;
          playCurrentAudio();
        } else {
          setBlocked(false);
          if (resuming) {
            resumeSpeech();
          } else {
            speechRef.current?.stop();
            speechRef.current = speak(beat.say, () => {
              if (playingRef.current) advanceRef.current(gen);
            });
          }
        }
        const next = beats[index + 1];
        if (next) void beatAudioUrl(next, () => tokenRef.current());
        timerRef.current = window.setTimeout(
          () => advanceRef.current(gen),
          Math.max(0, duration - fromElapsed),
        );
        if (!reducedRef.current) startLoop(duration, gen);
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
        setAudioTick((n) => n + 1);
        begin(url);
      });
    },
    [beats, clearTimers, playCurrentAudio, startLoop, stopAudio],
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
      const duration = audioDurationsRef.current[index] ?? beatDurationMs(beat);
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
      startLoop(audioDurationsRef.current[beatIndexRef.current] ?? beatDurationMs(beat), genRef.current);
    }
  }, [reduced, beats, startLoop]);

  const marks = useMemo(
    () => visibleMarks(beats, beatIndex, progress, reduced, audioDurationsRef.current),
    [beats, beatIndex, progress, reduced, audioTick],
  );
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
        {marks.map((mark) => (
          <Mark key={mark.key} mark={mark} markers={markers} />
        ))}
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
