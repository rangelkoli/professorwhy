"use client";

import { useEffect, useRef } from "react";

import { ThemeToggle } from "@/components/theme-toggle";
import { Switch } from "@/components/ui/switch";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";

const RATES = [0.75, 1, 1.25, 1.5];

export function LessonSettings({
  open,
  onClose,
  rate,
  onRate,
  captions,
  onCaptions,
  voice,
  onVoice,
}: {
  open: boolean;
  onClose: () => void;
  rate: number;
  onRate: (rate: number) => void;
  captions: boolean;
  onCaptions: (on: boolean) => void;
  voice: boolean;
  onVoice: (on: boolean) => void;
}) {
  const popRef = useRef<HTMLDivElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!open) return;
    openerRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (popRef.current?.contains(target)) return;
      // The header button toggles itself; closing here would reopen on the same click.
      if (openerRef.current?.contains(target)) return;
      onCloseRef.current();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      onCloseRef.current();
      openerRef.current?.focus();
    };

    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  if (!open) return null;

  return (
    <div
      ref={popRef}
      className="lesson-pop"
      role="dialog"
      aria-label="Lesson settings"
    >
      <div className="lesson-set-row">
        <span className="lesson-set-label">Speed</span>
        <ToggleGroup
          type="single"
          variant="outline"
          spacing={0}
          aria-label="Playback speed"
          value={String(rate)}
          onValueChange={(value) => {
            if (value) onRate(Number(value));
          }}
        >
          {RATES.map((value) => (
            <ToggleGroupItem
              key={value}
              value={String(value)}
              className="data-[state=on]:bg-primary data-[state=on]:text-primary-foreground"
            >
              {value}x
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </div>

      <div className="lesson-set-row">
        <span className="lesson-set-label">Captions</span>
        <Switch checked={captions} onCheckedChange={onCaptions} aria-label="Captions" />
      </div>

      <div className="lesson-set-row">
        <span className="lesson-set-label">
          Narration voice
          <small>Off is text mode: read and type, no audio</small>
        </span>
        <Switch checked={voice} onCheckedChange={onVoice} aria-label="Narration voice" />
      </div>

      <div className="lesson-set-row">
        <span className="lesson-set-label">Board theme</span>
        <ThemeToggle />
      </div>

      <div className="lesson-keys" aria-label="Keyboard shortcuts">
        <span>
          <kbd>Space</kbd> play
        </span>
        <span>
          <kbd>←</kbd>
          <kbd>→</kbd> step
        </span>
        <span>
          <kbd>C</kbd> captions
        </span>
        <span>
          <kbd>?</kbd> lost me
        </span>
        <span>
          <kbd>T</kbd> topics
        </span>
      </div>
    </div>
  );
}
