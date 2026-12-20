"use client";

import Link from "next/link";
import { useCallback, useSyncExternalStore } from "react";

import { PracticeFlashcards } from "@/components/practice-flashcards";
import { Button } from "@/components/ui/button";
import {
  isRevisionDue,
  revisionPracticeCards,
  type RevisionState,
  type RevisionSummary,
  type RevisionTopic,
} from "@/lib/revision";

const STATE_LABEL: Record<RevisionState, string> = {
  learning: "Learning",
  solid: "Solid",
  fading: "Fading",
  lapsed: "Lapsed",
};

const STATE_TONE: Record<RevisionState, string> = {
  learning: "border-brand/30 bg-brand/10 text-brand",
  solid: "border-emerald-600/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400",
  fading: "border-amber-600/30 bg-amber-500/10 text-amber-700 dark:text-amber-400",
  lapsed: "border-red-600/30 bg-red-500/10 text-red-700 dark:text-red-400",
};

// ponytail: UTC keeps server and client markup identical; swap if local-date labels matter.
const dateFormatter = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});

function strengthTone(strength: number): string {
  if (strength >= 70) return "bg-emerald-500";
  if (strength >= 40) return "bg-amber-500";
  return "bg-red-500";
}

function clampStrength(strength: number): number {
  return Math.max(0, Math.min(100, Math.round(strength)));
}

function nextReviewLabel(due: string | null): string {
  if (!due) return "Not scheduled";
  const date = new Date(due);
  if (Number.isNaN(date.getTime())) return "Not scheduled";
  return `Next review ${dateFormatter.format(date)}`;
}

function dueLabel(due: string | null, now: Date): string {
  if (!due) return "Due now";
  const time = Date.parse(due);
  if (Number.isNaN(time)) return "Due now";
  return time < now.getTime() ? "Overdue" : "Due now";
}

function StrengthBar({ topic }: { topic: RevisionTopic }) {
  const value = clampStrength(topic.strength);
  return (
    <div
      role="progressbar"
      aria-label={`${topic.title} strength`}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={value}
      className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-muted"
    >
      <div
        className={`h-full rounded-full ${strengthTone(value)}`}
        style={{ width: `${value}%` }}
      />
    </div>
  );
}

function RevisionRow({ topic, meta }: { topic: RevisionTopic; meta: string }) {
  return (
    <li className="rounded-xl bg-card p-3 ring-1 ring-foreground/10">
      <div className="flex items-start justify-between gap-3">
        <p className="font-medium text-pretty">{topic.title}</p>
        <span
          className={`shrink-0 rounded-full border px-2 py-0.5 text-xs font-medium ${STATE_TONE[topic.state]}`}
        >
          {STATE_LABEL[topic.state]}
        </span>
      </div>
      <p className="mt-1 text-xs text-muted-foreground">{meta}</p>
      <StrengthBar topic={topic} />
    </li>
  );
}

function Section({
  title,
  topics,
  action,
  meta,
}: {
  title: string;
  topics: RevisionTopic[];
  action?: React.ReactNode;
  meta: (topic: RevisionTopic) => string;
}) {
  if (topics.length === 0) return null;
  return (
    <section className="mt-6">
      <div className="mb-2 flex items-center justify-between gap-3">
        <h2 className="text-sm font-medium">
          {title} <span className="text-muted-foreground tabular-nums">· {topics.length}</span>
        </h2>
        {action}
      </div>
      <ul className="grid gap-2">
        {topics.map((topic) => (
          <RevisionRow key={topic.topic_id} topic={topic} meta={meta(topic)} />
        ))}
      </ul>
    </section>
  );
}

export function RevisionFeed({
  projectId,
  projectTitle,
  revision,
  onStart,
  initialNow,
}: {
  projectId: string;
  projectTitle: string;
  revision: RevisionSummary | null;
  onStart: () => void;
  initialNow?: string;
}) {
  const initialMs = initialNow ? Date.parse(initialNow) : 0;
  const subscribe = useCallback((notify: () => void) => {
    const id = setInterval(notify, 60_000);
    return () => clearInterval(id);
  }, []);
  const nowMs = useSyncExternalStore(
    subscribe,
    () => Math.floor(Date.now() / 60_000) * 60_000,
    () => initialMs,
  );
  const now = new Date(nowMs);
  const topics = revision?.topics ?? [];
  const practiceCards = revisionPracticeCards(topics);
  const due = topics.filter((topic) => isRevisionDue(topic.due, now));
  const learning = topics.filter(
    (topic) => topic.state === "learning" && !isRevisionDue(topic.due, now),
  );
  const upcoming = topics.filter(
    (topic) =>
      (topic.state === "fading" || topic.state === "lapsed") &&
      !isRevisionDue(topic.due, now),
  );
  const solid = topics.filter(
    (topic) => topic.state === "solid" && !isRevisionDue(topic.due, now),
  );
  const progress =
    revision && revision.taught > 0
      ? Math.round((revision.solid / revision.taught) * 100)
      : 0;

  return (
    <div className="mx-auto w-full max-w-2xl px-4 py-6">
      <header>
        <h1 className="font-marker text-2xl leading-snug">Revision</h1>
        <p className="mt-1 text-sm text-muted-foreground">{projectTitle}</p>

        {revision ? (
          <div className="mt-4">
            <p className="text-sm">
              <span className="font-medium tabular-nums">{revision.solid}</span> revised ·{" "}
              <span className="tabular-nums">{revision.left}</span> left
            </p>
            <div
              role="progressbar"
              aria-label="Revision progress"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={progress}
              className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-muted"
            >
              <div
                className="h-full rounded-full bg-emerald-600"
                style={{ width: `${progress}%` }}
              />
            </div>
          </div>
        ) : (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-card p-3 ring-1 ring-foreground/10">
            <p className="text-sm text-muted-foreground">
              Couldn&apos;t load revision progress
            </p>
            <Button onClick={onStart} className="bg-brand-solid text-white hover:bg-brand-solid-hover">Start revision</Button>
          </div>
        )}
      </header>

      {revision && revision.taught === 0 ? (
        <div className="mt-6 rounded-xl bg-card p-4 ring-1 ring-foreground/10">
          <p className="text-sm font-medium">Finish a topic to start revising it.</p>
          <Link
            href={`/dashboard/projects/${projectId}`}
            className="mt-2 inline-flex text-sm font-medium text-brand underline focus-visible:ring-3 focus-visible:ring-ring focus-visible:outline-none"
          >
            Back to project roadmap
          </Link>
        </div>
      ) : revision ? (
        <>
          <Section
            title="Due now"
            topics={due}
            action={<Button onClick={onStart} className="bg-brand-solid text-white hover:bg-brand-solid-hover">Start revision</Button>}
            meta={(topic) => dueLabel(topic.due, now)}
          />
          {practiceCards.length > 0 && (
            <PracticeFlashcards key={projectId} projectId={projectId} cards={practiceCards} />
          )}
          <Section
            title="Learning"
            topics={learning}
            meta={(topic) => nextReviewLabel(topic.due)}
          />
          <Section
            title="Upcoming"
            topics={upcoming}
            meta={(topic) => nextReviewLabel(topic.due)}
          />
          <Section title="Solid" topics={solid} meta={(topic) => nextReviewLabel(topic.due)} />
        </>
      ) : null}
    </div>
  );
}
