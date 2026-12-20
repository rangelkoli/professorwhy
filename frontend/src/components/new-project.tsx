"use client";

import { useAuth } from "@clerk/nextjs";
import { ArrowDown, ArrowUp, Check, ExternalLink, LoaderCircle, Plus, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { Fragment, useCallback, useEffect, useRef, useState } from "react";

import {
  blockedReason,
  host,
  rowsFrom,
  runs,
  topicsFrom,
  type Answer,
  type Clarify,
  type Conclusion,
  type Confidence,
  type Depth,
  type Quiz,
  type Reply,
  type RoadmapTopic,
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

const RING = "outline-none focus-visible:ring-3 focus-visible:ring-ring";
const CHIP = `rounded-full border border-border px-3 py-1 text-xs text-muted-foreground transition-colors hover:border-foreground/25 hover:text-foreground ${RING}`;
const TEXT_BUTTON = `rounded-full text-muted-foreground underline-offset-4 transition-colors hover:text-foreground hover:underline ${RING}`;
const ICON_BUTTON = `flex size-8 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-muted-foreground ${RING}`;
const PRIMARY = `inline-flex items-center gap-2 rounded-full bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-[opacity,transform] hover:opacity-90 active:scale-95 disabled:bg-muted disabled:text-muted-foreground/60 disabled:hover:opacity-100 disabled:active:scale-100 ${RING}`;
const NUMBER =
  "flex size-6 shrink-0 items-center justify-center rounded-full border border-border text-xs tabular-nums text-muted-foreground";
const FIELD = `mt-2 w-full rounded-2xl border border-border bg-card px-3 py-2 text-sm transition-colors placeholder:text-muted-foreground/70 focus-visible:border-foreground/25 ${RING}`;

function DepthToggle({
  value,
  onChange,
  disabled = false,
}: {
  value: Depth;
  onChange: (depth: Depth) => void;
  disabled?: boolean;
}) {
  return (
    <div
      role="group"
      aria-label="Lesson depth"
      className="inline-flex shrink-0 rounded-full border border-border bg-muted/40 p-0.5 text-xs"
    >
      {(
        [
          ["standard", "Standard"],
          ["in_depth", "In depth"],
        ] as const
      ).map(([option, label]) => {
        const on = value === option;
        return (
          <button
            key={option}
            type="button"
            aria-pressed={on}
            disabled={disabled}
            onClick={() => onChange(option)}
            className={`rounded-full px-3 py-1 font-medium transition-colors disabled:opacity-60 ${RING} ${
              on
                ? "bg-card text-foreground shadow-[0_1px_2px_rgba(0,0,0,0.04)]"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            {label}
          </button>
        );
      })}
    </div>
  );
}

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

function Prose({ text, focusable = true }: { text: string; focusable?: boolean }) {
  const parts = runs(text);
  const hasBlock = parts.some((run) => run[0].kind === "code" && run[0].block);
  return parts.map((run, i) => {
    if (run[0].kind === "code" && run[0].block)
      return (
        <code
          key={i}
          tabIndex={focusable ? 0 : undefined}
          className="my-3 block overflow-x-auto rounded-xl bg-muted px-4 py-3 font-mono text-sm font-normal leading-6 tracking-normal text-foreground whitespace-pre outline-none focus-visible:ring-3 focus-visible:ring-ring first:mt-0 last:mb-0"
        >
          {run[0].text}
        </code>
      );
    const body = run.map((piece, j) =>
      piece.kind === "code" ? (
        <code
          key={j}
          className="rounded bg-muted px-1 font-mono text-[0.9em] font-normal tracking-normal"
        >
          {piece.text}
        </code>
      ) : (
        <span key={j}>{piece.text}</span>
      ),
    );
    return hasBlock ? (
      <span key={i} className="block text-balance">
        {body}
      </span>
    ) : (
      <Fragment key={i}>{body}</Fragment>
    );
  });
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
  const [depth, setDepth] = useState<Depth>("standard");
  const [phase, setPhase] = useState<Phase>({ kind: "goal" });
  const [confidence, setConfidence] = useState<Confidence | null>(null);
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
    setConfidence(null);
  }

  const [eyebrow, title] = headingFor(phase);

  return (
    <div className="flex flex-1 flex-col items-center pb-16">
      <div className="my-auto w-full max-w-xl">
        <p
          id="new-project-eyebrow"
          className="text-sm text-muted-foreground"
        >
          {eyebrow}
        </p>
        <h1
          key={focusKey}
          ref={heading}
          id="new-project-heading"
          aria-describedby="new-project-eyebrow"
          tabIndex={-1}
          className={`mt-1.5 scroll-mt-14 text-balance wrap-break-word font-semibold tracking-tight outline-none ${
            view === "reveal" || view === "quiz" || view === "clarify"
              ? "text-xl md:text-2xl"
              : "text-3xl md:text-4xl"
          }`}
        >
          <Prose text={title} />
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
                <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 pl-2">
                  <DepthToggle value={depth} onChange={setDepth} />
                  <span className="hidden text-xs text-muted-foreground/70 sm:inline">
                    Enter to continue
                  </span>
                </div>
                <button
                  type="submit"
                  aria-label="Continue"
                  disabled={!goal.trim()}
                  className={`flex size-8 items-center justify-center rounded-full bg-primary text-primary-foreground transition-[opacity,transform] hover:opacity-90 active:scale-95 disabled:bg-muted disabled:text-muted-foreground/60 disabled:hover:opacity-100 disabled:active:scale-100 ${RING}`}
                >
                  <ArrowUp className="size-4" />
                </button>
              </div>
            </form>

            <p className="mt-2 px-1 text-xs text-muted-foreground">
              {depth === "in_depth"
                ? "Splits your roadmap into single-topic lessons, each with a deeper lesson."
                : "One lesson per roadmap topic."}
            </p>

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
            confidence={confidence}
            onConfidence={setConfidence}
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
            depth={depth}
            onDepthChange={setDepth}
            onStartOver={startOver}
          />
        )}
      </div>
    </div>
  );
}

function Probe({
  phase: { turns, skip, next, reveal },
  confidence,
  onConfidence,
  onAsk,
  onContinue,
  onStartOver,
}: {
  phase: Probing;
  confidence: Confidence | null;
  onConfidence: (value: Confidence) => void;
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
      confidence={confidence}
      onConfidence={onConfidence}
      onAnswer={(turn) => onAsk([...turns, turn], false, turn.kind === "quiz")}
      onSkip={() => onAsk(turns.filter((turn) => turn.kind === "clarify"), true, false)}
    />
  );
}

function Question({
  next,
  confidence,
  onConfidence,
  onAnswer,
  onSkip,
}: {
  next: Clarify | Quiz;
  confidence: Confidence | null;
  onConfidence: (value: Confidence) => void;
  onAnswer: (turn: Turn) => void;
  onSkip: () => void;
}) {
  const [chosen, setChosen] = useState<number | null>(null);
  const [carried, setCarried] = useState(true);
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
            className="relative flex cursor-pointer items-start gap-3 rounded-2xl border border-border bg-card px-3 py-2.5 text-sm transition-colors hover:border-foreground/25 has-checked:border-foreground/40 has-checked:bg-muted/40 has-focus-visible:ring-3 has-focus-visible:ring-ring"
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
            <span className="min-w-0 flex-1 wrap-break-word leading-6">
              <Prose text={option} focusable={false} />
            </span>
          </label>
        ))}
      </div>

      <p className="mt-3 text-xs text-muted-foreground">Press 1 to {count} to pick</p>

      {next.kind === "quiz" && (
        <button
          type="button"
          onClick={() => {
            const unknown: Answer = { chosen: null, confidence: null, reasoning: "" };
            onAnswer({ ...next, ...unknown });
          }}
          className={`mt-4 ${CHIP}`}
        >
          I don&apos;t know
        </button>
      )}

      {next.kind === "quiz" ? (
        <>
          <fieldset
            disabled={chosen === null}
            className="mt-6 min-w-0 transition-opacity disabled:pointer-events-none disabled:opacity-50"
          >
            <legend className="text-sm font-medium">
              How sure are you that your pick is right?
              {confidence !== null && carried && (
                <span className="block text-xs font-normal text-muted-foreground">
                  Kept from your last answer
                </span>
              )}
            </legend>
            <div className="mt-2 flex flex-wrap gap-2">
              {CONFIDENCE.map(([value, label]) => (
                <label
                  key={value}
                  className="relative cursor-pointer rounded-full border border-border px-3 py-1.5 text-xs text-muted-foreground transition-colors hover:border-foreground/25 hover:text-foreground has-checked:border-primary has-checked:bg-primary has-checked:text-primary-foreground has-focus-visible:ring-3 has-focus-visible:ring-ring"
                >
                  <input
                    type="radio"
                    name="confidence"
                    checked={confidence === value}
                    onChange={() => {
                      onConfidence(value);
                      setCarried(false);
                    }}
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
                <p className="wrap-break-word leading-6">
                  <Prose text={option} focusable={false} />
                </p>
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
        <Prose text={turn.explanation} />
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
  depth,
  onDepthChange,
  onStartOver,
}: {
  goal: string;
  turns: Turn[];
  conclusion: Conclusion;
  depth: Depth;
  onDepthChange: (depth: Depth) => void;
  onStartOver: () => void;
}) {
  const router = useRouter();
  const { getToken } = useAuth();
  const [rows, setRows] = useState<Row[]>(() => rowsFrom(conclusion.roadmap));
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const [expanded, setExpanded] = useState<RoadmapTopic[] | null>(null);
  const [expanding, setExpanding] = useState(false);
  const [expandError, setExpandError] = useState(false);
  const expandedRef = useRef<RoadmapTopic[] | null>(null);
  const expandingRef = useRef(false);
  const mounted = useRef(true);
  const nextId = useRef(conclusion.roadmap.length + 1);
  const focusAfter = useRef<string | null>(null);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const expand = useCallback(async () => {
    if (expandedRef.current) {
      nextId.current = expandedRef.current.length + 1;
      setRows(rowsFrom(expandedRef.current));
      return;
    }
    if (expandingRef.current) return;
    expandingRef.current = true;
    setExpanding(true);
    setExpandError(false);
    try {
      const token = await getToken();
      const data = await post<{ roadmap: RoadmapTopic[] }>(token, "/api/roadmap/expand", {
        goal,
        roadmap: conclusion.roadmap,
      });
      expandedRef.current = data.roadmap;
      if (mounted.current) {
        setExpanded(data.roadmap);
        nextId.current = data.roadmap.length + 1;
        setRows(rowsFrom(data.roadmap));
      }
    } catch {
      if (mounted.current) setExpandError(true);
    } finally {
      expandingRef.current = false;
      if (mounted.current) setExpanding(false);
    }
  }, [getToken, goal, conclusion.roadmap]);

  useEffect(() => {
    if (depth === "in_depth" && !expandedRef.current) void expand();
  }, [depth, expand]);

  function changeDepth(next: Depth) {
    if (next === depth || expanding || saving) return;
    setExpandError(false);
    onDepthChange(next);
    if (next === "standard") {
      nextId.current = conclusion.roadmap.length + 1;
      setRows(rowsFrom(conclusion.roadmap));
    } else if (expandedRef.current) {
      nextId.current = expandedRef.current.length + 1;
      setRows(rowsFrom(expandedRef.current));
    }
  }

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
    const removed = rows[index];
    const next = rows
      .filter((_, position) => position !== index)
      .map((row) => {
        if (!row.requires.includes(removed.id)) return row;
        const requires = [
          ...new Set(row.requires.flatMap((id) => (id === removed.id ? removed.requires : [id]))),
        ];
        return { ...row, requires };
      });
    const neighbour = next[index] ?? next[index - 1];
    focusAfter.current = neighbour ? `${neighbour.id}-title` : "add-topic";
    setRows(next);
  }

  function add() {
    const id = `step-${nextId.current++}`;
    const last = rows[rows.length - 1];
    focusAfter.current = `${id}-title`;
    setRows([
      ...rows,
      { id, title: "", body: "", known: false, requires: last ? [last.id] : [], sources: [] },
    ]);
  }

  async function save() {
    setSaving(true);
    setFailed(false);
    try {
      const project = await post<{ id: string }>(await getToken(), "/api/projects", {
        title: conclusion.title,
        goal,
        depth,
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
  const waiting = depth === "in_depth" && expanded === null;
  const startBlocked = blocked !== null || saving || expanding || waiting;

  return (
    <>
      <p className="mt-3 text-pretty text-sm text-muted-foreground">
        This is a draft. Nothing is saved until you start.
      </p>

      <h2 className="mt-8 text-sm font-medium">What the quiz found</h2>
      <p className="mt-2 text-pretty wrap-break-word text-sm text-muted-foreground">
        <Prose text={conclusion.summary} focusable={false} />
      </p>
      <dl className="mt-4 space-y-3">
        {conclusion.strands.map((strand, index) => (
          <div key={index}>
            <dt className="wrap-break-word text-sm font-medium">
              <Prose text={strand.strand} focusable={false} />
            </dt>
            <dd className="mt-0.5 text-pretty wrap-break-word text-sm text-muted-foreground">
              <Prose text={strand.assessment} focusable={false} />
            </dd>
          </div>
        ))}
      </dl>

      <div className="mt-8 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-medium">Your roadmap</h2>
        <DepthToggle value={depth} onChange={changeDepth} disabled={expanding || saving} />
      </div>
      <p className="mt-2 text-pretty text-sm text-muted-foreground">
        {depth === "in_depth"
          ? "Each topic is one focused lesson. Rename, reorder, remove, or add topics."
          : "This is the path, in order. Rename, reorder, remove, or add topics."}
      </p>
      <p className="mt-1 text-xs text-muted-foreground">Changing depth replaces edits to this list.</p>
      {waiting && !expandError ? (
        <p role="status" className="mt-4 flex items-center gap-2 text-sm text-muted-foreground">
          <LoaderCircle aria-hidden="true" className="size-4 shrink-0 motion-safe:animate-spin" />
          Expanding your roadmap into single-topic lessons…
        </p>
      ) : waiting && expandError ? (
        <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
          <p role="alert" className="text-destructive">
            Could not expand the roadmap.
          </p>
          <button type="button" onClick={() => void expand()} className={TEXT_BUTTON}>
            Try again
          </button>
        </div>
      ) : (
        <>
      <ol className="mt-4">
        {rows.map((row, index) => {
          const name = row.title.trim() || `topic ${index + 1}`;
          const last = index === rows.length - 1;
          const buildsOn = [
            ...new Set(
              row.requires
                .map((id) => rows.findIndex((other) => other.id === id))
                .filter((position) => position >= 0 && position < index)
                .map((position) => position + 1),
            ),
          ].sort((a, b) => a - b);
          return (
            <li key={row.id} className="flex gap-3">
              <div aria-hidden="true" className="flex w-6 shrink-0 flex-col items-center">
                <span
                  className={`mt-3 flex size-6 shrink-0 items-center justify-center rounded-full border text-xs tabular-nums ${
                    row.known
                      ? "border-emerald-600 bg-emerald-600 text-white"
                      : "border-border text-muted-foreground"
                  }`}
                >
                  {index + 1}
                </span>
                <span
                  className={`mt-1 w-px flex-1 ${
                    last
                      ? "border-l border-dashed border-border"
                      : "-mb-3 bg-border"
                  }`}
                />
              </div>

              <div
                className={`min-w-0 flex-1 rounded-2xl border p-2 shadow-[0_1px_3px_rgba(0,0,0,0.03)] ${
                  row.known ? "bg-muted/30" : "bg-card"
                } ${last ? "" : "mb-3"} ${
                  row.title.trim() ? "border-border" : "border-destructive/50"
                }`}
              >
                <div className="flex items-start gap-1">
                  <textarea
                    id={`${row.id}-title`}
                    value={row.title}
                    rows={1}
                    onChange={(event) =>
                      setRows(
                        rows.map((other) =>
                          other.id === row.id
                            ? { ...other, title: event.target.value.replace(/\s*\n\s*/g, " ") }
                            : other,
                        ),
                      )
                    }
                    onKeyDown={(event) => {
                      if (event.key === "Enter") event.preventDefault();
                    }}
                    maxLength={200}
                    placeholder="Topic title"
                    aria-label={`Title of topic ${index + 1}`}
                    aria-invalid={!row.title.trim()}
                    className={`field-sizing-content max-h-24 min-h-8 min-w-0 flex-1 resize-none rounded-lg bg-transparent px-2 py-1.5 text-sm leading-5 font-medium transition-colors [scrollbar-width:thin] placeholder:font-normal placeholder:text-muted-foreground/70 hover:bg-muted/60 focus-visible:bg-transparent ${RING}`}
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
                  <p
                    className={`min-w-0 flex-1 basis-56 wrap-break-word ${
                      row.body ? "" : "text-muted-foreground/70"
                    }`}
                  >
                    {row.body || "No objective yet"}
                  </p>
                  {row.known && (
                    <span className="flex shrink-0 items-center gap-1 font-medium text-emerald-700 dark:text-emerald-400">
                      <Check aria-hidden="true" className="size-3.5" />
                      Already solid
                    </span>
                  )}
                </div>
                {buildsOn.length > 0 && (
                  <p className="px-2 pb-1 text-xs text-muted-foreground">
                    Builds on {buildsOn.join(", ")}
                  </p>
                )}
                {row.sources.length > 0 && (
                  <ul aria-label={`Sources for ${name}`} className="flex flex-wrap gap-x-3 gap-y-0.5 px-2 pb-1.5 text-xs">
                    {row.sources.map((source) => (
                      <li key={source.url} className="min-w-0">
                        <a
                          href={source.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          title={source.title}
                          className="inline-flex max-w-full items-center gap-1 text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring focus-visible:outline-none"
                        >
                          <ExternalLink aria-hidden="true" className="size-3 shrink-0" />
                          <span className="truncate">{host(source.url)}</span>
                          <span className="sr-only"> (opens in new tab)</span>
                        </a>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </li>
          );
        })}
      </ol>

      <div className="flex gap-3">
        <div aria-hidden="true" className="flex w-6 shrink-0 justify-center">
          <span className="h-6 w-px border-l border-dashed border-border" />
        </div>
        <button
          id="add-topic"
          type="button"
          onClick={add}
          className={`inline-flex items-center gap-1 self-start mt-2 ${CHIP}`}
        >
          <Plus className="size-3.5" />
          Add topic
        </button>
      </div>
        </>
      )}

      <div className="mt-8 flex flex-wrap items-center justify-between gap-3">
        <button type="button" onClick={onStartOver} className={`text-sm ${TEXT_BUTTON}`}>
          Start over
        </button>
        <button
          type="button"
          disabled={startBlocked}
          aria-describedby={blocked ? "start-hint" : undefined}
          onClick={() => void save()}
          aria-busy={saving}
          className={PRIMARY}
        >
          {saving && (
            <LoaderCircle aria-hidden="true" className="size-4 shrink-0 motion-safe:animate-spin" />
          )}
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
