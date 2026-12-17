"use client";

import { Check, Circle, Target } from "lucide-react";
import { useId, useRef, useState } from "react";

import type { CanvasObjective } from "@/lib/canvas";

export function ObjectivesPopover({ objectives }: { objectives: CanvasObjective[] }) {
  const [open, setOpen] = useState(false);
  const openAtPress = useRef(false);
  const panelId = useId();
  const mastered = objectives.filter((item) => item.mastered).length;

  return (
    <div
      className="relative"
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
      onFocus={() => setOpen(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false);
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") setOpen(false);
      }}
    >
      <button
        type="button"
        aria-label={`Objectives: ${mastered} of ${objectives.length} mastered`}
        aria-expanded={open}
        aria-controls={panelId}
        // A tap focuses the button before it clicks, so toggle from the state at press, not the state focus just set.
        onPointerDown={() => {
          openAtPress.current = open;
        }}
        onClick={(e) => setOpen(e.detail === 0 ? !open : !openAtPress.current)}
        className="voice-chip"
      >
        <Target aria-hidden="true" className="size-3.5" />
        <span className="voice-chip-label">Objectives</span>
        <span className="voice-chip-dot" aria-hidden="true" />
      </button>
      {open && (
        // Padding, not margin, fills the gap so the pointer can cross from the button into the card.
        <div id={panelId} className="absolute bottom-full left-0 z-30 pb-2">
          <div className="max-h-80 w-80 max-w-[calc(100vw-2rem)] overflow-y-auto rounded-2xl border border-border bg-card p-3 shadow-lg">
            <p className="px-1 pb-2 text-xs font-medium text-muted-foreground">Concepts to master</p>
            <ul role="list" className="flex flex-col gap-1.5">
              {objectives.map((item) => (
                <li
                  key={item.id}
                  className={`flex items-start gap-2 rounded-xl border px-2.5 py-1.5 text-sm ${
                    item.mastered
                      ? "border-[#5B3FD0] bg-[#5B3FD0]/10 text-foreground"
                      : "border-border text-muted-foreground"
                  }`}
                >
                  <span className="mt-0.5 flex size-4 shrink-0 items-center justify-center text-[#5B3FD0]">
                    {item.mastered ? (
                      <Check aria-hidden="true" className="size-4" />
                    ) : (
                      <Circle aria-hidden="true" className="size-3.5 opacity-50" />
                    )}
                  </span>
                  <span>{item.text}</span>
                  <span className="sr-only">{item.mastered ? "Mastered" : "Not mastered yet"}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </div>
  );
}
