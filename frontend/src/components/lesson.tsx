"use client";

import { useAuth } from "@clerk/nextjs";
import { CheckIcon, XIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { SceneView } from "@/components/scene";
import { Button } from "@/components/ui/button";
import { draftLesson, storedLesson, type Lesson, type LessonTopic } from "@/lib/lessons";

type State =
  | { kind: "loading" }
  | { kind: "error"; message: string }
  | { kind: "ready"; lesson: Lesson };

function Check({ questions }: { questions: Lesson["check"] }) {
  const [picked, setPicked] = useState<Record<number, number>>({});

  return (
    <section className="mt-10" aria-labelledby="check-heading">
      <h2 id="check-heading" className="text-sm font-semibold">
        Check yourself
      </h2>
      <p className="mt-0.5 text-xs text-muted-foreground">
        Not a gate. A wrong answer just shows what to reread.
      </p>
      <ol className="mt-3 flex flex-col gap-3">
        {questions.map((question, q) => {
          const choice = picked[q];
          return (
            <li key={q} className="rounded-2xl border border-border bg-card p-4 sm:p-5">
              <p className="text-[15px] leading-6 font-medium text-pretty">{question.question}</p>
              <div className="mt-3 flex flex-col gap-1.5">
                {question.options.map((option, o) => {
                  const answered = choice !== undefined;
                  const right = answered && o === question.answer;
                  const wrong = answered && o === choice && o !== question.answer;
                  return (
                    <button
                      key={o}
                      type="button"
                      disabled={answered}
                      onClick={() => setPicked((prev) => ({ ...prev, [q]: o }))}
                      className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-left text-sm leading-5 transition-colors ${
                        right
                          ? "border-emerald-600/50 bg-emerald-600/10"
                          : wrong
                            ? "border-destructive/50 bg-destructive/10"
                            : answered
                              ? "border-border/70 text-muted-foreground"
                              : "border-border hover:bg-muted"
                      }`}
                    >
                      <span className="flex-1">{option}</span>
                      {right && <CheckIcon className="mt-0.5 size-4 shrink-0 text-emerald-700" aria-label="Correct answer" />}
                      {wrong && <XIcon className="mt-0.5 size-4 shrink-0 text-destructive" aria-label="Your answer" />}
                    </button>
                  );
                })}
              </div>
              {choice !== undefined && (
                <p className="mt-3 border-l-2 border-border pl-3 text-sm leading-6" aria-live="polite">
                  <span className="font-medium">
                    {choice === question.answer ? "Right. " : "Not quite. "}
                  </span>
                  {question.explanation}
                </p>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}

export function LessonView({
  projectId,
  topicId,
  goal,
  topic,
  lesson: preview,
}: {
  projectId: string;
  topicId: string;
  goal: string;
  topic: LessonTopic;
  lesson?: Lesson;
}) {
  const { getToken } = useAuth();
  const [state, setState] = useState<State>(
    preview ? { kind: "ready", lesson: preview } : { kind: "loading" },
  );
  const [attempt, setAttempt] = useState(0);
  const { title, objective, known } = topic;
  // Strict mode runs effects twice; drafting costs a model call, so each project, topic and retry fetches once.
  const started = useRef<string | null>(null);

  useEffect(() => {
    if (preview) return;
    const run = `${projectId}:${topicId}:${attempt}`;
    if (started.current === run) return;
    started.current = run;
    setState({ kind: "loading" });

    (async () => {
      try {
        const token = await getToken();
        if (!token) throw new Error("Sign in to open this lesson");
        const lesson =
          (await storedLesson(token, projectId, topicId)) ??
          (await draftLesson(token, projectId, topicId, goal, { title, objective, known }));
        if (started.current === run) setState({ kind: "ready", lesson });
      } catch (error) {
        if (started.current === run) {
          setState({
            kind: "error",
            message: error instanceof Error ? error.message : "Request failed",
          });
        }
      }
    })();
  }, [getToken, projectId, topicId, goal, title, objective, known, attempt, preview]);

  if (state.kind === "loading") {
    return (
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-3 px-4 pt-24">
        <div className="h-4 w-24 animate-pulse rounded bg-muted" />
        <div className="h-7 w-2/3 animate-pulse rounded bg-muted" />
        <div className="mt-4 h-40 animate-pulse rounded-2xl bg-muted" />
        <p className="text-xs text-muted-foreground">Drafting this lesson.</p>
      </div>
    );
  }

  if (state.kind === "error") {
    return (
      <div className="mx-auto flex w-full max-w-2xl flex-col items-start gap-3 px-4 pt-24">
        <p className="text-sm text-muted-foreground">{state.message}</p>
        <Button size="sm" onClick={() => setAttempt((n) => n + 1)}>
          Try again
        </Button>
      </div>
    );
  }

  const { lesson } = state;

  return (
    <article className="mx-auto w-full max-w-2xl px-4 pt-20 pb-36">
      <header>
        <p className="text-[11px] font-medium tracking-wider text-muted-foreground uppercase">
          Lesson
        </p>
        <h1 className="mt-0.5 text-2xl font-semibold tracking-tight text-balance">{topic.title}</h1>
        <p className="mt-1 text-sm text-pretty text-muted-foreground">{lesson.objective}</p>
        <div className="mt-5 rounded-2xl border border-border bg-muted/35 px-4 py-3">
          <p className="text-xs font-medium text-muted-foreground">The trap this lesson removes</p>
          <p className="mt-0.5 text-sm leading-6 text-pretty">{lesson.misconception}</p>
        </div>
      </header>

      <ol className="mt-8 flex flex-col gap-3">
        {lesson.parts.map((part, index) => (
          <li key={index} className="rounded-2xl border border-border bg-card p-4 sm:p-6">
            <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
              {String(index + 1).padStart(2, "0")}
            </span>
            <p className="mt-1.5 text-base leading-7 font-medium tracking-tight text-pretty">
              {part.prose}
            </p>
            {part.scene && (
              // Below sm the figure keeps its drawn size and scrolls sideways, so 12px labels stay readable.
              <div className="mt-5 overflow-x-auto">
                <SceneView scene={part.scene} className="mx-auto block max-w-none sm:max-w-full" />
              </div>
            )}
            {part.teachBack && (
              <label className="mt-4 block">
                <span className="text-sm leading-6 text-pretty">{part.teachBack}</span>
                {/* ponytail: practice only, not saved; persist it when lessons track teach-backs. */}
                <textarea
                  rows={3}
                  placeholder="Write it in your own words."
                  className="mt-2 block w-full resize-y rounded-lg border border-border bg-background px-3 py-2 font-marker text-base leading-6 outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm"
                />
              </label>
            )}
          </li>
        ))}
      </ol>

      <Check questions={lesson.check} />
    </article>
  );
}
