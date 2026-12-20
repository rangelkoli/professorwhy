"use client";

import { ChevronLeft, ChevronRight, RotateCcw } from "lucide-react";
import Link from "next/link";
import { useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent } from "react";

const noopSubscribe = () => () => {};

import { dayParts, longDay, monthName } from "@/components/project-dates";
import type { PlannedEntry, SchedulePlan } from "@/lib/schedule";
import { addDays, isoDay } from "@/lib/schedule";

const WEEKDAY_HEADERS = ["S", "M", "T", "W", "T", "F", "S"];
const KEY_STEP: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
const navButton =
  "inline-flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring focus-visible:outline-none";

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

export function ProjectCalendar({
  projectId,
  plan,
  reviewDue,
  today,
}: {
  projectId: string;
  plan: SchedulePlan;
  reviewDue?: Record<string, string>;
  today: string;
}) {
  const hydrated = useSyncExternalStore(noopSubscribe, () => true, () => false);
  const activeToday = hydrated ? isoDay(new Date()) : today;
  const start = dayParts(activeToday);
  const [userView, setUserView] = useState<{ year: number; month: number } | null>(null);
  const [userSelected, setUserSelected] = useState<string | null>(null);
  const view = userView ?? { year: start.y, month: start.m };
  const selected = userSelected ?? activeToday;
  const grid = useRef<HTMLDivElement>(null);

  const planned = useMemo(() => {
    const map = new Map<string, PlannedEntry[]>();
    for (const entry of plan.entries) {
      if (!entry.planned) continue;
      const list = map.get(entry.planned) ?? [];
      list.push(entry);
      map.set(entry.planned, list);
    }
    return map;
  }, [plan.entries]);

  const reviews = useMemo(() => {
    const map = new Map<string, number>();
    for (const value of Object.values(reviewDue ?? {})) {
      const time = new Date(value);
      if (Number.isNaN(time.getTime())) continue;
      const day = hydrated ? isoDay(time) : value.slice(0, 10);
      map.set(day, (map.get(day) ?? 0) + 1);
    }
    return map;
  }, [reviewDue, hydrated]);

  const firstWeekday = new Date(view.year, view.month - 1, 1).getDay();
  const daysInMonth = new Date(view.year, view.month, 0).getDate();
  const monthPrefix = `${view.year}-${pad(view.month)}-`;
  const onToday = view.year === start.y && view.month === start.m;
  // Roving tabindex: one day is tabbable, arrows move between days.
  const tabbable = selected.startsWith(monthPrefix) ? selected : `${monthPrefix}01`;

  const shiftMonth = (delta: number) =>
    setUserView((current) => {
      const base = current ?? { year: start.y, month: start.m };
      const next = new Date(base.year, base.month - 1 + delta, 1);
      return { year: next.getFullYear(), month: next.getMonth() + 1 };
    });

  function select(iso: string, focus = false) {
    const parts = dayParts(iso);
    setUserSelected(iso);
    setUserView({ year: parts.y, month: parts.m });
    if (focus) requestAnimationFrame(() => grid.current?.querySelector<HTMLElement>(`[data-day="${iso}"]`)?.focus());
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const step = KEY_STEP[event.key];
    const day = (event.target as HTMLElement).dataset.day;
    if (!step || !day) return;
    event.preventDefault();
    select(addDays(day, step), true);
  }

  const selectedPlanned = planned.get(selected) ?? [];
  const selectedReviews = reviews.get(selected) ?? 0;

  return (
    <div role="group" aria-labelledby="calendar-label">
      <div className="flex items-center justify-between gap-2">
        <p id="calendar-label" aria-live="polite" className="text-sm font-medium tabular-nums">
          {monthName(view.month)} <span className="text-muted-foreground">{view.year}</span>
        </p>
        <div className="flex items-center gap-0.5">
          {!onToday && (
            <button
              type="button"
              onClick={() => select(activeToday)}
              className={`${navButton} w-auto px-2 text-xs font-medium`}
            >
              Today
            </button>
          )}
          <button type="button" aria-label="Previous month" onClick={() => shiftMonth(-1)} className={navButton}>
            <ChevronLeft className="size-4" aria-hidden />
          </button>
          <button type="button" aria-label="Next month" onClick={() => shiftMonth(1)} className={navButton}>
            <ChevronRight className="size-4" aria-hidden />
          </button>
        </div>
      </div>

      <div className="mt-3 grid grid-cols-7 gap-1 text-center text-[10px] font-medium text-muted-foreground">
        {WEEKDAY_HEADERS.map((day, i) => (
          <span key={i} aria-hidden="true">
            {day}
          </span>
        ))}
      </div>
      <div ref={grid} onKeyDown={onKeyDown} className="mt-1 grid grid-cols-7 gap-1">
        {Array.from({ length: firstWeekday }, (_, i) => (
          <span key={`blank-${i}`} aria-hidden="true" />
        ))}
        {Array.from({ length: daysInMonth }, (_, i) => {
          const day = i + 1;
          const iso = `${monthPrefix}${pad(day)}`;
          const hasPlan = planned.has(iso);
          const hasReview = reviews.has(iso);
          const isToday = iso === activeToday;
          const isSelected = iso === selected;
          const tone = isSelected
            ? isToday
              ? "bg-brand-solid font-semibold text-white"
              : "bg-foreground font-semibold text-background"
            : hasPlan
              ? "font-medium text-foreground hover:bg-muted"
              : iso < activeToday
                ? "text-muted-foreground/50 hover:bg-muted"
                : "text-foreground/80 hover:bg-muted";
          return (
            <button
              key={iso}
              type="button"
              data-day={iso}
              tabIndex={iso === tabbable ? 0 : -1}
              aria-pressed={isSelected}
              aria-current={isToday ? "date" : undefined}
              aria-label={`${longDay(iso)}${isToday ? ", today" : ""}${hasPlan ? ", planned topics" : ""}${hasReview ? ", review due" : ""}`}
              onClick={() => setUserSelected(iso)}
              className={`relative flex aspect-square max-h-10 w-full flex-col items-center justify-center rounded-lg text-xs tabular-nums transition-colors focus-visible:ring-3 focus-visible:ring-ring focus-visible:outline-none ${tone} ${
                isToday && !isSelected ? "font-semibold text-brand ring-1 ring-brand/60 ring-inset" : ""
              }`}
            >
              {day}
              {(hasPlan || hasReview) && (
                <span aria-hidden="true" className="absolute bottom-1 flex gap-0.5">
                  {hasPlan && (
                    <span className={`size-1 rounded-full ${isSelected ? (isToday ? "bg-white" : "bg-background") : "bg-brand"}`} />
                  )}
                  {hasReview && <span className="size-1 rounded-full bg-emerald-600" />}
                </span>
              )}
            </button>
          );
        })}
      </div>

      <div aria-hidden="true" className="mt-3 flex gap-4 text-[11px] text-muted-foreground">
        <span className="inline-flex items-center gap-1.5">
          <span className="size-1.5 rounded-full bg-brand" />
          Lesson planned
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="size-1.5 rounded-full bg-emerald-600" />
          Review due
        </span>
      </div>

      <div className="mt-3 rounded-xl bg-muted/50 p-3 text-xs" aria-live="polite">
        <p className="font-medium tabular-nums">
          {selected === activeToday ? `Today · ${longDay(selected)}` : longDay(selected)}
        </p>
        {selectedPlanned.length === 0 && selectedReviews === 0 ? (
          <p className="mt-1 text-muted-foreground">Nothing scheduled.</p>
        ) : (
          <ul className="mt-2 space-y-1">
            {selectedPlanned.map((entry) => (
              <li key={entry.topicId}>
                <Link
                  href={`/dashboard/projects/${projectId}?topic=${entry.topicId}`}
                  className="flex min-w-0 items-center gap-2 rounded-md py-0.5 hover:text-brand focus-visible:ring-3 focus-visible:ring-ring focus-visible:outline-none"
                >
                  <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-brand" />
                  <span className="truncate">{entry.title}</span>
                </Link>
              </li>
            ))}
            {selectedReviews > 0 && (
              <li>
                <Link
                  href={`/dashboard/projects/${projectId}/review`}
                  className="flex items-center gap-2 rounded-md py-0.5 text-emerald-700 hover:underline focus-visible:ring-3 focus-visible:ring-ring focus-visible:outline-none dark:text-emerald-400"
                >
                  <RotateCcw className="size-3 shrink-0" aria-hidden />
                  <span className="tabular-nums">
                    Review due: {selectedReviews} {selectedReviews === 1 ? "topic" : "topics"}
                  </span>
                </Link>
              </li>
            )}
          </ul>
        )}
      </div>
    </div>
  );
}
