"use client";

import { useAuth } from "@clerk/nextjs";
import { AlertTriangle, CalendarDays, CalendarPlus, CheckCircle2, Pencil } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useSyncExternalStore, type ReactNode } from "react";

import { longDay } from "@/components/project-dates";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { saveSchedule } from "@/lib/schedule";
import {
  isoDay,
  schedulePlan,
  weekdaysLabel,
  type Schedule,
  type SchedulePlan,
  type ScheduleTopic,
} from "@/lib/schedule";

const noopSubscribe = () => () => {};

const WEEKDAYS: { value: number; label: string }[] = [
  { value: 1, label: "Mon" },
  { value: 2, label: "Tue" },
  { value: 3, label: "Wed" },
  { value: 4, label: "Thu" },
  { value: 5, label: "Fri" },
  { value: 6, label: "Sat" },
  { value: 0, label: "Sun" },
];

function ScheduleModal({
  open,
  onOpenChange,
  projectId,
  topics,
  schedule,
  today,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  projectId: string;
  topics: ScheduleTopic[];
  schedule: Schedule | null;
  today: string;
}) {
  const { getToken } = useAuth();
  const router = useRouter();
  const hydrated = useSyncExternalStore(noopSubscribe, () => true, () => false);
  const activeToday = hydrated ? isoDay(new Date()) : today;
  const [prevOpen, setPrevOpen] = useState(open);
  const [target, setTarget] = useState(open ? (schedule?.target_date ?? "") : "");
  const [days, setDays] = useState<number[]>(open ? (schedule?.days ?? []) : []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (open !== prevOpen) {
    setPrevOpen(open);
    if (open) {
      setTarget(schedule?.target_date ?? "");
      setDays(schedule?.days ?? []);
      setError(null);
    }
  }

  const toggleDay = (value: number) =>
    setDays((current) =>
      current.includes(value) ? current.filter((d) => d !== value) : [...current, value].sort((a, b) => a - b),
    );

  const preview =
    target && days.length > 0 && target >= activeToday
      ? schedulePlan(topics, { target_date: target, days }, activeToday)
      : null;
  const invalid = !target
    ? "Pick a target date."
    : target < activeToday
      ? "Target date must be today or later."
      : days.length === 0
        ? "Pick at least one study day."
        : null;

  async function save(next: Schedule | null) {
    setBusy(true);
    setError(null);
    try {
      const token = await getToken();
      if (!token) throw new Error("Sign in to save your schedule");
      await saveSchedule(token, projectId, next ? { ...next, today: activeToday } : null);
      router.refresh();
      onOpenChange(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save schedule");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-sm">
        <SheetHeader>
          <SheetTitle>Schedule</SheetTitle>
          <SheetDescription>Pick when you want to finish and which days you can study.</SheetDescription>
        </SheetHeader>
        <div className="flex flex-col gap-4 px-4">
          <label className="flex flex-col gap-1.5 text-sm font-medium">
            Target finish date
            <Input
              type="date"
              min={activeToday}
              value={target}
              onChange={(event) => setTarget(event.target.value)}
            />
          </label>
          <fieldset className="flex flex-col gap-1.5">
            <legend className="text-sm font-medium">Study days</legend>
            <div className="grid grid-cols-7 gap-1.5">
              {WEEKDAYS.map((day) => {
                const on = days.includes(day.value);
                return (
                  <button
                    key={day.value}
                    type="button"
                    aria-pressed={on}
                    onClick={() => toggleDay(day.value)}
                    className={`rounded-lg border py-2 text-xs font-medium transition-colors focus-visible:ring-3 focus-visible:ring-ring focus-visible:outline-none ${
                      on
                        ? "border-brand bg-brand-solid text-white"
                        : "border-border text-muted-foreground hover:border-foreground/25 hover:text-foreground"
                    }`}
                  >
                    {day.label}
                  </button>
                );
              })}
            </div>
          </fieldset>
          <p
            role="status"
            className={`rounded-lg px-3 py-2.5 text-xs tabular-nums ${
              preview ? "bg-brand/[0.07] text-foreground" : "bg-muted/60 text-muted-foreground"
            }`}
          >
            {preview
              ? `${preview.remaining} ${preview.remaining === 1 ? "topic" : "topics"} over ${preview.studyDays} study ${preview.studyDays === 1 ? "day" : "days"} · ~${preview.perWeek}/week · finish by ${longDay(preview.finish ?? target)}`
              : invalid}
          </p>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
        </div>
        <SheetFooter className="gap-2">
          <Button
            size="lg"
            disabled={busy || invalid !== null}
            onClick={() => void save({ target_date: target, days })}
            className="w-full bg-brand-solid text-white hover:bg-brand-solid-hover"
          >
            {busy ? "Saving…" : "Save schedule"}
          </Button>
          {schedule && (
            <Button
              variant="ghost"
              disabled={busy}
              onClick={() => void save(null)}
              className="w-full"
            >
              Clear schedule
            </Button>
          )}
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}

export function ProjectSchedule({
  projectId,
  topics,
  schedule,
  plan,
  today,
  children,
}: {
  projectId: string;
  topics: ScheduleTopic[];
  schedule: Schedule | null;
  plan: SchedulePlan;
  today: string;
  children?: ReactNode;
}) {
  const [open, setOpen] = useState(false);

  return (
    <section aria-labelledby="schedule-label" className="rounded-2xl bg-card ring-1 ring-foreground/10">
      <div className="p-4">
        <div className="flex items-center justify-between gap-2">
          <h2 id="schedule-label" className="flex items-center gap-2 text-sm font-semibold">
            <CalendarDays className="size-4 text-brand" aria-hidden />
            Schedule
          </h2>
          {schedule && (
            <Button variant="ghost" size="xs" onClick={() => setOpen(true)} aria-label="Edit schedule">
              <Pencil aria-hidden />
              Edit
            </Button>
          )}
        </div>
        {!schedule ? (
          <>
            <p className="mt-2 text-sm text-pretty text-muted-foreground">
              Pick a finish date and your study days. Each topic gets a planned day.
            </p>
            <Button variant="outline" size="sm" className="mt-3" onClick={() => setOpen(true)}>
              <CalendarPlus aria-hidden />
              Set schedule
            </Button>
          </>
        ) : plan.remaining === 0 ? (
          <p className="mt-3 flex items-center gap-2">
            <CheckCircle2 className="size-5 text-emerald-600" aria-hidden />
            <span className="font-marker text-lg leading-snug">Completed</span>
            <span className="ml-auto text-xs text-muted-foreground tabular-nums">
              Target {longDay(schedule.target_date)}
            </span>
          </p>
        ) : (
          <>
            <p className="mt-3 text-xs text-muted-foreground">Finish by</p>
            <p className="font-marker text-xl leading-snug tabular-nums">{longDay(schedule.target_date)}</p>
            <div className="mt-3 flex items-center justify-between gap-3">
              <div role="img" aria-label={`Study days: ${weekdaysLabel(schedule.days)}`} className="flex gap-1">
                {WEEKDAYS.map((day) => {
                  const on = schedule.days.includes(day.value);
                  return (
                    <span
                      key={day.value}
                      className={`flex size-6 items-center justify-center rounded-md text-[10px] font-semibold ${
                        on ? "bg-brand/15 text-brand" : "text-muted-foreground/60"
                      }`}
                    >
                      {day.label[0]}
                    </span>
                  );
                })}
              </div>
              <span className="text-xs text-muted-foreground tabular-nums">~{plan.perWeek}/week</span>
            </div>
            <p className="mt-2 text-xs text-muted-foreground tabular-nums">
              {plan.remaining} {plan.remaining === 1 ? "topic" : "topics"} over {plan.studyDays} study{" "}
              {plan.studyDays === 1 ? "day" : "days"}
            </p>
            {plan.behind > 0 && (
              <p className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-amber-500/10 px-2.5 py-1 text-xs font-medium text-amber-700 dark:text-amber-400">
                <AlertTriangle className="size-3.5" aria-hidden />
                {plan.behind} behind
              </p>
            )}
          </>
        )}
      </div>
      {children && <div className="border-t border-border p-4">{children}</div>}
      <ScheduleModal
        open={open}
        onOpenChange={setOpen}
        projectId={projectId}
        topics={topics}
        schedule={schedule}
        today={today}
      />
    </section>
  );
}

export function BehindBanner({
  projectId,
  topics,
  schedule,
  today,
  behind,
}: {
  projectId: string;
  topics: ScheduleTopic[];
  schedule: Schedule | null;
  today: string;
  behind: number;
}) {
  const [open, setOpen] = useState(false);
  if (behind <= 0) return null;
  return (
    <>
      <div
        role="status"
        className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-500/30 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:bg-amber-500/10 dark:text-amber-200"
      >
        <span className="flex items-center gap-2 font-medium">
          <AlertTriangle className="size-4" aria-hidden />
          {behind} {behind === 1 ? "topic" : "topics"} behind schedule
        </span>
        <Button
          variant="outline"
          size="sm"
          onClick={() => setOpen(true)}
          className="border-amber-500/40 bg-transparent text-amber-900 hover:bg-amber-500/10 dark:text-amber-200"
        >
          Reschedule from today
        </Button>
      </div>
      <ScheduleModal
        open={open}
        onOpenChange={setOpen}
        projectId={projectId}
        topics={topics}
        schedule={schedule}
        today={today}
      />
    </>
  );
}
