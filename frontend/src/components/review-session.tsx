"use client";

import { useAuth } from "@clerk/nextjs";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type RefObject } from "react";

import { LessonPreparation } from "@/components/lesson-preparation";
import { ProjectIllustration } from "@/components/project-illustration";
import { Button } from "@/components/ui/button";
import { WhiteboardPanel } from "@/components/whiteboard";
import { promptScene } from "@/lib/scene";
import {
  ReviewSubmitError,
  submitReview,
  type Confidence,
  type ReviewQuestion,
  type ReviewRecall,
  type ReviewSubmitResult,
  type ReviewTopic,
} from "@/lib/lessons";
import { calibrationSummary, interleaveByTopic } from "@/lib/review";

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

export type Pick = { choice?: number; confidence?: Confidence };

export function shuffled(length: number): number[] {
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

function RecallCard({
  topicId,
  title,
  recall,
  value,
  onChange,
  onSkip,
  onContinue,
}: {
  topicId: string;
  title: string;
  recall: ReviewRecall;
  value: string;
  onChange: (value: string) => void;
  onSkip: () => void;
  onContinue: () => void;
}) {
  return (
    <>
      <WhiteboardPanel scene={promptScene(title, "From memory")} preview title={title} />
      <div className="rounded-xl bg-card p-4 ring-1 ring-foreground/10">
        <p className="text-xs font-medium text-muted-foreground">Recall</p>
        <label htmlFor={`recall-${topicId}`} className="mt-1 block font-medium text-pretty">
          {recall.prompt}
        </label>
        <textarea
          id={`recall-${topicId}`}
          value={value}
          rows={5}
          maxLength={5000}
          onChange={(event) => onChange(event.target.value)}
          placeholder="In your own words, without opening the lesson."
          className="mt-3 w-full resize-y rounded-lg border border-border bg-background px-3 py-2 text-sm focus-visible:ring-3 focus-visible:ring-ring focus-visible:outline-none"
        />
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <Button variant="ghost" size="sm" onClick={onSkip}>
            Skip recall
          </Button>
          <Button disabled={!value.trim()} onClick={onContinue}>
            Continue to questions
          </Button>
        </div>
      </div>
    </>
  );
}

export function CheckCard({
  topicId,
  checkIndex,
  check,
  topicTitle,
  pick,
  order,
  answered,
  correct,
  locked,
  onPick,
}: {
  topicId: string;
  checkIndex: number;
  check: ReviewQuestion;
  topicTitle?: string;
  pick: Pick;
  order: number[];
  answered: boolean;
  correct: boolean | undefined;
  locked: boolean;
  onPick: (patch: Pick) => void;
}) {
  const questionId = `check-${topicId}-${checkIndex}`;
  const answerAt = order.indexOf(check.answer);
  return (
    <div className="rounded-xl bg-card p-4 ring-1 ring-foreground/10">
      {topicTitle && <p className="mb-1 text-xs font-medium text-muted-foreground">{topicTitle}</p>}
      <p id={questionId} className="font-medium text-pretty">
        {topicTitle && <span className="sr-only">{topicTitle}: </span>}
        {check.question}
      </p>
      <div role="group" aria-labelledby={questionId} className="mt-3 grid gap-2">
        {order.map((stored, o) => {
          const right = answered && o === answerAt;
          const mine = answered && o === pick.choice;
          const wrong = mine && !correct;
          const tone = right
            ? "border-emerald-600 text-emerald-700 dark:text-emerald-400"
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
              onClick={() => onPick({ choice: o })}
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
      {!answered && (
        <div role="group" aria-label="How sure are you?" className="mt-3 flex flex-wrap gap-1.5">
          {CONFIDENCE.map(({ value, label }) => (
            <button
              key={value}
              type="button"
              aria-pressed={pick.confidence === value}
              disabled={locked}
              onClick={() => onPick({ confidence: value })}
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
      {answered && check.scene && (
        <WhiteboardPanel scene={check.scene} preview title={topicTitle} className="mt-3" />
      )}
      {answered && (
        <p className="mt-3 text-sm text-muted-foreground">
          <strong className={correct ? "text-emerald-700 dark:text-emerald-400" : "text-destructive"}>
            {correct ? "Right." : "Not quite."}
          </strong>{" "}
          {check.explanation}
        </p>
      )}
    </div>
  );
}

function ResultCard({
  topic,
  result,
  resultRef,
}: {
  topic: ReviewTopic;
  result: ReviewSubmitResult;
  resultRef?: RefObject<HTMLDivElement | null>;
}) {
  const rightCount = result.checks.filter((item) => item.correct).length;
  return (
    <div
      ref={resultRef}
      tabIndex={-1}
      className="rounded-xl bg-card p-4 ring-1 ring-foreground/10 focus-visible:ring-3 focus-visible:ring-ring focus-visible:outline-none"
    >
      {topic.scene && <WhiteboardPanel scene={topic.scene} preview title={topic.title} className="mb-3" />}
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
                <strong className={item.status === "present" ? "text-emerald-700 dark:text-emerald-400" : "text-destructive"}>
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
  );
}

function CalibrationNote({
  picks,
  results,
  className,
}: {
  picks: Pick[];
  results: { correct: boolean }[];
  className?: string;
}) {
  const summary = calibrationSummary(picks, results);
  if (summary.confidentWrong === 0 && summary.guessingRight === 0) return null;
  return (
    <div className={`rounded-xl bg-card p-4 ring-1 ring-foreground/10${className ? ` ${className}` : ""}`}>
      <p className="text-xs font-medium text-muted-foreground">Calibration</p>
      {summary.confidentWrong > 0 && (
        <p className="mt-1 text-sm">
          {summary.confidentWrong} confident and wrong. A confident miss is a misconception worth fixing.
        </p>
      )}
      {summary.guessingRight > 0 && (
        <p className="mt-1 text-sm">
          {summary.guessingRight} guessing and right. A lucky guess still needs practice.
        </p>
      )}
    </div>
  );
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
  const [stage, setStage] = useState<"recall" | "quiz" | "feedback" | "result">(
    topic.recall !== null && topic.checks.length > 0 ? "recall" : "quiz",
  );
  const [step, setStep] = useState(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<SubmitError | null>(null);
  const [result, setResult] = useState<ReviewSubmitResult | null>(null);
  const busy = useRef(false);
  const questionRef = useRef<HTMLDivElement>(null);
  const resultRef = useRef<HTMLDivElement>(null);

  const recallText = recall.trim();
  const sendRecall = topic.recall !== null && !skipRecall && recallText !== "";
  const ready = picks.every((pick) => pick.choice !== undefined && pick.confidence);
  const locked = saving || result !== null;
  const total = topic.checks.length;
  const current = topic.checks[step];
  const currentPick = picks[step] ?? {};
  const currentAnswered = currentPick.choice !== undefined && Boolean(currentPick.confidence);
  const lastQuestion = step === total - 1;
  const setPick = (index: number, patch: Pick) =>
    setPicks((prev) => prev.map((pick, i) => (i === index ? { ...pick, ...patch } : pick)));

  useEffect(() => {
    if (stage === "quiz" || stage === "feedback") questionRef.current?.focus();
  }, [stage, step]);

  useEffect(() => {
    if (stage === "result") resultRef.current?.focus();
  }, [stage]);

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
      setStep(0);
      setStage(total > 0 ? "feedback" : "result");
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

  return (
    <section aria-label={topic.title} className="grid gap-4 pb-6">
      <p className="text-xs text-muted-foreground">{topic.title}</p>

      {topic.recall && stage === "recall" && (
        <RecallCard
          topicId={topic.topic_id}
          title={topic.title}
          recall={topic.recall}
          value={recall}
          onChange={setRecall}
          onSkip={() => {
            setSkipRecall(true);
            setStage("quiz");
          }}
          onContinue={() => {
            setSkipRecall(false);
            setStage("quiz");
          }}
        />
      )}

      {stage !== "recall" && (
        <div ref={questionRef} tabIndex={-1} className="grid gap-4 focus:outline-none">
          {topic.recall && stage === "quiz" && (
            <p className="text-sm text-muted-foreground">
              {skipRecall ? "Recall skipped." : "Recall saved."}{" "}
              <button
                type="button"
                className="rounded-sm underline underline-offset-2 hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring focus-visible:outline-none"
                onClick={() => {
                  setSkipRecall(false);
                  setStage("recall");
                }}
              >
                {skipRecall ? "Write it instead" : "Edit recall"}
              </button>
            </p>
          )}

          {(stage === "quiz" || stage === "feedback") && current && (
            <>
              <p className="text-xs font-medium text-muted-foreground">
                Question {step + 1} of {total}
              </p>
              <CheckCard
                key={`${current.section}:${current.index}`}
                topicId={topic.topic_id}
                checkIndex={step}
                check={current}
                pick={currentPick}
                order={orders[step]}
                answered={stage === "feedback"}
                correct={stage === "feedback" ? result?.checks[step]?.correct : undefined}
                locked={locked}
                onPick={(patch) => setPick(step, patch)}
              />
              {stage === "feedback" && (
                <ProjectIllustration
                  projectId={projectId}
                  topicId={topic.topic_id}
                  className="mx-auto h-auto w-full max-w-48 sm:max-w-56"
                />
              )}
            </>
          )}

          {stage === "quiz" && total === 0 && (
            <p className="text-sm text-muted-foreground">This topic has no review questions yet.</p>
          )}

          {stage === "result" && result && (
            <>
              <ResultCard topic={topic} result={result} resultRef={resultRef} />
              <CalibrationNote picks={picks} results={result.checks} className="mt-4" />
            </>
          )}
        </div>
      )}

      <div aria-live="polite">
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error.text}{" "}
            {error.editRecall && (
              <button
                type="button"
                className="rounded-sm underline underline-offset-2 hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring focus-visible:outline-none"
                onClick={() => {
                  setError(null);
                  setStage("recall");
                }}
              >
                Edit recall
              </button>
            )}
          </p>
        )}
      </div>

      <div className="sticky bottom-0 z-10 flex items-center justify-between gap-3 bg-background/95 py-2 backdrop-blur">
        {stage === "result" ? (
          <>
            <span />
            <Button onClick={onAdvance}>{last ? doneLabel : "Next topic"}</Button>
          </>
        ) : (
          <>
            <div className="flex items-center gap-2">
              {stage !== "feedback" && (
                <Button variant="ghost" size="sm" disabled={saving} onClick={onAdvance}>
                  {skipLabel}
                </Button>
              )}
              {(stage === "feedback" || stage === "quiz") && step > 0 && (
                <Button variant="ghost" size="sm" disabled={saving} onClick={() => setStep(step - 1)}>
                  Back
                </Button>
              )}
            </div>
            {stage === "quiz" ? (
              total === 0 ? (
                <Button onClick={onAdvance}>{last ? doneLabel : "Next topic"}</Button>
              ) : lastQuestion ? (
                error?.reload ? (
                  <Button onClick={() => window.location.reload()}>Reload</Button>
                ) : (
                  <Button disabled={!ready || saving} onClick={submit}>
                    {saving ? "Saving…" : error ? "Retry" : "Submit"}
                  </Button>
                )
              ) : (
                <Button disabled={!currentAnswered || saving} onClick={() => setStep(step + 1)}>
                  Next
                </Button>
              )
            ) : stage === "feedback" ? (
              lastQuestion ? (
                <Button onClick={() => setStage("result")}>See results</Button>
              ) : (
                <Button onClick={() => setStep(step + 1)}>Next</Button>
              )
            ) : null}
          </>
        )}
      </div>
    </section>
  );
}

type MultiError = SubmitError & { topicId?: string };

function MultiTopicReview({
  projectId,
  topics,
  onDone,
  doneLabel,
  skipLabel,
}: {
  projectId: string;
  topics: ReviewTopic[];
  onDone: () => void;
  doneLabel: string;
  skipLabel: string;
}) {
  const { getToken } = useAuth();
  const router = useRouter();
  const setupTopics = topics.filter(
    (topic) => topic.checks.length > 0 && (topic.preparation_section != null || topic.recall !== null),
  );
  const [phase, setPhase] = useState<"setup" | "checks" | "results">(
    setupTopics.length > 0 ? "setup" : "checks",
  );
  const [setupIndex, setSetupIndex] = useState(0);
  const [prepared, setPrepared] = useState<Record<string, boolean>>({});
  const [skipped, setSkipped] = useState<Record<string, boolean>>({});
  const [recallText, setRecallText] = useState<Record<string, string>>({});
  const [skipRecall, setSkipRecall] = useState<Record<string, boolean>>({});
  const [editingRecall, setEditingRecall] = useState<string | null>(null);
  const [orders] = useState(() =>
    Object.fromEntries(
      topics.map((topic) => [topic.topic_id, topic.checks.map((check) => shuffled(check.options.length))]),
    ),
  );
  const [picks, setPicks] = useState<Record<string, Pick[]>>(() =>
    Object.fromEntries(topics.map((topic) => [topic.topic_id, topic.checks.map(() => ({}))])),
  );
  const [results, setResults] = useState<Record<string, ReviewSubmitResult>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<MultiError | null>(null);
  const [step, setStep] = useState(0);
  const busy = useRef(false);
  const checksRef = useRef<HTMLDivElement>(null);
  const resultsRef = useRef<HTMLDivElement>(null);

  const activeTopics = topics.filter((topic) => !skipped[topic.topic_id]);
  const mixed = interleaveByTopic(activeTopics);
  const ready = activeTopics.every((topic) =>
    (picks[topic.topic_id] ?? []).every((pick) => pick.choice !== undefined && pick.confidence),
  );
  const total = mixed.length;
  const current = mixed[step];
  const currentPick = current ? picks[current.topic.topic_id]?.[current.checkIndex] : undefined;
  const currentAnswered =
    currentPick !== undefined && currentPick.choice !== undefined && Boolean(currentPick.confidence);
  const lastQuestion = step === total - 1;

  useEffect(() => {
    if (phase === "checks" && !editingRecall) checksRef.current?.focus();
  }, [phase, step, editingRecall]);

  useEffect(() => {
    if (phase === "results") resultsRef.current?.focus();
  }, [phase]);

  function advanceSetup(nextSkipped = skipped) {
    const next = setupIndex + 1;
    if (next < setupTopics.length) {
      setSetupIndex(next);
      return;
    }
    if (topics.every((topic) => nextSkipped[topic.topic_id])) {
      onDone();
      return;
    }
    setPhase("checks");
  }

  function skipTopic(topic: ReviewTopic) {
    const nextSkipped = { ...skipped, [topic.topic_id]: true };
    setSkipped(nextSkipped);
    advanceSetup(nextSkipped);
  }

  function setPick(topicId: string, index: number, patch: Pick) {
    setPicks((prev) => ({
      ...prev,
      [topicId]: prev[topicId].map((pick, i) => (i === index ? { ...pick, ...patch } : pick)),
    }));
  }

  async function submit() {
    if (busy.current || !ready || phase === "results") return;
    busy.current = true;
    setSaving(true);
    setError(null);
    try {
      const token = await getToken();
      if (!token) throw new Error("Sign in to save this review");
      for (const topic of activeTopics) {
        if (results[topic.topic_id] || topic.checks.length === 0) continue;
        const topicPicks = picks[topic.topic_id];
        const order = orders[topic.topic_id];
        const recall = (recallText[topic.topic_id] ?? "").trim();
        const sendRecall = topic.recall !== null && !skipRecall[topic.topic_id] && recall !== "";
        try {
          const saved = await submitReview(token, projectId, topic.topic_id, {
            due: topic.due,
            recall: sendRecall && topic.recall ? { section: topic.recall.section, text: recall } : null,
            checks: topic.checks.map((check, i) => ({
              section: check.section,
              question: check.index,
              choice: order[i][topicPicks[i].choice!],
              confidence: topicPicks[i].confidence!,
            })),
          });
          setResults((prev) => ({ ...prev, [topic.topic_id]: saved }));
        } catch (caught) {
          setError({ ...errorMessage(caught, sendRecall), topicId: topic.topic_id });
          return;
        }
      }
      setPhase("results");
      router.refresh();
    } catch (caught) {
      setError(errorMessage(caught, false));
    } finally {
      busy.current = false;
      setSaving(false);
    }
  }

  if (phase === "setup") {
    const topic = setupTopics[setupIndex];
    if (topic) {
      if (topic.preparation_section != null && !prepared[topic.topic_id]) {
        return (
          <LessonPreparation
            key={topic.topic_id}
            projectId={projectId}
            topicId={topic.topic_id}
            section={topic.preparation_section}
            onReady={() => {
              setPrepared((prev) => ({ ...prev, [topic.topic_id]: true }));
              if (topic.recall === null) advanceSetup();
            }}
            onSkip={() => skipTopic(topic)}
            skipLabel={skipLabel}
          />
        );
      }
      if (topic.recall) {
        return (
          <section aria-label={topic.title} className="grid gap-4 pb-6">
            <p className="text-xs text-muted-foreground">{topic.title}</p>
            <RecallCard
              topicId={topic.topic_id}
              title={topic.title}
              recall={topic.recall}
              value={recallText[topic.topic_id] ?? ""}
              onChange={(value) => setRecallText((prev) => ({ ...prev, [topic.topic_id]: value }))}
              onSkip={() => {
                setSkipRecall((prev) => ({ ...prev, [topic.topic_id]: true }));
                advanceSetup();
              }}
              onContinue={() => {
                setSkipRecall((prev) => ({ ...prev, [topic.topic_id]: false }));
                advanceSetup();
              }}
            />
            <div className="sticky bottom-0 z-10 flex items-center justify-between gap-3 bg-background/95 py-2 backdrop-blur">
              <Button variant="ghost" size="sm" onClick={() => skipTopic(topic)}>
                {skipLabel}
              </Button>
            </div>
          </section>
        );
      }
    }
  }

  const editTopic = editingRecall ? topics.find((topic) => topic.topic_id === editingRecall) : undefined;
  if (editTopic?.recall) {
    return (
      <section aria-label={editTopic.title} className="grid gap-4 pb-6">
        <p className="text-xs text-muted-foreground">{editTopic.title}</p>
        <RecallCard
          topicId={editTopic.topic_id}
          title={editTopic.title}
          recall={editTopic.recall}
          value={recallText[editTopic.topic_id] ?? ""}
          onChange={(value) => setRecallText((prev) => ({ ...prev, [editTopic.topic_id]: value }))}
          onSkip={() => {
            setSkipRecall((prev) => ({ ...prev, [editTopic.topic_id]: true }));
            setEditingRecall(null);
            setError(null);
          }}
          onContinue={() => {
            setSkipRecall((prev) => ({ ...prev, [editTopic.topic_id]: false }));
            setEditingRecall(null);
            setError(null);
          }}
        />
      </section>
    );
  }

  return (
    <section aria-label="Mixed review questions" className="grid gap-4 pb-6">
      {phase === "results" ? (
        <div ref={resultsRef} tabIndex={-1} className="grid gap-4 focus:outline-none">
          {activeTopics.map((topic) => {
            const result = results[topic.topic_id];
            if (!result) return null;
            return (
              <div key={topic.topic_id} className="grid gap-2">
                <h2 className="text-xs font-medium text-muted-foreground">{topic.title}</h2>
                <ResultCard topic={topic} result={result} />
                <ProjectIllustration
                  projectId={projectId}
                  topicId={topic.topic_id}
                  className="mx-auto h-auto w-full max-w-48 sm:max-w-56"
                />
              </div>
            );
          })}
          <CalibrationNote
            picks={activeTopics.flatMap((topic) =>
              (picks[topic.topic_id] ?? []).map((pick) => ({ confidence: pick.confidence })),
            )}
            results={activeTopics.flatMap((topic) =>
              (results[topic.topic_id]?.checks ?? []).map((item) => ({ correct: item.correct })),
            )}
          />
        </div>
      ) : (
        <div ref={checksRef} tabIndex={-1} className="grid gap-4 focus:outline-none">
          {total === 0 && (
            <p className="text-sm text-muted-foreground">These topics have no review questions yet.</p>
          )}
          {current && (
            <>
              <p className="text-xs font-medium text-muted-foreground">
                Question {step + 1} of {total}
              </p>
              <CheckCard
                key={`${current.topic.topic_id}:${current.check.section}:${current.check.index}`}
                topicId={current.topic.topic_id}
                checkIndex={current.checkIndex}
                check={current.check}
                topicTitle={current.topic.title}
                pick={currentPick ?? {}}
                order={orders[current.topic.topic_id][current.checkIndex]}
                answered={false}
                correct={undefined}
                locked={saving || Boolean(results[current.topic.topic_id])}
                onPick={(patch) => setPick(current.topic.topic_id, current.checkIndex, patch)}
              />
            </>
          )}
        </div>
      )}

      <div aria-live="polite">
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error.text}{" "}
            {error.editRecall && error.topicId && (
              <button
                type="button"
                className="rounded-sm underline underline-offset-2 hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring focus-visible:outline-none"
                onClick={() => {
                  setEditingRecall(error.topicId ?? null);
                  setError(null);
                }}
              >
                Edit recall
              </button>
            )}
          </p>
        )}
      </div>

      <div className="sticky bottom-0 z-10 flex items-center justify-between gap-3 bg-background/95 py-2 backdrop-blur">
        {phase === "results" ? (
          <>
            <span />
            <Button onClick={onDone}>{doneLabel}</Button>
          </>
        ) : (
          <>
            <div className="flex items-center gap-2">
              <Button variant="ghost" size="sm" disabled={saving} onClick={onDone}>
                {skipLabel}
              </Button>
              {step > 0 && (
                <Button variant="ghost" size="sm" disabled={saving} onClick={() => setStep(step - 1)}>
                  Back
                </Button>
              )}
            </div>
            {total === 0 ? (
              <Button onClick={onDone}>{doneLabel}</Button>
            ) : lastQuestion ? (
              error?.reload ? (
                <Button onClick={() => window.location.reload()}>Reload</Button>
              ) : (
                <Button disabled={!ready || saving} onClick={submit}>
                  {saving ? "Saving…" : error ? "Retry" : "Submit"}
                </Button>
              )
            ) : (
              <Button disabled={!currentAnswered || saving} onClick={() => setStep(step + 1)}>
                Next
              </Button>
            )}
          </>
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

  if (topics.length > 1) {
    return (
      <div className="mx-auto flex min-h-0 w-full max-w-3xl flex-1 flex-col overflow-y-auto px-4 pt-10 pb-0">
        {showCount && (
          <p className="text-xs font-medium text-brand">
            Review {topics.length} topics
          </p>
        )}
        <h1 className="mt-1 font-marker text-2xl leading-snug">{heading}</h1>
        <p className="mt-2 mb-6 text-sm text-muted-foreground">{intro}</p>
        <MultiTopicReview
          key={topics.map((item) => item.topic_id).join(":")}
          projectId={projectId}
          topics={topics}
          onDone={onDone}
          doneLabel={doneLabel}
          skipLabel={skipLabel}
        />
      </div>
    );
  }

  return (
    <div className="mx-auto flex min-h-0 w-full max-w-3xl flex-1 flex-col overflow-y-auto px-4 pt-10 pb-0">
      {showCount && (
        <p className="text-xs font-medium text-brand">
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
