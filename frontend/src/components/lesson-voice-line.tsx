"use client";

import { Fragment } from "react";

import { cn } from "@/lib/utils";

export function LessonVoiceLine({
  prev,
  text,
  progress = 1,
  textMode = false,
}: {
  prev?: string;
  text: string;
  progress?: number;
  textMode?: boolean;
}) {
  const words = text.trim() ? text.trim().split(/\s+/) : [];
  const clamped = Math.min(1, Math.max(0, progress));
  const said = Math.ceil(clamped * words.length);

  return (
    <div
      className="lesson-voice"
      aria-live={textMode ? "polite" : undefined}
      aria-hidden={textMode ? undefined : true}
    >
      {prev && <p className="lesson-voice-prev">{prev}</p>}
      <p className="lesson-voice-now">
        {words.map((word, index) => (
          <Fragment key={index}>
            <span
              className={cn("lesson-voice-word", index < said && "is-said")}
            >
              {word}
            </span>
            {index < words.length - 1 ? " " : null}
          </Fragment>
        ))}
      </p>
    </div>
  );
}
