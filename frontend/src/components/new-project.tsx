"use client";

import { useAuth } from "@clerk/nextjs";
import { ArrowDown, ArrowUp, LoaderCircle, Plus, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { NOT_SURE, score, type Concept, type ConceptState, type Probe } from "@/lib/probe";

const SUGGESTIONS = ["Photosynthesis", "TCP handshakes", "Bayes' theorem"];
const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";

const RING = "outline-none focus-visible:ring-3 focus-visible:ring-ring/50";
const CHIP = `rounded-full border border-border px-3 py-1 text-xs text-muted-foreground transition-colors hover:border-foreground/25 hover:text-foreground ${RING}`;
const TEXT_BUTTON = `rounded-full text-muted-foreground underline-offset-4 transition-colors hover:text-foreground hover:underline ${RING}`;
const ICON_BUTTON = `flex size-8 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-muted-foreground ${RING}`;

type Row = { id: string; title: string; body: string; known: boolean; reason: string };
type Phase =
  | { kind: "goal"; failed: boolean }
  | { kind: "loading" }
  | { kind: "quiz"; probe: Probe; chosen: number[] }
  | { kind: "review"; probe: Probe; chosen: number[] };

async function post<T>(token: string | null, path: string, body: unknown): Promise<T> {
  if (!token) throw new Error("Not authenticated");
  const res = await fetch(`${API_URL}${path}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`${path} failed (${res.status})`);
  return res.json();
}

function headingFor(phase: Phase): [eyebrow: string, title: string] {
  switch (phase.kind) {
    case "goal":
      return ["New project", "What do you want to learn?"];
    case "loading":
      return ["New project", "Writing your questions"];
    case "quiz":
      return [
        `Question ${phase.chosen.length + 1} of ${phase.probe.concepts.length}`,
        phase.probe.concepts[phase.chosen.length].question,
      ];
    case "review":
      return ["Draft roadmap", phase.probe.title];
  }
}

function reasonFor(state: ConceptState, choice: number) {
  if (state === "uncertain") return "Not tested";
  if (state === "known") return "Answered correctly";
  return choice === NOT_SURE ? "Weren't sure" : "Missed";
}

export function NewProject() {
  const { getToken } = useAuth();
  const [goal, setGoal] = useState("");
  const [phase, setPhase] = useState<Phase>({ kind: "goal", failed: false });
  const textarea = useRef<HTMLTextAreaElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);

  const focusKey = phase.kind === "quiz" ? `quiz-${phase.chosen.length}` : phase.kind;
  const focused = useRef(focusKey);
  useEffect(() => {
    if (focused.current === focusKey) return;
    focused.current = focusKey;
    heading.current?.focus();
  }, [focusKey]);

  async function start() {
    const value = goal.trim();
    if (!value) return;
    setPhase({ kind: "loading" });
    try {
      const probe = await post<Probe>(await getToken(), "/api/probe", { goal: value });
      if (!probe.concepts?.length) throw new Error("Probe has no concepts");
      setPhase({ kind: "quiz", probe, chosen: [] });
    } catch {
      setPhase({ kind: "goal", failed: true });
    }
  }

  function answer(choice: number) {
    setPhase((current) => {
      if (current.kind !== "quiz") return current;
      const chosen = [...current.chosen, choice];
      const { done } = score(current.probe.concepts, chosen);
      return { kind: done ? "review" : "quiz", probe: current.probe, chosen };
    });
  }

  const [eyebrow, title] = headingFor(phase);

  return (
    <div className="flex flex-1 flex-col items-center pb-16">
      <div className="my-auto w-full max-w-xl">
        <p
          id="new-project-eyebrow"
          className="text-xs font-medium tracking-wide text-muted-foreground uppercase"
        >
          {eyebrow}
        </p>
        <h1
          key={focusKey}
          ref={heading}
          id="new-project-heading"
          aria-describedby="new-project-eyebrow"
          tabIndex={-1}
          className={`mt-3 text-balance wrap-break-word font-semibold tracking-tight outline-none ${
            phase.kind === "quiz" ? "text-xl md:text-2xl" : "text-3xl md:text-4xl"
          }`}
        >
          {title}
        </h1>

        {phase.kind === "goal" && (
          <>
            <p className="mt-3 text-pretty text-sm text-muted-foreground">
              Name one topic. A few quick questions find what you already know,
              then you get a draft path to edit.
            </p>

            <form
              onSubmit={(event) => {
                event.preventDefault();
                void start();
              }}
              className="mt-8 rounded-3xl border border-border bg-card p-2 shadow-[0_2px_10px_rgba(0,0,0,0.04)] transition-[border-color,box-shadow] focus-within:border-foreground/25 focus-within:shadow-[0_4px_20px_rgba(0,0,0,0.06)]"
            >
              <textarea
                ref={textarea}
                value={goal}
                onChange={(event) => setGoal(event.target.value)}
                onKeyDown={(event) => {
                  if (
                    event.key === "Enter" &&
                    !event.shiftKey &&
                    !event.nativeEvent.isComposing
                  ) {
                    event.preventDefault();
                    event.currentTarget.form?.requestSubmit();
                  }
                }}
                autoFocus
                maxLength={500}
                placeholder="e.g. how DNS resolves a domain name"
                aria-label="Topic to learn"
                className="field-sizing-content max-h-[30dvh] min-h-14 w-full resize-none bg-transparent px-3 pt-2 pb-1 font-marker text-base leading-6 outline-none [scrollbar-width:thin] placeholder:text-muted-foreground/70 md:text-sm"
              />
              <div className="flex items-center justify-between gap-2 px-0.5 pb-0.5">
                <span className="pl-2 text-xs text-muted-foreground/70">
                  Enter to continue
                </span>
                <button
                  type="submit"
                  aria-label="Continue"
                  disabled={!goal.trim()}
                  className={`flex size-8 items-center justify-center rounded-full bg-primary text-primary-foreground transition-[background-color,transform] hover:opacity-90 active:scale-95 disabled:bg-muted disabled:text-muted-foreground/60 disabled:active:scale-100 ${RING}`}
                >
                  <ArrowUp className="size-4" />
                </button>
              </div>
            </form>

            {phase.failed && (
              <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                <p role="alert" className="text-destructive">
                  Could not write your questions.
                </p>
                <button type="button" onClick={() => void start()} className={TEXT_BUTTON}>
                  Try again
                </button>
              </div>
            )}

            <div className="mt-4 flex flex-wrap gap-2">
              {SUGGESTIONS.map((suggestion) => (
                <button
                  key={suggestion}
                  type="button"
                  onClick={() => {
                    setGoal(suggestion);
                    textarea.current?.focus();
                  }}
                  className={CHIP}
                >
                  {suggestion}
                </button>
              ))}
            </div>
          </>
        )}

        {phase.kind === "loading" && (
          <p role="status" className="mt-3 flex items-center gap-2 text-sm text-muted-foreground">
            <LoaderCircle aria-hidden="true" className="size-4 shrink-0 motion-safe:animate-spin" />
            Reading your goal to find where to start. This takes a few seconds.
          </p>
        )}

        {phase.kind === "quiz" && (
          <Quiz
            concept={phase.probe.concepts[phase.chosen.length]}
            onPick={answer}
            onSkip={() => setPhase({ kind: "review", probe: phase.probe, chosen: [] })}
          />
        )}

        {phase.kind === "review" && (
          <Review
            goal={goal.trim()}
            probe={phase.probe}
            chosen={phase.chosen}
            onStartOver={() => setPhase({ kind: "goal", failed: false })}
          />
        )}
      </div>
    </div>
  );
}

function Quiz({
  concept,
  onPick,
  onSkip,
}: {
  concept: Concept;
  onPick: (choice: number) => void;
  onSkip: () => void;
}) {
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.repeat || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
      const number = Number(event.key);
      if (number >= 1 && number <= NOT_SURE + 1) onPick(number - 1);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onPick]);

  return (
    <>
      <div role="group" aria-labelledby="new-project-heading" className="mt-6 space-y-2">
        {[...concept.options, "I'm not sure"].map((option, index) => (
          <button
            key={index}
            type="button"
            // The next question's option lands under the same pointer, so the
            // second click of a double-click must not answer it.
            onClick={(event) => {
              if (event.detail <= 1) onPick(index);
            }}
            className={`flex w-full items-center gap-3 rounded-2xl border border-border bg-card px-3 py-2.5 text-left text-sm transition-colors hover:border-foreground/25 ${RING}`}
          >
            <span className="flex size-6 shrink-0 items-center justify-center rounded-full border border-border text-xs tabular-nums text-muted-foreground">
              {index + 1}
            </span>
            <span className="min-w-0 wrap-break-word">{option}</span>
          </button>
        ))}
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-x-3 gap-y-2 text-xs">
        <span className="text-muted-foreground/70">Press 1 to 5 to answer</span>
        <button type="button" onClick={onSkip} className={TEXT_BUTTON}>
          Skip, I&apos;m starting from zero
        </button>
      </div>
    </>
  );
}

function Review({
  goal,
  probe,
  chosen,
  onStartOver,
}: {
  goal: string;
  probe: Probe;
  chosen: number[];
  onStartOver: () => void;
}) {
  const router = useRouter();
  const { getToken } = useAuth();
  const { states } = score(probe.concepts, chosen);
  const [rows, setRows] = useState<Row[]>(() =>
    probe.concepts.map((concept, index) => ({
      id: `step-${index + 1}`,
      title: concept.title,
      body: concept.objective,
      known: states[index] === "known",
      reason: reasonFor(states[index], chosen[index]),
    })),
  );
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const nextId = useRef(probe.concepts.length + 1);
  const focusAfter = useRef<string | null>(null);

  useEffect(() => {
    if (!focusAfter.current) return;
    document.getElementById(focusAfter.current)?.focus();
    focusAfter.current = null;
  }, [rows]);

  function update(id: string, patch: Partial<Row>) {
    setRows(rows.map((row) => (row.id === id ? { ...row, ...patch } : row)));
  }

  function move(index: number, direction: "up" | "down") {
    const to = direction === "up" ? index - 1 : index + 1;
    const next = [...rows];
    [next[index], next[to]] = [next[to], next[index]];
    const edge = direction === "up" ? 0 : rows.length - 1;
    const opposite = direction === "up" ? "down" : "up";
    focusAfter.current = `${rows[index].id}-${to === edge ? opposite : direction}`;
    setRows(next);
  }

  function remove(index: number) {
    const next = rows.filter((_, position) => position !== index);
    const neighbour = next[index] ?? next[index - 1];
    focusAfter.current = neighbour ? `${neighbour.id}-title` : "add-topic";
    setRows(next);
  }

  function add() {
    const id = `step-${nextId.current++}`;
    focusAfter.current = `${id}-title`;
    setRows([...rows, { id, title: "", body: "", known: false, reason: "Added by you" }]);
  }

  async function save() {
    setSaving(true);
    setFailed(false);
    try {
      const current = rows.findIndex((row) => !row.known);
      const project = await post<{ id: string }>(await getToken(), "/api/projects", {
        title: probe.title,
        goal,
        roadmap: rows.map((row, index) => ({
          id: row.id,
          title: row.title.trim(),
          body: row.body,
          status: row.known ? "done" : index === current ? "current" : "todo",
        })),
        diagnostic: probe.concepts.map((concept, index) => ({
          title: concept.title,
          question: concept.question,
          options: concept.options,
          chosen: chosen[index] ?? null,
          state: states[index],
        })),
      });
      router.push(`/dashboard/projects/${project.id}`);
      router.refresh();
    } catch {
      setFailed(true);
      setSaving(false);
    }
  }

  let blocked: string | null = null;
  if (rows.length === 0) blocked = "Add at least one topic to start.";
  else if (rows.every((row) => row.known))
    blocked = "No gaps found. Switch at least one topic to Need it to start.";
  else if (rows.some((row) => !row.title.trim())) blocked = "Every topic needs a title.";

  return (
    <>
      <p className="mt-3 text-pretty text-sm text-muted-foreground">
        This is a draft. Rename, reorder, or remove topics, and mark what you
        already know. Nothing is saved until you start.
      </p>

      <ol className="mt-8 space-y-2">
        {rows.map((row, index) => {
          const name = row.title.trim() || `topic ${index + 1}`;
          return (
            <li
              key={row.id}
              className="rounded-2xl border border-border bg-card p-2 shadow-[0_1px_3px_rgba(0,0,0,0.03)]"
            >
              <div className="flex items-center gap-1">
                <input
                  id={`${row.id}-title`}
                  value={row.title}
                  onChange={(event) => update(row.id, { title: event.target.value })}
                  maxLength={200}
                  placeholder="Topic title"
                  aria-label={`Title of topic ${index + 1}`}
                  className={`h-8 min-w-0 flex-1 rounded-lg bg-transparent px-2 text-sm font-medium transition-colors placeholder:font-normal placeholder:text-muted-foreground/70 hover:bg-muted/60 focus-visible:bg-transparent ${RING}`}
                />
                <button
                  id={`${row.id}-up`}
                  type="button"
                  aria-label={`Move ${name} up`}
                  disabled={index === 0}
                  onClick={() => move(index, "up")}
                  className={ICON_BUTTON}
                >
                  <ArrowUp className="size-4" />
                </button>
                <button
                  id={`${row.id}-down`}
                  type="button"
                  aria-label={`Move ${name} down`}
                  disabled={index === rows.length - 1}
                  onClick={() => move(index, "down")}
                  className={ICON_BUTTON}
                >
                  <ArrowDown className="size-4" />
                </button>
                <button
                  type="button"
                  aria-label={`Remove ${name}`}
                  onClick={() => remove(index)}
                  className={ICON_BUTTON}
                >
                  <X className="size-4" />
                </button>
              </div>

              <div className="mt-2 flex flex-wrap items-center justify-between gap-2 pr-1 pl-2">
                <span className="text-xs text-muted-foreground">{row.reason}</span>
                <div
                  role="radiogroup"
                  aria-label={`Know it or need it: ${name}`}
                  className="flex rounded-full border border-border p-0.5 text-xs"
                >
                  {[true, false].map((known) => (
                    <label
                      key={String(known)}
                      className="relative cursor-pointer rounded-full px-2.5 py-1 text-muted-foreground transition-colors has-checked:bg-primary has-checked:text-primary-foreground has-focus-visible:ring-3 has-focus-visible:ring-ring/50"
                    >
                      <input
                        type="radio"
                        name={`${row.id}-known`}
                        checked={row.known === known}
                        onChange={() => update(row.id, { known })}
                        className="sr-only"
                      />
                      {known ? "Know it" : "Need it"}
                    </label>
                  ))}
                </div>
              </div>
            </li>
          );
        })}
      </ol>

      <button
        id="add-topic"
        type="button"
        onClick={add}
        className={`mt-3 inline-flex items-center gap-1 ${CHIP}`}
      >
        <Plus className="size-3.5" />
        Add topic
      </button>

      <div className="mt-8 flex flex-wrap items-center justify-between gap-3">
        <button type="button" onClick={onStartOver} className={`text-sm ${TEXT_BUTTON}`}>
          Start over
        </button>
        <button
          type="button"
          disabled={blocked !== null || saving}
          aria-describedby={blocked ? "start-hint" : undefined}
          onClick={() => void save()}
          className={`rounded-full bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-[background-color,transform] hover:opacity-90 active:scale-95 disabled:bg-muted disabled:text-muted-foreground/60 disabled:active:scale-100 ${RING}`}
        >
          Start this project
        </button>
      </div>

      {blocked && (
        <p id="start-hint" className="mt-3 text-right text-sm text-muted-foreground">
          {blocked}
        </p>
      )}
      {failed && (
        <p role="alert" className="mt-3 text-sm text-destructive">
          Could not create the project. Try again.
        </p>
      )}
    </>
  );
}
