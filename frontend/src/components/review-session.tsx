"use client";

import { useAuth } from "@clerk/nextjs";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { LessonPreparation } from "@/components/lesson-preparation";
import { Button } from "@/components/ui/button";
import {
  ReviewSubmitError,
  submitReview,
  type Confidence,
  type ReviewSubmitResult,
  type ReviewTopic,
} from "@/lib/lessons";

const CONFIDENCE: { value: Confidence; label: string }[] = [
  { value: "guessing", label: "Guessing" },
  { value: "fairly_sure", label: "Fairly sure" },
  { value: "certain", label: "Certain" },
];

const LETTERS = "ABCD";

const RATING: Record<ReviewSubmitResult["rating"], string> = {
  again: "Again: this one comes back soon.",
  hard: "Hard: a shaky spot, so it returns a bit sooner.",
  good: "Good: it holds, so the gap grows.",
};

const IDEA_STATUS = { present: "Got it", missing: "Missing", contradicted: "Contradicted" } as const;

type Pick = { choice?: number; confidence?: Confidence };

function shuffled(length: number): number[] {
  const order = Array.from({ length }, (_, i) => i);
  for (let i = length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  return order;
}

type SubmitError = { text: string; reload: boolean; editRecall?: boolean };

function errorMessage(error: unknown, sentRecall: boolean): SubmitError {
  if (error instanceof ReviewSubmitError && error.status === 409) {
    return { text: "This review changed since you opened it. Reload to get the latest queue.", reload: true };
  }
  if (error instanceof ReviewSubmitError && error.status === 422) {
    return sentRecall
      ? { text: "Your recall answer is too long or invalid. Shorten it and try again.", reload: false, editRecall: true }
      : { text: "This review couldn't be accepted. Reload to get the latest queue.", reload: true };
  }
  if (error instanceof ReviewSubmitError && error.status === 502) {
    return { text: "Grading failed. Your answers are kept, so try again.", reload: false };
  }
  return { text: "Couldn't save this review. Your answers are kept, so try again.", reload: false };
}

function TopicReview({
  projectId,
  topic,
  last,
  onAdvance,
  doneLabel,
  skipLabel,
}: {
  projectId: string;
  topic: ReviewTopic;
  last: boolean;
  onAdvance: () => void;
  doneLabel: string;
  skipLabel: string;
}) {
  const { getToken } = useAuth();
  const router = useRouter();
  const [prepared, setPrepared] = useState(false);
  const [orders] = useState(() => topic.checks.map((check) => shuffled(check.options.length)));
  const [picks, setPicks] = useState<Pick[]>(() => topic.checks.map(() => ({})));
  const [recall, setRecall] = useState("");
  const [skipRecall, setSkipRecall] = useState(false);
  // Recall is its own first step; checks stay hidden until it is answered or skipped.
  const [inRecall, setInRecall] = useState(topic.recall !== null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<SubmitError | null>(null);
  const [result, setResult] = useState<ReviewSubmitResult | null>(null);
  const busy = useRef(false);
  const checksRef = useRef<HTMLDivElement>(null);
  const resultRef = useRef<HTMLDivElement>(null);

  const recallText = recall.trim();
  const sendRecall = topic.recall !== null && !skipRecall && recallText !== "";
  const ready = picks.every((pick) => pick.choice !== undefined && pick.confidence);
  const locked = saving || result !== null;
  const setPick = (index: number, patch: Pick) =>
    setPicks((prev) => prev.map((pick, i) => (i === index ? { ...pick, ...patch } : pick)));

  useEffect(() => {
    if (!inRecall && topic.recall) checksRef.current?.focus();
  }, [inRecall, topic.recall]);

  useEffect(() => {
    if (result) resultRef.current?.focus();
  }, [result]);

  async function submit() {
    if (busy.current || !ready || result) return;
    busy.current = true;
    setSaving(true);
    setError(null);
    try {
      const token = await getToken();
      if (!token) throw new Error("Sign in to save this review");
      const saved = await submitReview(token, projectId, topic.topic_id, {
        due: topic.due,
        recall: sendRecall && topic.recall ? { section: topic.recall.section, text: recallText } : null,
        // Map the shuffled position back to the stored answer index.
        checks: topic.checks.map((check, i) => ({
          section: check.section,
          question: check.index,
          choice: orders[i][picks[i].choice!],
          confidence: picks[i].confidence!,
        })),
      });
      setResult(saved);
      // Due counts live in server components; refresh so they reflect this review.
      router.refresh();
    } catch (caught) {
      setError(errorMessage(caught, sendRecall));
    } finally {
      busy.current = false;
      setSaving(false);
    }
  }

  if (topic.preparation_section != null && !prepared) {
    return (
      <LessonPreparation
        projectId={projectId}
        topicId={topic.topic_id}
        section={topic.preparation_section}
        onReady={() => setPrepared(true)}
        onSkip={onAdvance}
        skipLabel={skipLabel}
      />
    );
  }

  const rightCount = result ? result.checks.filter((item) => item.correct).length : 0;

  return (
    <section aria-label={topic.title} className="grid gap-4 pb-6">
      <p className="text-xs text-muted-foreground">{topic.title}</p>

      {topic.recall && inRecall && !result && (
        <div className="rounded-xl bg-card p-4 ring-1 ring-foreground/10">
          <p className="text-xs font-medium text-muted-foreground">Recall</p>
          <label htmlFor={`recall-${topic.topic_id}`} className="mt-1 block font-medium text-pretty">
            {topic.recall.prompt}
          </label>
          <textarea
            id={`recall-${topic.topic_id}`}
            value={recall}
            rows={5}
            maxLength={5000}
            onChange={(event) => setRecall(event.target.value)}
            placeholder="In your own words, without opening the lesson."
            className="mt-3 w-full resize-y rounded-lg border border-border bg-background px-3 py-2 text-sm focus-visible:ring-3 focus-visible:ring-ring focus-visible:outline-none"
          />
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setSkipRecall(true);
                setInRecall(false);
              }}
            >
              Skip recall
            </Button>
            <Button
              disabled={!recallText}
              onClick={() => {
                setSkipRecall(false);
                setInRecall(false);
              }}
            >
              Continue to questions
            </Button>
          </div>
        </div>
      )}

      {(!inRecall || result) && (
        <div ref={checksRef} tabIndex={-1} className="grid gap-4 focus:outline-none">
          {topic.recall && !result && (
            <p className="text-sm text-muted-foreground">
              {skipRecall ? "Recall skipped." : "Recall saved."}{" "}
              <button
                type="button"
                className="underline"
                onClick={() => {
                  setSkipRecall(false);
                  setInRecall(true);
                }}
              >
                {skipRecall ? "Write it instead" : "Edit recall"}
              </button>
            </p>
          )}

          {topic.checks.map((check, c) => {
            const pick = picks[c];
            const correct = result?.checks[c]?.correct;
            const order = orders[c];
            const answerAt = order.indexOf(check.answer);
            return (
              <div key={`${check.section}:${check.index}`} className="rounded-xl bg-card p-4 ring-1 ring-foreground/10">
                <p id={`check-${topic.topic_id}-${c}`} className="font-medium text-pretty">
                  {check.question}
                </p>
                <div role="group" aria-labelledby={`check-${topic.topic_id}-${c}`} className="mt-3 grid gap-2">
                  {order.map((stored, o) => {
                    const answered = result !== null;
                    const right = answered && o === answerAt;
                    const mine = answered && o === pick.choice;
                    const wrong = mine && !correct;
                    const tone = right
                      ? "border-emerald-600 text-emerald-700"
                      : wrong
                        ? "border-destructive text-destructive"
                        : !answered && o === pick.choice
                          ? "border-foreground"
                          : "border-border";
                    return (
                      <button
                        key={stored}
                        type="button"
                        disabled={locked}
                        aria-pressed={o === pick.choice}
                        onClick={() => setPick(c, { choice: o })}
                        className={`flex items-start gap-3 rounded-lg border px-3 py-2 text-left text-sm transition-colors disabled:cursor-default ${tone} ${
                          answered && !right && !wrong ? "opacity-50" : ""
                        }`}
                      >
                        <span className="font-mono text-xs text-muted-foreground">{LETTERS[o]}</span>
                        <span className="flex-1">{check.options[stored]}</span>
                        {answered && (right || mine) && (
                          <span className="shrink-0 text-xs font-medium">
                            {right ? "Correct answer" : "Your answer"}
                            {right && mine ? " (yours)" : ""}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
                {!result && (
                  <div role="group" aria-label="How sure are you?" className="mt-3 flex flex-wrap gap-1.5">
                    {CONFIDENCE.map(({ value, label }) => (
                      <button
                        key={value}
                        type="button"
                        aria-pressed={pick.confidence === value}
                        disabled={locked}
                        onClick={() => setPick(c, { confidence: value })}
                        className={`rounded-full border px-2.5 py-1 text-xs transition-colors ${
                          pick.confidence === value
                            ? "border-foreground bg-foreground text-background"
                            : "border-border text-muted-foreground hover:text-foreground"
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                )}
                {result && (
                  <p className="mt-3 text-sm text-muted-foreground">
                    <strong className={correct ? "text-emerald-700" : "text-destructive"}>
                      {correct ? "Right." : "Not quite."}
                    </strong>{" "}
                    {check.explanation}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      )}

      <div aria-live="polite">
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error.text}{" "}
            {error.editRecall && (
              <button
                type="button"
                className="underline"
                onClick={() => {
                  setError(null);
                  setInRecall(true);
                }}
              >
                Edit recall
              </button>
            )}
          </p>
        )}
        {result && (
          <div
            ref={resultRef}
            tabIndex={-1}
            className="rounded-xl bg-card p-4 ring-1 ring-foreground/10 focus-visible:ring-3 focus-visible:ring-ring focus-visible:outline-none"
          >
            <p className="text-sm font-medium">
              {rightCount} of {result.checks.length} right
            </p>
            <ul className="sr-only">
              {topic.checks.map((check, c) => (
                <li key={`${check.section}:${check.index}`}>
                  Question {c + 1}: {result.checks[c]?.correct ? "Right." : "Not quite."}
                </li>
              ))}
            </ul>
            {result.recall && (
              <div className="mt-3 mb-3">
                <p className="text-xs font-medium text-muted-foreground">Your recall</p>
                <ul className="mt-1 grid gap-1 text-sm">
                  {result.recall.ideas.map((item) => (
                    <li key={item.idea}>
                      <strong
                        className={item.status === "present" ? "text-emerald-700" : "text-destructive"}
                      >
                        {IDEA_STATUS[item.status]}:
                      </strong>{" "}
                      {item.idea}
                    </li>
                  ))}
                </ul>
                {result.recall.followUp && (
                  <p className="mt-2 text-sm text-muted-foreground">{result.recall.followUp}</p>
                )}
              </div>
            )}
            <p className="mt-1 text-sm font-medium">{RATING[result.rating]}</p>
            <p className="mt-1 text-sm text-muted-foreground">
              Next review {new Date(result.next_due).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}.
            </p>
          </div>
        )}
      </div>

      <div className="sticky bottom-0 z-10 flex items-center justify-between gap-3 bg-background/95 py-2 backdrop-blur">
        {result ? (
          <span />
        ) : (
          <Button variant="ghost" size="sm" disabled={saving} onClick={onAdvance}>
            {skipLabel}
          </Button>
        )}
        {result ? (
          <Button onClick={onAdvance}>{last ? doneLabel : "Next topic"}</Button>
        ) : error?.reload ? (
          <Button onClick={() => window.location.reload()}>Reload</Button>
        ) : inRecall ? null : (
          <Button disabled={!ready || saving} onClick={submit}>
            {saving ? "Saving…" : error ? "Retry" : "Submit"}
          </Button>
        )}
      </div>
    </section>
  );
}

/** Due topics reviewed one at a time: free recall first, then checks, then feedback. Skippable, never a gate. */
export function ReviewSession({
  projectId,
  topics,
  onDone,
  doneLabel = "Done",
  skipLabel = "Skip topic",
  heading = "Quick review",
  intro = "Recall first, then a few questions. Not a gate.",
  showCount = true,
}: {
  projectId: string;
  topics: ReviewTopic[];
  onDone: () => void;
  doneLabel?: string;
  skipLabel?: string;
  heading?: string;
  intro?: string;
  showCount?: boolean;
}) {
  const [index, setIndex] = useState(0);
  const topic = topics[index];
  if (!topic) return null;
  const last = index === topics.length - 1;

  return (
    <div className="mx-auto flex min-h-0 w-full max-w-2xl flex-1 flex-col overflow-y-auto px-4 pt-10 pb-0">
      {showCount && (
        <p className="text-xs font-medium text-[#5B3FD0]">
          Review {index + 1} of {topics.length}
        </p>
      )}
      <h1 className="mt-1 font-marker text-2xl leading-snug">{heading}</h1>
      <p className="mt-2 mb-6 text-sm text-muted-foreground">{topic.preparation_section != null ? `Review ${topic.title} with a worked example before you practice.` : intro}</p>
      <TopicReview
        key={topic.topic_id}
        projectId={projectId}
        topic={topic}
        last={last}
        onAdvance={last ? onDone : () => setIndex(index + 1)}
        doneLabel={doneLabel}
        skipLabel={skipLabel}
      />
    </div>
  );
}
