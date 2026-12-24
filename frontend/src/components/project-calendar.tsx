"use client";

import { ChevronLeft, ChevronRight, RotateCcw } from "lucide-react";
import Link from "next/link";
import { useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent } from "react";

const noopSubscribe = () => () => {};

import { dayParts, longDay, monthName } from "@/components/project-dates";
import { Button } from "@/components/ui/button";
import type { PlannedEntry, SchedulePlan } from "@/lib/schedule";
import { addDays, isoDay } from "@/lib/schedule";

const WEEKDAY_HEADERS = ["S", "M", "T", "W", "T", "F", "S"];
const KEY_STEP: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };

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
            <Button type="button" variant="ghost" onClick={() => select(activeToday)}>
              Today
            </Button>
          )}
          <Button type="button" variant="ghost" size="icon" aria-label="Previous month" onClick={() => shiftMonth(-1)}>
            <ChevronLeft aria-hidden />
          </Button>
          <Button type="button" variant="ghost" size="icon" aria-label="Next month" onClick={() => shiftMonth(1)}>
            <ChevronRight aria-hidden />
          </Button>
        </div>
      </div>

      <div className="mt-3 grid grid-cols-7 gap-1 text-center text-xs font-medium text-muted-foreground">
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
          return (
            <Button
              key={iso}
              type="button"
              variant={isSelected ? "default" : "ghost"}
              data-day={iso}
              tabIndex={iso === tabbable ? 0 : -1}
              aria-pressed={isSelected}
              aria-current={isToday ? "date" : undefined}
              aria-label={`${longDay(iso)}${isToday ? ", today" : ""}${hasPlan ? ", planned topics" : ""}${hasReview ? ", review due" : ""}`}
              onClick={() => setUserSelected(iso)}
              className={`relative aspect-square h-auto max-h-10 min-h-8 w-full px-0 tabular-nums ${
                isSelected
                  ? ""
                  : isToday
                    ? "font-semibold text-brand ring-1 ring-brand/60 ring-inset"
                    : iso < activeToday && !hasPlan
                      ? "font-normal text-muted-foreground"
                      : hasPlan
                        ? ""
                        : "font-normal"
              }`}
            >
              {day}
              {(hasPlan || hasReview) && (
                <span aria-hidden="true" className="absolute bottom-1 flex gap-0.5">
                  {hasPlan && (
                    <span className={`size-1 rounded-full ${isSelected ? "bg-primary-foreground" : "bg-brand"}`} />
                  )}
                  {hasReview && <span className={`size-1 rounded-full ${isSelected ? "bg-primary-foreground" : "bg-success"}`} />}
                </span>
              )}
            </Button>
          );
        })}
      </div>

      <div aria-hidden="true" className="mt-3 flex gap-4 text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-1.5">
          <span className="size-1.5 rounded-full bg-brand" />
          Lesson planned
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="size-1.5 rounded-full bg-success" />
          Review due
        </span>
      </div>

      <div className="mt-3 rounded-xl bg-muted/50 p-3 text-sm" aria-live="polite">
        <p className="font-medium tabular-nums">
          {selected === activeToday ? `Today · ${longDay(selected)}` : longDay(selected)}
        </p>
        {selectedPlanned.length === 0 && selectedReviews === 0 ? (
          <p className="mt-1 text-muted-foreground">Nothing scheduled.</p>
        ) : (
          <ul className="mt-1">
            {selectedPlanned.map((entry) => (
              <li key={entry.topicId}>
                <Link
                  href={`/dashboard/projects/${projectId}?topic=${entry.topicId}`}
                  className="flex min-h-8 min-w-0 items-center gap-2 rounded-md hover:text-brand focus-visible:ring-3 focus-visible:ring-ring focus-visible:outline-none"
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
                  className="flex min-h-8 items-center gap-2 rounded-md text-success hover:underline focus-visible:ring-3 focus-visible:ring-ring focus-visible:outline-none"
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
