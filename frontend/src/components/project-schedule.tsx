"use client";

import { useAuth } from "@clerk/nextjs";
import { AlertTriangle, CalendarPlus, CheckCircle2, Pencil } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useSyncExternalStore, type ReactNode } from "react";

import { longDay } from "@/components/project-dates";
import { Alert, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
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
          <Label className="flex-col items-start">
            Target finish date
            <Input
              type="date"
              min={activeToday}
              value={target}
              onChange={(event) => setTarget(event.target.value)}
              className="h-10"
            />
          </Label>
          <fieldset>
            <legend className="mb-2 text-sm leading-none font-medium">Study days</legend>
            <ToggleGroup
              type="multiple"
              variant="outline"
              aria-label="Study days"
              value={days.map(String)}
              onValueChange={(values) => setDays(values.map(Number).sort((a, b) => a - b))}
              className="grid w-full grid-cols-7"
            >
              {WEEKDAYS.map((day) => (
                <ToggleGroupItem
                  key={day.value}
                  value={String(day.value)}
                  className="h-10 min-w-0 px-0 data-[state=on]:border-primary data-[state=on]:bg-primary data-[state=on]:text-primary-foreground"
                >
                  {day.label}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          </fieldset>
          <p
            role="status"
            className={`rounded-lg px-3 py-2.5 text-sm tabular-nums ${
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
            disabled={busy || invalid !== null}
            onClick={() => void save({ target_date: target, days })}
            className="h-10 w-full"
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
    <section aria-labelledby="schedule-label">
      <Card className="rounded-2xl">
        <CardHeader>
          <CardTitle className="text-lg font-semibold">
            <h2 id="schedule-label">Schedule</h2>
          </CardTitle>
          {schedule && (
            <CardAction>
              <Button variant="ghost" onClick={() => setOpen(true)} aria-label="Edit schedule">
                <Pencil aria-hidden />
                Edit
              </Button>
            </CardAction>
          )}
        </CardHeader>
        <CardContent>
          {!schedule ? (
            <>
              <p className="text-pretty text-muted-foreground">
                Pick a finish date and your study days. Each topic gets a planned day.
              </p>
              <Button variant="outline" className="mt-3" onClick={() => setOpen(true)}>
                <CalendarPlus aria-hidden />
                Set schedule
              </Button>
            </>
          ) : plan.remaining === 0 ? (
            <p className="flex items-center gap-2">
              <CheckCircle2 className="size-5 text-success" aria-hidden />
              <span className="text-base font-medium">Completed</span>
              <span className="ml-auto text-muted-foreground tabular-nums">
                Target {longDay(schedule.target_date)}
              </span>
            </p>
          ) : (
            <>
              <p className="text-muted-foreground">Finish by</p>
              <p className="font-heading text-xl font-semibold tabular-nums">{longDay(schedule.target_date)}</p>
              <div className="mt-3 flex items-center justify-between gap-3">
                <div role="img" aria-label={`Study days: ${weekdaysLabel(schedule.days)}`} className="flex gap-1">
                  {WEEKDAYS.map((day) => {
                    const on = schedule.days.includes(day.value);
                    return (
                      <span
                        key={day.value}
                        className={`flex size-6 items-center justify-center rounded-md text-xs font-semibold ${
                          on ? "bg-brand/15 text-brand" : "text-muted-foreground"
                        }`}
                      >
                        {day.label[0]}
                      </span>
                    );
                  })}
                </div>
                <span className="text-muted-foreground tabular-nums">~{plan.perWeek}/week</span>
              </div>
              <p className="mt-2 text-muted-foreground tabular-nums">
                {plan.remaining} {plan.remaining === 1 ? "topic" : "topics"} over {plan.studyDays} study{" "}
                {plan.studyDays === 1 ? "day" : "days"}
              </p>
              {plan.behind > 0 && (
                <Badge className="mt-2 bg-sun text-[#0a2550]">
                  <AlertTriangle aria-hidden />
                  {plan.behind} behind
                </Badge>
              )}
            </>
          )}
        </CardContent>
        {children && <CardContent className="border-t pt-4">{children}</CardContent>}
      </Card>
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
      <Alert
        role="status"
        className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border-sun bg-sun/15 px-4 py-3"
      >
        <AlertTitle className="flex items-center gap-2">
          <AlertTriangle className="size-4" aria-hidden />
          {behind} {behind === 1 ? "topic" : "topics"} behind schedule
        </AlertTitle>
        <Button variant="outline" onClick={() => setOpen(true)}>
          Reschedule from today
        </Button>
      </Alert>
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
