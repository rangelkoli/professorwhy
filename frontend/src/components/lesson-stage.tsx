"use client";

import { useAuth } from "@clerk/nextjs";
import { useCallback, useEffect, useRef, useState } from "react";

import { LessonView, type Ask, type AskContext, type Selection } from "@/components/lesson";
import { ProjectChat } from "@/components/project-chat";
import { ReviewSession } from "@/components/review-session";
import {
  askLessonStream,
  loadReviewQueue,
  type Lesson,
  type LessonTopic,
  type ReviewTopic,
} from "@/lib/lessons";
import type { Depth } from "@/lib/probe";

/** The whiteboard and its composer, sharing what is picked and what has been asked. */
export function LessonStage({
  projectId,
  topicId,
  goal,
  topic,
  lesson,
  depth = "standard",
  reviewDue,
  nextHref,
}: {
  projectId: string;
  topicId: string;
  goal: string;
  topic: LessonTopic;
  lesson?: Lesson;
  depth?: Depth;
  /** Whether a topic other than this one is due, so the review queue is worth a fetch. */
  reviewDue: boolean;
  nextHref?: string;
}) {
  const { getToken } = useAuth();
  const [selection, setSelection] = useState<Selection | null>(null);
  const [asks, setAsks] = useState<Ask[]>([]);
  // Latched at mount: a refresh mid-lesson must not swap the lesson for a warm-up.
  const [checkReviews] = useState(reviewDue);
  const [warmup, setWarmup] = useState<ReviewTopic | "checking" | null>(
    checkReviews ? "checking" : null,
  );
  const [warmupDone, setWarmupDone] = useState(false);
  const next = useRef(0);
  const section = useRef(0);
  const context = useRef<AskContext>({ card: "instruction" });
  const running = useRef(new Set<AbortController>());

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

  const onSectionChange = useCallback((index: number) => {
    if (section.current === index) return;
    section.current = index;
    setSelection(null);
  }, []);

  const onContextChange = useCallback((next: AskContext) => {
    context.current = next;
  }, []);

  useEffect(() => {
    const controllers = running.current;
    return () => {
      for (const controller of controllers) controller.abort();
    };
  }, []);

  const stream = useCallback(
    async (item: Ask) => {
      const controller = new AbortController();
      running.current.add(controller);
      const update = (change: (ask: Ask) => Ask) =>
        setAsks((prev) => prev.map((ask) => (ask.id === item.id ? change(ask) : ask)));

      try {
        const token = await getToken();
        if (!token) throw new Error("Sign in to ask a question");
        await askLessonStream(
          token,
          {
            project_id: projectId,
            topic_id: topicId,
            question: item.question,
            card: item.card,
            explain: item.explain,
            section: item.section,
            prose: item.prose,
          },
          {
            onDelta: (text) => update((ask) => ({ ...ask, answer: ask.answer + text })),
            onDone: () => update((ask) => ({ ...ask, done: true })),
            onError: (message) => update((ask) => ({ ...ask, done: true, error: message })),
          },
          controller.signal,
        );
      } catch (error) {
        update((ask) => ({
          ...ask,
          done: true,
          error: error instanceof Error ? error.message : "Request failed",
        }));
      } finally {
        running.current.delete(controller);
      }
    },
    [getToken, projectId, topicId],
  );

  const ask = useCallback(
    (question: string) => {
      const id = ++next.current;
      const item: Ask = {
        id,
        question,
        answer: "",
        done: false,
        section: section.current,
        card: context.current.card,
        explain: false,
        prose: context.current.prose,
      };
      setAsks((prev) => [...prev, item]);
      void stream(item);
    },
    [stream],
  );

  const explain = useCallback(
    (target: Ask) => {
      const item: Ask = { ...target, answer: "", done: false, error: undefined, explain: true };
      setAsks((prev) => prev.map((ask) => (ask.id === target.id ? item : ask)));
      void stream(item);
    },
    [stream],
  );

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
      <ReviewSession
        projectId={projectId}
        topics={[warmup]}
        onDone={() => setWarmupDone(true)}
        doneLabel="Start lesson"
        skipLabel="Skip warm-up"
        heading="Quick recall before today's lesson"
        intro="A topic you finished is due. Not a gate."
      />
    );
  }

  return (
    <>
      <LessonView
        projectId={projectId}
        topicId={topicId}
        goal={goal}
        topic={topic}
        lesson={lesson}
        depth={depth}
        nextHref={nextHref}
        selection={selection}
        onSelect={setSelection}
        onAsk={ask}
        onExplain={explain}
        onSectionChange={onSectionChange}
        onContextChange={onContextChange}
        asks={asks}
      />
      <ProjectChat onAsk={ask} askingAbout={selection?.part ?? null} />
    </>
  );
}
