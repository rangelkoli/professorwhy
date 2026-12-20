"use client";

import { useEffect, useRef } from "react";

import { ThemeToggle } from "@/components/theme-toggle";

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
        <div className="lesson-seg" role="group" aria-label="Playback speed">
          {RATES.map((value) => (
            <button
              key={value}
              type="button"
              className="lesson-seg-btn"
              aria-pressed={rate === value}
              onClick={() => onRate(value)}
            >
              {value}x
            </button>
          ))}
        </div>
      </div>

      <div className="lesson-set-row">
        <span className="lesson-set-label">Captions</span>
        <button
          type="button"
          role="switch"
          aria-checked={captions}
          aria-label="Captions"
          className="lesson-switch"
          onClick={() => onCaptions(!captions)}
        />
      </div>

      <div className="lesson-set-row">
        <span className="lesson-set-label">
          Narration voice
          <small>Off is text mode: read and type, no audio</small>
        </span>
        <button
          type="button"
          role="switch"
          aria-checked={voice}
          aria-label="Narration voice"
          className="lesson-switch"
          onClick={() => onVoice(!voice)}
        />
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
