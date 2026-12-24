"use client";

import Link from "next/link";
import { useCallback, useSyncExternalStore } from "react";

import { PracticeFlashcards } from "@/components/practice-flashcards";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Empty, EmptyContent, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Progress } from "@/components/ui/progress";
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
  learning: "bg-brand/10 text-brand",
  solid: "bg-success/10 text-success",
  fading: "bg-muted text-foreground",
  lapsed: "bg-destructive/10 text-destructive",
};

// ponytail: UTC keeps server and client markup identical; swap if local-date labels matter.
const dateFormatter = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});

function strengthTone(strength: number): string {
  if (strength >= 70) return "*:data-[slot=progress-indicator]:bg-success";
  if (strength >= 40) return "";
  return "*:data-[slot=progress-indicator]:bg-destructive";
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
    <Progress
      value={value}
      aria-label={`${topic.title} strength`}
      className={`h-1.5 ${strengthTone(value)}`}
    />
  );
}

function RevisionRow({ topic, meta }: { topic: RevisionTopic; meta: string }) {
  return (
    <li>
      <Card size="sm" className="gap-2 rounded-2xl px-3">
        <div className="flex items-start justify-between gap-3">
          <p className="font-medium text-pretty">{topic.title}</p>
          <Badge className={STATE_TONE[topic.state]}>{STATE_LABEL[topic.state]}</Badge>
        </div>
        <p className="text-muted-foreground">{meta}</p>
        <StrengthBar topic={topic} />
      </Card>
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
    <section className="mt-8">
      <div className="mb-2 flex items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">
          {title} <span className="font-normal text-muted-foreground tabular-nums">· {topics.length}</span>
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
        <h1 className="text-3xl font-semibold tracking-tight">Revision</h1>
        <p className="mt-1 text-sm text-muted-foreground">{projectTitle}</p>

        {revision ? (
          <div className="mt-4">
            <p className="text-sm">
              <span className="font-medium tabular-nums">{revision.solid}</span> revised ·{" "}
              <span className="tabular-nums">{revision.left}</span> left
            </p>
            <Progress
              value={progress}
              aria-label="Revision progress"
              className="mt-2 h-2 *:data-[slot=progress-indicator]:bg-success"
            />
          </div>
        ) : (
          <Card className="mt-4 flex-row flex-wrap items-center justify-between gap-3 rounded-2xl px-4">
            <p className="text-sm text-muted-foreground">
              Couldn&apos;t load revision progress
            </p>
            <Button onClick={onStart} className="h-10 px-4">Start revision</Button>
          </Card>
        )}
      </header>

      {revision && revision.taught === 0 ? (
        <Empty className="mt-6 rounded-2xl bg-card py-12 ring-1 ring-foreground/10">
          <EmptyHeader>
            <EmptyTitle className="text-lg font-semibold">Finish a topic to start revising it.</EmptyTitle>
          </EmptyHeader>
          <EmptyContent>
            <Button asChild className="h-10 px-4">
              <Link href={`/dashboard/projects/${projectId}`}>Back to project roadmap</Link>
            </Button>
          </EmptyContent>
        </Empty>
      ) : revision ? (
        <>
          <Section
            title="Due now"
            topics={due}
            action={<Button onClick={onStart} className="h-10 px-4">Start revision</Button>}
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
