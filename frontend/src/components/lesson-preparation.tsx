"use client";

import { useAuth } from "@clerk/nextjs";
import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { loadPreparation, type Preparation } from "@/lib/lessons";

export function LessonPreparation({
  projectId, topicId, section, onReady, onSkip, skipLabel,
}: {
  projectId: string;
  topicId: string;
  section: number;
  onReady: () => void;
  onSkip?: () => void;
  skipLabel?: string;
}) {
  const { getToken } = useAuth();
  const [content, setContent] = useState<Preparation | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    (async () => {
      try {
        const token = await getToken();
        if (signal.aborted) return;
        if (!token) throw new Error("Sign in to open this lesson");
        const lesson = await loadPreparation(token, projectId, topicId, section, signal);
        if (!signal.aborted) setContent(lesson);
      } catch {
        if (!signal.aborted) setFailed(true);
      }
    })();
    return () => controller.abort();
  }, [getToken, projectId, topicId, section, attempt]);

  return (
    <section className="grid gap-4 rounded-xl bg-card p-5 ring-1 ring-foreground/10" aria-live="polite">
      {content ? (
        <>
          <div>
            <h2 className="font-medium">The idea</h2>
            <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed">{content.explanation}</p>
          </div>
          <div>
            <h2 className="font-medium">Worked example</h2>
            <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed">{content.example}</p>
          </div>
        </>
      ) : (
        <p role="status" className="text-sm text-muted-foreground">
          {failed ? "Couldn’t load this example. Your progress is saved." : "Preparing a worked example…"}
        </p>
      )}
      <div className="sticky bottom-0 z-10 -mx-1 flex items-center justify-between gap-2 bg-background/95 px-1 py-2 backdrop-blur">
        {onSkip && <Button variant="ghost" size="sm" onClick={onSkip}>{skipLabel}</Button>}
        {content && <Button className="ml-auto" onClick={onReady}>I’m ready</Button>}
        {failed && (
          <Button className="ml-auto" onClick={() => { setFailed(false); setAttempt(attempt + 1); }}>
            Try again
          </Button>
        )}
      </div>
    </section>
  );
}
