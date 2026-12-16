"use client";

import { useAuth } from "@clerk/nextjs";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { saveCheckAttempt, type Confidence, type ReviewQuestion } from "@/lib/lessons";

const CONFIDENCE: { value: Confidence; label: string }[] = [
  { value: "guessing", label: "Guessing" },
  { value: "fairly_sure", label: "Fairly sure" },
  { value: "certain", label: "Certain" },
];

const LETTERS = "ABCD";

type Answer = {
  choice?: number;
  confidence?: Confidence;
  result?: boolean;
  saving?: boolean;
  error?: string;
};

/** Due-topic recall questions shown before a new lesson. Skippable and never a gate. */
export function ReviewWarmup({
  projectId,
  questions,
  onDone,
}: {
  projectId: string;
  questions: ReviewQuestion[];
  onDone: () => void;
}) {
  const { getToken } = useAuth();
  const [answers, setAnswers] = useState<Record<number, Answer>>({});
  const setAnswer = (index: number, patch: Partial<Answer>) =>
    setAnswers((prev) => ({ ...prev, [index]: { ...prev[index], ...patch } }));
  const submitted = questions.filter((_, index) => answers[index]?.result !== undefined).length;
  const allDone = submitted === questions.length;

  async function submit(index: number, question: ReviewQuestion) {
    const answer = answers[index];
    if (answer?.choice === undefined || !answer.confidence || answer.saving) return;
    setAnswer(index, { saving: true, error: undefined });
    try {
      const token = await getToken();
      if (!token) throw new Error("Sign in to save this answer");
      const { correct } = await saveCheckAttempt(token, projectId, question.topic_id, {
        section: question.section,
        question: question.index,
        choice: answer.choice,
        confidence: answer.confidence,
      });
      setAnswer(index, { saving: false, result: correct });
    } catch {
      setAnswer(index, { saving: false, error: "Couldn't save this answer. Try again." });
    }
  }

  return (
    <div className="mx-auto w-full max-w-2xl overflow-y-auto px-4 py-10">
      <p className="text-xs font-medium text-[#5B3FD0]">Warm-up</p>
      <h1 className="mt-1 font-marker text-2xl leading-snug">Quick recall before today's lesson</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        A few questions from topics you finished. Not a gate.
      </p>
      <ol className="mt-6 grid gap-4">
        {questions.map((question, index) => {
          const answer = answers[index] ?? {};
          const answered = answer.result !== undefined;
          const choice = answer.choice;
          const correct = choice === question.answer;
          return (
            <li
              key={`${question.topic_id}:${question.section}:${question.index}`}
              className="rounded-xl bg-card p-4 ring-1 ring-foreground/10"
            >
              <p className="text-xs text-muted-foreground">{question.title}</p>
              <p id={`warmup-${index}-q`} className="mt-1 font-medium text-pretty">
                {question.question}
              </p>
              <div role="group" aria-labelledby={`warmup-${index}-q`} className="mt-3 grid gap-2">
                {question.options.map((option, o) => {
                  const right = answered && o === question.answer;
                  const wrong = answered && o === choice && !correct;
                  const picked = !answered && o === choice;
                  const tone = right
                    ? "border-emerald-600 text-emerald-700"
                    : wrong
                      ? "border-destructive text-destructive"
                      : picked
                        ? "border-foreground"
                        : "border-border";
                  return (
                    <button
                      key={o}
                      type="button"
                      disabled={answered || answer.saving}
                      aria-pressed={o === choice}
                      onClick={() => setAnswer(index, { choice: o })}
                      className={`flex items-start gap-3 rounded-lg border px-3 py-2 text-left text-sm transition-colors disabled:cursor-default ${tone} ${
                        answered && !right && !wrong ? "opacity-50" : ""
                      }`}
                    >
                      <span className="font-mono text-xs text-muted-foreground">{LETTERS[o]}</span>
                      <span>{option}</span>
                    </button>
                  );
                })}
              </div>
              {!answered && (
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <div role="group" aria-label="How sure are you?" className="flex flex-wrap gap-1.5">
                    {CONFIDENCE.map(({ value, label }) => (
                      <button
                        key={value}
                        type="button"
                        aria-pressed={answer.confidence === value}
                        disabled={answer.saving}
                        onClick={() => setAnswer(index, { confidence: value })}
                        className={`rounded-full border px-2.5 py-1 text-xs transition-colors ${
                          answer.confidence === value
                            ? "border-foreground bg-foreground text-background"
                            : "border-border text-muted-foreground hover:text-foreground"
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  <Button
                    size="sm"
                    disabled={choice === undefined || !answer.confidence || answer.saving}
                    onClick={() => submit(index, question)}
                  >
                    {answer.saving ? "Saving…" : "Check"}
                  </Button>
                </div>
              )}
              {answer.error && (
                <p role="alert" className="mt-2 text-xs text-destructive">
                  {answer.error}
                </p>
              )}
              {answered && (
                <p aria-live="polite" className="mt-3 text-sm text-muted-foreground">
                  <strong className={correct ? "text-emerald-700" : "text-destructive"}>
                    {correct ? "Right." : "Not quite."}
                  </strong>{" "}
                  {question.explanation}
                </p>
              )}
            </li>
          );
        })}
      </ol>
      <div className="mt-6 flex items-center justify-between gap-3">
        <Button variant="ghost" size="sm" onClick={onDone}>
          Skip warm-up
        </Button>
        <Button disabled={!allDone} onClick={onDone}>
          {allDone ? "Start lesson" : `${submitted} of ${questions.length} done`}
        </Button>
      </div>
    </div>
  );
}
