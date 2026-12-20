"use client";

import { ChevronLeft, ChevronRight, Pause, Play, RotateCcw, SkipBack } from "lucide-react";
import { useMemo, useState } from "react";
import { cn } from "cn";

import { BoardPlayer } from "@/components/board";
import { Button } from "@/components/ui/button";
import { compilePattern } from "@/lib/patterns";
import { hasBeats, isPatternScene, type Scene } from "@/lib/scene";

/** A whiteboard scene with its own caption and transport, or a still preview with a play button. */
export function WhiteboardPanel({
  scene,
  title,
  autoPlay = true,
  preview = false,
  className,
  onEnded,
}: {
  scene: Scene;
  title?: string;
  autoPlay?: boolean;
  preview?: boolean;
  className?: string;
  onEnded?: () => void;
}) {
  const board = useMemo(() => {
    if (!hasBeats(scene)) return null;
    const compiled = isPatternScene(scene) ? compilePattern(scene) : scene;
    return compiled.beats.length > 0 ? compiled : null;
  }, [scene]);

  const [started, setStarted] = useState(!preview);
  const [beat, setBeat] = useState(0);
  const [playing, setPlaying] = useState(autoPlay);
  const [take, setTake] = useState(0);

  if (!board) return null;
  const beats = board.beats;
  const label = title ?? board.title ?? "Whiteboard diagram";

  const seekTo = (index: number) => {
    setBeat(index);
    setPlaying(true);
    setTake((value) => value + 1);
  };

  if (!preview || started) {
    const finished = beat >= beats.length;
    const caption = beats[Math.min(beat, beats.length - 1)]?.say;
    return (
      <div role="group" aria-label={label} className={cn("grid gap-2", className)}>
        <BoardPlayer
          key={take}
          scene={board}
          startBeat={beat}
          paused={!playing}
          bare
          className="mx-auto"
          onBeat={(index) => setBeat(index)}
          onEnded={() => {
            setPlaying(false);
            onEnded?.();
          }}
        />
        {caption && (
          <p
            aria-hidden="true"
            className="min-h-12 rounded-lg bg-foreground/85 px-3 py-2 text-center text-sm text-background"
          >
            {caption}
          </p>
        )}
        <div className="flex items-center gap-2" role="toolbar" aria-label={`${label} controls`}>
          <button
            type="button"
            className="board-player-button"
            aria-label={playing ? "Pause" : finished ? "Play again" : "Play"}
            title={playing ? "Pause" : finished ? "Play again" : "Play"}
            onClick={() => {
              if (playing) {
                setPlaying(false);
              } else if (finished) {
                seekTo(0);
              } else {
                setPlaying(true);
              }
            }}
          >
            {playing ? (
              <Pause size={14} aria-hidden />
            ) : finished ? (
              <RotateCcw size={14} aria-hidden />
            ) : (
              <Play size={14} aria-hidden />
            )}
          </button>
          <button
            type="button"
            className="board-player-button"
            aria-label="Replay from start"
            title="Replay from start"
            onClick={() => seekTo(0)}
          >
            <SkipBack size={14} aria-hidden />
          </button>
          <button
            type="button"
            className="board-player-button"
            aria-label="Previous step"
            title="Previous step"
            disabled={beat <= 0}
            onClick={() => seekTo(Math.max(0, beat - 1))}
          >
            <ChevronLeft size={14} aria-hidden />
          </button>
          <button
            type="button"
            className="board-player-button"
            aria-label="Next step"
            title="Next step"
            disabled={beat >= beats.length - 1}
            onClick={() => seekTo(Math.min(beats.length - 1, beat + 1))}
          >
            <ChevronRight size={14} aria-hidden />
          </button>
          <span className="board-player-step" aria-hidden="true">
            {Math.min(beat + 1, beats.length)} / {beats.length}
          </span>
        </div>
      </div>
    );
  }

  return (
    <div role="group" aria-label={label} className={cn("grid gap-2", className)}>
      <BoardPlayer scene={board} preview bare className="mx-auto" />
      <div className="flex justify-center">
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="rounded-full"
          onClick={() => {
            setBeat(0);
            setPlaying(true);
            setTake((value) => value + 1);
            setStarted(true);
          }}
        >
          <Play size={14} aria-hidden />
          Play diagram
        </Button>
      </div>
    </div>
  );
}
