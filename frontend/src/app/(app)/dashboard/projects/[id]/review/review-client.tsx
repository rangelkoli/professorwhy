"use client";

import { useAuth } from "@clerk/nextjs";
import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";

import { ReviewSession } from "@/components/review-session";
import { RevisionFeed } from "@/components/revision-feed";
import { Button } from "@/components/ui/button";
import { loadReviewQueue, ReviewQueueError, type ReviewTopic } from "@/lib/lessons";
import type { RevisionSummary } from "@/lib/revision";

type QueueState = ReviewTopic[] | "loading" | "error" | "not-found";

export function ReviewClient({
  id,
  projectTitle,
  revision,
  initialNow,
}: {
  id: string;
  projectTitle: string;
  revision: RevisionSummary | null;
  initialNow?: string;
}) {
  const { getToken } = useAuth();
  const router = useRouter();
  const searchParams = useSearchParams();
  const fromTopic = searchParams.get("topic");
  const [started, setStarted] = useState(false);
  const [topics, setTopics] = useState<QueueState>("loading");
  const [attempt, setAttempt] = useState(0);
  const home = `/dashboard/projects/${id}${fromTopic ? `?topic=${encodeURIComponent(fromTopic)}` : ""}`;

  useEffect(() => {
    if (!started) return;
    let cancelled = false;
    (async () => {
      if (!/^\d+$/.test(id)) {
        if (!cancelled) setTopics("not-found");
        return;
      }
      try {
        const token = await getToken();
        if (!token) throw new Error("Sign in to load reviews");
        const queue = await loadReviewQueue(token, id, 3);
        if (!cancelled) setTopics(queue.topics);
      } catch (err) {
        if (!cancelled) setTopics(err instanceof ReviewQueueError && err.status === 404 ? "not-found" : "error");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [attempt, getToken, id, started]);

  function startRevision() {
    setTopics("loading");
    setAttempt((n) => n + 1);
    setStarted(true);
  }

  function backToRevision() {
    setStarted(false);
    setTopics("loading");
    router.refresh();
  }

  // ReviewSession brings its own max-width and padding, so only the other states are wrapped here.
  const notice = "mx-auto w-full max-w-2xl px-4 py-10";
  const inSession = started && Array.isArray(topics) && topics.length > 0;

  return (
    <div data-project-canvas className="flex min-h-0 w-full flex-1 flex-col">
      {!(started && topics === "not-found") && (
        <div className={`mx-auto flex w-full flex-wrap items-center gap-4 px-4 pt-6 ${inSession ? "max-w-3xl" : "max-w-2xl"}`}>
          <Link
            href={home}
            className="inline-flex items-center gap-1.5 rounded-sm text-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring focus-visible:outline-none"
          >
            <ArrowLeft className="size-4" aria-hidden />
            Back to project
          </Link>
          {started && (
            <button
              type="button"
              onClick={backToRevision}
              className="inline-flex items-center gap-1.5 rounded-sm text-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring focus-visible:outline-none"
            >
              <ArrowLeft className="size-4" aria-hidden />
              Back to revision
            </button>
          )}
        </div>
      )}
      {!started ? (
        <RevisionFeed
          projectId={id}
          projectTitle={projectTitle}
          revision={revision}
          onStart={startRevision}
          initialNow={initialNow}
        />
      ) : topics === "loading" ? (
        <div className={`${notice} flex flex-col gap-3`}>
          <div className="h-4 w-24 animate-pulse rounded bg-muted" />
          <div className="h-7 w-2/3 animate-pulse rounded bg-muted" />
          <p role="status" className="text-xs text-muted-foreground">
            Loading your review.
          </p>
        </div>
      ) : topics === "not-found" ? (
        <div className={notice}>
          <h1 className="font-marker text-2xl">Project not found</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            This project may have been deleted. Pick another from your dashboard.
          </p>
          <Link
            href="/dashboard"
            className="mt-3 inline-flex rounded-sm text-sm font-medium text-brand underline underline-offset-2 focus-visible:ring-3 focus-visible:ring-ring focus-visible:outline-none"
          >
            Back to dashboard
          </Link>
        </div>
      ) : topics === "error" ? (
        <div className={notice}>
          <p role="alert" className="text-sm text-destructive">
            Couldn&apos;t load your review.
          </p>
          <Button
            variant="outline"
            size="sm"
            className="mt-3"
            onClick={() => {
              setTopics("loading");
              setAttempt((n) => n + 1);
            }}
          >
            Reload
          </Button>
        </div>
      ) : topics.length === 0 ? (
        <div className={notice}>
          <h1 className="font-marker text-2xl">Nothing due right now</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            You&apos;re all caught up. Come back when a topic is due for revision.
          </p>
        </div>
      ) : (
        <ReviewSession
          projectId={id}
          topics={topics}
          heading="Revision"
          intro="Explain each topic from memory, then answer a few questions."
          doneLabel="Back to project"
          onDone={() => router.push(home)}
        />
      )}
    </div>
  );
}
