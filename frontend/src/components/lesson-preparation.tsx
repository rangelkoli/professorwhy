"use client";

import { useAuth } from "@clerk/nextjs";
import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { WhiteboardPanel } from "@/components/whiteboard";
import { loadPreparation, type Preparation } from "@/lib/lessons";
import { hasBeats } from "@/lib/scene";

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
  const [attempt, setAttempt] = useState(0);
  const requestKey = `${projectId}:${topicId}:${section}:${attempt}`;
  const [state, setState] = useState<{ key: string; content: Preparation | null; failed: boolean }>({
    key: "",
    content: null,
    failed: false,
  });
  const [whyByKey, setWhyByKey] = useState<{ key: string; text: string }>({ key: "", text: "" });
  const content = state.key === requestKey ? state.content : null;
  const failed = state.key === requestKey ? state.failed : false;
  const why = whyByKey.key === requestKey ? whyByKey.text : "";

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    (async () => {
      try {
        const token = await getToken();
        if (signal.aborted) return;
        if (!token) throw new Error("Sign in to open this lesson");
        const lesson = await loadPreparation(token, projectId, topicId, section, signal);
        if (!signal.aborted) setState({ key: requestKey, content: lesson, failed: false });
      } catch {
        if (!signal.aborted) setState({ key: requestKey, content: null, failed: true });
      }
    })();
    return () => controller.abort();
  }, [getToken, projectId, topicId, section, requestKey]);

  const candidate = content?.scene;
  const scene = candidate && hasBeats(candidate) && candidate.beats.length > 0 ? candidate : null;

  return (
    <section className="grid gap-4 rounded-xl bg-card p-5 ring-1 ring-foreground/10" aria-live="polite">
      {content ? (
        <>
          {scene ? (
            <>
              <WhiteboardPanel scene={scene} autoPlay />
              <details className="text-sm">
                <summary className="cursor-pointer font-medium">Read as text</summary>
                <div className="mt-2 grid gap-3">
                  <div>
                    <h2 className="font-medium">The idea</h2>
                    <p className="mt-1 whitespace-pre-wrap text-sm leading-relaxed">{content.explanation}</p>
                  </div>
                  <div>
                    <h2 className="font-medium">Worked example</h2>
                    <p className="mt-1 whitespace-pre-wrap text-sm leading-relaxed">{content.example}</p>
                  </div>
                </div>
              </details>
            </>
          ) : (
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
          )}
          {content.why && (
            <div>
              <h2 className="font-medium">Why it works</h2>
              <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed">{content.why}</p>
              <textarea
                value={why}
                onChange={(event) => setWhyByKey({ key: requestKey, text: event.target.value })}
                rows={3}
                aria-label="Your explanation of why the steps work"
                placeholder="Optional: explain why these steps work."
                className="mt-3 w-full resize-y rounded-lg border border-border bg-background p-3 text-sm"
              />
            </div>
          )}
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
          <Button className="ml-auto" onClick={() => setAttempt(attempt + 1)}>
            Try again
          </Button>
        )}
      </div>
    </section>
  );
}
