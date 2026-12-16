"use client";

import { useAuth } from "@clerk/nextjs";
import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { ReviewSession } from "@/components/review-session";
import { Button } from "@/components/ui/button";
import { loadReviewQueue, type ReviewTopic } from "@/lib/lessons";

export default function ReviewPage() {
  const { id } = useParams<{ id: string }>();
  const { getToken } = useAuth();
  const router = useRouter();
  const [topics, setTopics] = useState<ReviewTopic[] | "loading" | "error">("loading");
  const [attempt, setAttempt] = useState(0);
  const home = `/dashboard/projects/${id}`;

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const token = await getToken();
        if (!token) throw new Error("Sign in to load reviews");
        const queue = await loadReviewQueue(token, id, 3);
        if (!cancelled) setTopics(queue.topics);
      } catch {
        if (!cancelled) setTopics("error");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [getToken, id, attempt]);

  // ReviewSession brings its own max-width and padding, so only the other states are wrapped here.
  const notice = "mx-auto w-full max-w-2xl px-4 py-10";

  return (
    <div className="w-full">
      <div className="mx-auto w-full max-w-2xl px-4 pt-6">
        <Link
          href={home}
          className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="size-4" aria-hidden />
          Back to project
        </Link>
      </div>
      {topics === "loading" ? (
        <div className={`${notice} flex flex-col gap-3`}>
          <div className="h-4 w-24 animate-pulse rounded bg-muted" />
          <div className="h-7 w-2/3 animate-pulse rounded bg-muted" />
          <p role="status" className="text-xs text-muted-foreground">
            Loading your review.
          </p>
        </div>
      ) : topics === "error" ? (
        <div className={notice}>
          <p role="alert" className="text-sm text-destructive">
            Couldn&apos;t load your review.
          </p>
          <Button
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
          <p className="font-marker text-2xl">Nothing due right now</p>
          <Link href={home} className="mt-3 inline-block text-sm text-[#5B3FD0] underline">
            Back to project
          </Link>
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
