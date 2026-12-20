"use client";

import { useAuth } from "@clerk/nextjs";
import { ArrowLeft } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useEffect, useState } from "react";

import { EpisodePlayer } from "@/components/lesson-player";
import { LiveBoardIntro } from "@/components/live-board-intro";
import { ProjectIllustration } from "@/components/project-illustration";
import type { SheetProject } from "@/components/lesson-topics-sheet";
import type { EpisodeResponse } from "@/lib/episode";
import {
  LessonHttpError,
  loadEpisode,
  loadReviewQueue,
  type LessonTopic,
  type ReviewTopic,
} from "@/lib/lessons";

const ReviewSession = dynamic(() => import("@/components/review-session").then((m) => m.ReviewSession));
const TutorBoard = dynamic(() => import("@/components/tutor-board").then((m) => m.TutorBoard));

/** Which lesson surface to show: loading, the episode player, or the live tutor. */
type View =
  | { kind: "loading" }
  | { kind: "tutor" }
  | { kind: "player"; initial?: EpisodeResponse };

/** The lesson surface, with an optional recall warm-up before it. */
export function LessonStage({
  projectId,
  topicId,
  topic,
  goal,
  reviewDue,
  prevHref,
  nextHref,
  prevTitle,
  nextTitle,
  topicIndex,
  topicTotal,
  projectSummary,
  projectList,
}: {
  projectId: string;
  topicId: string;
  topic: LessonTopic;
  goal?: string;
  /** How many topics are due, so the review queue is worth a fetch when above zero. */
  reviewDue: number;
  prevHref?: string;
  nextHref?: string;
  prevTitle?: string;
  nextTitle?: string;
  topicIndex?: number;
  topicTotal?: number;
  projectSummary?: SheetProject;
  projectList?: SheetProject[];
}) {
  const { getToken } = useAuth();
  // Latched at mount: a refresh mid-lesson must not swap the lesson for a warm-up.
  const [checkReviews] = useState(reviewDue > 0);
  const [warmup, setWarmup] = useState<ReviewTopic | "checking" | null>(
    checkReviews ? "checking" : null,
  );
  const [warmupDone, setWarmupDone] = useState(false);
  const [view, setView] = useState<View>({ kind: "loading" });

  useEffect(() => {
    let cancelled = false;
    (async () => {
      let next: View;
      try {
        const token = await getToken();
        if (!token) throw new Error("Sign in to load this lesson");
        next = { kind: "player", initial: await loadEpisode(token, projectId, topicId) };
      } catch (error) {
        // ponytail: anything but "no lesson yet" falls back to the live tutor, which has its own retry.
        next =
          error instanceof LessonHttpError && error.status === 404
            ? { kind: "player" }
            : { kind: "tutor" };
      }
      if (!cancelled) setView(next);
    })();
    return () => {
      cancelled = true;
    };
  }, [getToken, projectId, topicId]);

  useEffect(() => {
    if (!checkReviews) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    (async () => {
      try {
        const token = await getToken();
        if (!token) throw new Error("Sign in to load reviews");
        // A slow API must never hold the lesson back.
        const queue = await Promise.race([
          loadReviewQueue(token, projectId, 3),
          new Promise<never>((_, reject) => {
            timer = setTimeout(() => reject(new Error("Review queue timed out")), 3000);
          }),
        ]);
        const due = queue.topics.find((item) => item.topic_id !== topicId);
        if (!cancelled) setWarmup(due ?? null);
      } catch {
        if (!cancelled) setWarmup(null);
      } finally {
        clearTimeout(timer);
      }
    })();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [getToken, projectId, topicId, checkReviews]);

  const nav = { projectId, topicId, topic, prevHref, nextHref, prevTitle, nextTitle };
  if (view.kind === "loading") {
    return (
      <p role="status" className="px-4 pt-24 text-center text-xs text-muted-foreground">
        Loading your lesson.
      </p>
    );
  }

  if (!warmupDone && warmup === "checking") {
    return (
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-3 px-4 pt-24">
        <div className="h-4 w-24 animate-pulse rounded bg-muted" />
        <div className="h-7 w-2/3 animate-pulse rounded bg-muted" />
        <p role="status" className="text-xs text-muted-foreground">
          Checking for reviews.
        </p>
      </div>
    );
  }
  if (!warmupDone && warmup && warmup !== "checking") {
    return (
      <div className="flex h-full min-h-0 flex-col overflow-hidden">
        <div className="mx-auto w-full max-w-2xl px-4 pt-6">
          <Link
            href={`/dashboard/projects/${projectId}`}
            className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="size-4" aria-hidden />
            Back to project
          </Link>
        </div>
        <ReviewSession
          projectId={projectId}
          topics={[warmup]}
          onDone={() => setWarmupDone(true)}
          doneLabel="Start lesson"
          skipLabel="Skip warm-up"
          heading="Quick recall before today's lesson"
          intro="A topic you finished is due. Not a gate."
          showCount={false}
        />
      </div>
    );
  }

  if (view.kind === "tutor") {
    return (
      <LiveBoardIntro.Provider
        value={
          <ProjectIllustration
            projectId={projectId}
            topicId={topicId}
            className="size-48 max-h-full max-w-[70%] object-contain"
          />
        }
      >
        <TutorBoard {...nav} />
      </LiveBoardIntro.Provider>
    );
  }
  return (
    <EpisodePlayer
      {...nav}
      reviewDue={reviewDue}
      topicIndex={topicIndex}
      topicTotal={topicTotal}
      projectSummary={projectSummary}
      projectList={projectList}
      goal={goal ?? topic.title}
      initial={view.initial}
      onTutor={() => setView({ kind: "tutor" })}
    />
  );
}
