"use client";

import { useAuth } from "@clerk/nextjs";
import { ArrowDown, ArrowUp, Check, LoaderCircle, Plus, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import {
  blockedReason,
  topicsFrom,
  type Answer,
  type Clarify,
  type Conclusion,
  type Confidence,
  type Quiz,
  type Reply,
  type Row,
  type Turn,
} from "@/lib/probe";

const SUGGESTIONS = ["Photosynthesis", "TCP handshakes", "Bayes' theorem"];
const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";
const CONFIDENCE: [value: Confidence, label: string][] = [
  [25, "Guessing"],
  [50, "Leaning"],
  [75, "Fairly sure"],
  [95, "Certain"],
];

const RING = "outline-none focus-visible:ring-3 focus-visible:ring-ring/50";
const CHIP = `rounded-full border border-border px-3 py-1 text-xs text-muted-foreground transition-colors hover:border-foreground/25 hover:text-foreground ${RING}`;
const TEXT_BUTTON = `rounded-full text-muted-foreground underline-offset-4 transition-colors hover:text-foreground hover:underline ${RING}`;
const ICON_BUTTON = `flex size-8 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-muted-foreground ${RING}`;
const PRIMARY = `rounded-full bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-[background-color,transform] hover:opacity-90 active:scale-95 disabled:bg-muted disabled:text-muted-foreground/60 disabled:active:scale-100 ${RING}`;
const NUMBER =
  "flex size-6 shrink-0 items-center justify-center rounded-full border border-border text-xs tabular-nums text-muted-foreground";
const FIELD = `mt-2 w-full rounded-2xl border border-border bg-card px-3 py-2 text-sm transition-colors placeholder:text-muted-foreground/70 focus-visible:border-foreground/25 ${RING}`;

type Probing = {
  kind: "probe";
  turns: Turn[];
  skip: boolean;
  next: Reply | "pending" | "failed";
  reveal: boolean;
};
type Phase =
  | { kind: "goal" }
  | Probing
  | { kind: "review"; turns: Turn[]; conclusion: Conclusion };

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

function settle(phase: Probing): Phase {
  const { turns, next, reveal } = phase;
  if (reveal || typeof next === "string" || next.kind !== "conclusion") return phase;
  return { kind: "review", turns, conclusion: next };
}

function headingFor(phase: Phase): [eyebrow: string, title: string] {
  if (phase.kind === "goal") return ["New project", "What do you want to learn?"];
  if (phase.kind === "review") return ["Draft roadmap", phase.conclusion.title];
  const { turns, skip, next, reveal } = phase;
  const asked = turns.filter((turn) => turn.kind === "quiz").length;
  if (reveal) return [`Question ${asked}`, turns[turns.length - 1].question];
  if (typeof next === "string" || next.kind === "conclusion") {
    if (skip) return ["New project", "Drafting your roadmap"];
    return ["New project", asked ? "Working out what comes next" : "Finding where to start"];
  }
  return [next.kind === "quiz" ? `Question ${asked + 1}` : "Before we start", next.question];
}

export function NewProject() {
  const { getToken } = useAuth();
  const [goal, setGoal] = useState("");
  const [phase, setPhase] = useState<Phase>({ kind: "goal" });
  const textarea = useRef<HTMLTextAreaElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const request = useRef(0);

  const view =
    phase.kind !== "probe"
      ? phase.kind
      : phase.reveal
        ? "reveal"
        : typeof phase.next === "string"
          ? phase.next
          : phase.next.kind;
  const focusKey = phase.kind === "probe" ? `${view}-${phase.turns.length}` : view;
  const focused = useRef(focusKey);
  useEffect(() => {
    if (focused.current === focusKey) return;
    focused.current = focusKey;
    if (view !== "reveal") return heading.current?.focus();
    document.getElementById("continue")?.focus({ preventScroll: true });
    heading.current?.scrollIntoView();
  }, [focusKey, view]);

  async function ask(turns: Turn[], skip: boolean, reveal: boolean) {
    const id = ++request.current;
    setPhase({ kind: "probe", turns, skip, next: "pending", reveal });
    let next: Reply | "failed";
    try {
      next = await post<Reply>(await getToken(), "/api/probe", { goal: goal.trim(), turns, skip });
      if (!["clarify", "quiz", "conclusion"].includes(next?.kind)) next = "failed";
    } catch {
      next = "failed";
    }
    if (id !== request.current) return;
    setPhase((current) => (current.kind === "probe" ? settle({ ...current, next }) : current));
  }

  function startOver() {
    request.current++;
    setPhase({ kind: "goal" });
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
            view === "reveal" || view === "quiz" || view === "clarify"
              ? "text-xl md:text-2xl"
              : "text-3xl md:text-4xl"
          }`}
        >
          {title}
        </h1>

        {phase.kind === "goal" && (
          <>
            <p className="mt-3 text-pretty text-sm text-muted-foreground">
              Name one topic. A short quiz finds where to start, then you get a
              draft path to edit.
            </p>

            <form
              onSubmit={(event) => {
                event.preventDefault();
                if (goal.trim()) void ask([], false, false);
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

        {phase.kind === "probe" && (
          <Probe
            phase={phase}
            onAsk={(turns, skip, reveal) => void ask(turns, skip, reveal)}
            onContinue={() =>
              setPhase((current) =>
                current.kind === "probe" ? settle({ ...current, reveal: false }) : current,
              )
            }
            onStartOver={startOver}
          />
        )}

        {phase.kind === "review" && (
          <Review
            goal={goal.trim()}
            turns={phase.turns}
            conclusion={phase.conclusion}
            onStartOver={startOver}
          />
        )}
      </div>
    </div>
  );
}

function Probe({
  phase: { turns, skip, next, reveal },
  onAsk,
  onContinue,
  onStartOver,
}: {
  phase: Probing;
  onAsk: (turns: Turn[], skip: boolean, reveal: boolean) => void;
  onContinue: () => void;
  onStartOver: () => void;
}) {
  const last = turns[turns.length - 1];
  if (reveal) return last.kind === "quiz" ? <Reveal turn={last} onContinue={onContinue} /> : null;

  if (next === "pending")
    return (
      <p role="status" className="mt-3 flex items-center gap-2 text-sm text-muted-foreground">
        <LoaderCircle aria-hidden="true" className="size-4 shrink-0 motion-safe:animate-spin" />
        This takes a few seconds.
      </p>
    );

  if (next === "failed")
    return (
      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
        <p role="alert" className="text-destructive">
          Could not load the next step.
        </p>
        <button type="button" onClick={() => onAsk(turns, skip, false)} className={TEXT_BUTTON}>
          Try again
        </button>
        <button type="button" onClick={onStartOver} className={TEXT_BUTTON}>
          Start over
        </button>
      </div>
    );

  if (next.kind === "conclusion") return null;

  return (
    <Question
      key={turns.length}
      next={next}
      onAnswer={(turn) => onAsk([...turns, turn], false, turn.kind === "quiz")}
      onSkip={() => onAsk(turns.filter((turn) => turn.kind === "clarify"), true, false)}
    />
  );
}

function Question({
  next,
  onAnswer,
  onSkip,
}: {
  next: Clarify | Quiz;
  onAnswer: (turn: Turn) => void;
  onSkip: () => void;
}) {
  const [chosen, setChosen] = useState<number | null>(null);
  const [confidence, setConfidence] = useState<Confidence | null>(null);
  const [words, setWords] = useState("");
  const form = useRef<HTMLFormElement>(null);
  const count = next.options.length;

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.repeat || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest("textarea, select, [contenteditable], input:not([type=radio])")) return;
      const digit = Number(event.key);
      if (digit >= 1 && digit <= count) setChosen(digit - 1);
      else if (event.key === "Enter" && !target?.closest("form, a, button"))
        form.current?.requestSubmit();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [count]);

  const typed = words.trim();
  let turn: Turn | null = null;
  if (next.kind === "clarify") {
    const reply = typed || (chosen === null ? "" : next.options[chosen]);
    if (reply) turn = { ...next, reply };
  } else if (chosen !== null && confidence !== null) {
    turn = { ...next, chosen, confidence, reasoning: typed };
  }

  return (
    <form
      ref={form}
      onSubmit={(event) => {
        event.preventDefault();
        if (turn) onAnswer(turn);
      }}
      className="mt-6"
    >
      <div role="radiogroup" aria-labelledby="new-project-heading" className="space-y-2">
        {next.options.map((option, index) => (
          <label
            key={index}
            className="relative flex cursor-pointer items-center gap-3 rounded-2xl border border-border bg-card px-3 py-2.5 text-sm transition-colors hover:border-foreground/25 has-checked:border-foreground/40 has-focus-visible:ring-3 has-focus-visible:ring-ring/50"
          >
            <input
              type="radio"
              name="option"
              checked={chosen === index}
              onChange={() => setChosen(index)}
              className="peer sr-only"
            />
            <span
              className={`${NUMBER} peer-checked:border-primary peer-checked:bg-primary peer-checked:text-primary-foreground`}
            >
              {index + 1}
            </span>
            <span className="min-w-0 wrap-break-word">{option}</span>
          </label>
        ))}
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-2 text-xs">
        <span className="text-muted-foreground/70">Press 1 to {count} to pick</span>
        {next.kind === "quiz" && (
          <button
            type="button"
            onClick={() => {
              const unknown: Answer = { chosen: null, confidence: null, reasoning: "" };
              onAnswer({ ...next, ...unknown });
            }}
            className={CHIP}
          >
            I don&apos;t know
          </button>
        )}
      </div>

      {next.kind === "quiz" ? (
        <>
          <fieldset
            disabled={chosen === null}
            className="mt-6 min-w-0 transition-opacity disabled:pointer-events-none disabled:opacity-50"
          >
            <legend className="text-sm font-medium">
              How sure are you that your pick is right?
            </legend>
            <div className="mt-2 flex flex-wrap gap-2">
              {CONFIDENCE.map(([value, label]) => (
                <label
                  key={value}
                  className="relative cursor-pointer rounded-full border border-border px-3 py-1 text-xs text-muted-foreground transition-colors hover:border-foreground/25 hover:text-foreground has-checked:border-primary has-checked:bg-primary has-checked:text-primary-foreground has-focus-visible:ring-3 has-focus-visible:ring-ring/50"
                >
                  <input
                    type="radio"
                    name="confidence"
                    checked={confidence === value}
                    onChange={() => setConfidence(value)}
                    className="sr-only"
                  />
                  {label}
                </label>
              ))}
            </div>
          </fieldset>

          <label htmlFor="reasoning" className="mt-6 block text-sm font-medium">
            Think out loud{" "}
            <span className="font-normal text-muted-foreground">(optional)</span>
          </label>
          <textarea
            id="reasoning"
            value={words}
            onChange={(event) => setWords(event.target.value)}
            maxLength={1000}
            placeholder="How did you get to your pick?"
            className={`field-sizing-content max-h-[30dvh] min-h-16 resize-none [scrollbar-width:thin] ${FIELD}`}
          />
        </>
      ) : (
        <>
          <label htmlFor="own-words" className="mt-6 block text-sm font-medium">
            Or answer in your own words
          </label>
          <input
            id="own-words"
            value={words}
            onChange={(event) => setWords(event.target.value)}
            maxLength={500}
            className={FIELD}
          />
        </>
      )}

      <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
        <button type="button" onClick={onSkip} className={`text-sm ${TEXT_BUTTON}`}>
          Skip, I&apos;m starting from zero
        </button>
        <button type="submit" disabled={!turn} className={PRIMARY}>
          {next.kind === "quiz" ? "Check answer" : "Continue"}
        </button>
      </div>
    </form>
  );
}

function Reveal({ turn, onContinue }: { turn: Quiz & Answer; onContinue: () => void }) {
  const right = turn.chosen === turn.answer;
  const Verdict = right ? Check : X;

  return (
    <>
      <p id="verdict" role="status" className="mt-6 flex items-center gap-2 text-sm font-medium">
        {turn.chosen !== null && (
          <>
            <Verdict aria-hidden="true" className="size-4 shrink-0" />
            {right ? "Correct" : "Not quite"}
          </>
        )}
        <span className="sr-only">
          {turn.chosen !== null && ". "}The answer is {turn.options[turn.answer]}.
        </span>
      </p>

      <ul className="mt-3 space-y-2">
        {turn.options.map((option, index) => {
          const answer = index === turn.answer;
          const picked = index === turn.chosen;
          const Mark = answer ? Check : X;
          return (
            <li
              key={index}
              className={`flex items-start gap-3 rounded-2xl border bg-card px-3 py-2.5 text-sm ${
                answer ? "border-foreground/40" : "border-border text-muted-foreground"
              }`}
            >
              <span className={NUMBER}>{index + 1}</span>
              <div className="min-w-0 flex-1">
                <p className="wrap-break-word">{option}</p>
                {(answer || picked) && (
                  <p className="mt-1 flex items-center gap-1 text-xs font-medium text-foreground">
                    <Mark aria-hidden="true" className="size-3.5 shrink-0" />
                    {answer ? (picked ? "Your pick, correct" : "Correct answer") : "Your pick"}
                  </p>
                )}
              </div>
            </li>
          );
        })}
      </ul>

      <p
        id="explanation"
        className="mt-4 text-pretty wrap-break-word text-sm text-muted-foreground"
      >
        {turn.explanation}
      </p>

      <div className="mt-6 flex justify-end">
        <button
          id="continue"
          type="button"
          aria-describedby="verdict explanation"
          // Continue lands where the answer button was, so the second click of
          // a double-click must not skip the explanation.
          onClick={(event) => {
            if (event.detail <= 1) onContinue();
          }}
          className={PRIMARY}
        >
          Continue
        </button>
      </div>
    </>
  );
}

function Review({
  goal,
  turns,
  conclusion,
  onStartOver,
}: {
  goal: string;
  turns: Turn[];
  conclusion: Conclusion;
  onStartOver: () => void;
}) {
  const router = useRouter();
  const { getToken } = useAuth();
  const [rows, setRows] = useState<Row[]>(() =>
    conclusion.roadmap.map((topic, index) => ({
      id: `step-${index + 1}`,
      title: topic.title,
      body: topic.objective,
      known: topic.known,
    })),
  );
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const nextId = useRef(conclusion.roadmap.length + 1);
  const focusAfter = useRef<string | null>(null);

  useEffect(() => {
    if (!focusAfter.current) return;
    document.getElementById(focusAfter.current)?.focus();
    focusAfter.current = null;
  }, [rows]);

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
    setRows([...rows, { id, title: "", body: "", known: false }]);
  }

  async function save() {
    setSaving(true);
    setFailed(false);
    try {
      const project = await post<{ id: string }>(await getToken(), "/api/projects", {
        title: conclusion.title,
        goal,
        roadmap: topicsFrom(rows),
        diagnostic: { summary: conclusion.summary, strands: conclusion.strands, turns },
      });
      router.push(`/dashboard/projects/${project.id}`);
      router.refresh();
    } catch {
      setFailed(true);
      setSaving(false);
    }
  }

  const blocked = blockedReason(rows);

  return (
    <>
      <p className="mt-3 text-pretty text-sm text-muted-foreground">
        This is a draft. Nothing is saved until you start.
      </p>

      <h2 className="mt-8 text-sm font-medium">What the quiz found</h2>
      <p className="mt-2 text-pretty wrap-break-word text-sm text-muted-foreground">
        {conclusion.summary}
      </p>
      <dl className="mt-4 space-y-3">
        {conclusion.strands.map((strand, index) => (
          <div key={index}>
            <dt className="wrap-break-word text-sm font-medium">{strand.strand}</dt>
            <dd className="mt-0.5 text-pretty wrap-break-word text-sm text-muted-foreground">
              {strand.assessment}
            </dd>
          </div>
        ))}
      </dl>

      <h2 className="mt-8 text-sm font-medium">Your roadmap</h2>
      <p className="mt-2 text-pretty text-sm text-muted-foreground">
        Rename, reorder, remove, or add topics.
      </p>
      <ol className="mt-4 space-y-2">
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
                  onChange={(event) =>
                    setRows(
                      rows.map((other) =>
                        other.id === row.id ? { ...other, title: event.target.value } : other,
                      ),
                    )
                  }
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

              <div className="mt-1 flex flex-wrap items-start justify-between gap-x-3 gap-y-1 px-2 pb-1 text-xs text-muted-foreground">
                <p className="min-w-0 flex-1 basis-56 wrap-break-word">{row.body}</p>
                <span className="flex shrink-0 items-center gap-1 font-medium">
                  {row.known && <Check aria-hidden="true" className="size-3.5" />}
                  {row.known ? "Already solid" : "To learn"}
                </span>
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
          className={PRIMARY}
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
