"use client";

import { useAuth } from "@clerk/nextjs";
import {
  Controls,
  Handle,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type Edge,
  type EdgeProps,
  type Node,
  type NodeProps,
} from "@xyflow/react";
import "@xyflow/react/style.css";
import { ArrowLeft, ArrowRight, Check as CheckIcon, LoaderCircle, NotebookPen } from "lucide-react";
import { useRouter } from "next/navigation";
import { createPortal } from "react-dom";
import {
  Component,
  createContext,
  Fragment,
  memo,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { BoardPlayer } from "@/components/board";
import { DueLabel } from "@/components/due-label";
import LessonMarkdown from "@/components/lesson-markdown";
import MathText from "@/components/math-text";
import { ProjectIllustration } from "@/components/project-illustration";
import { preloadNoteEditor } from "@/components/project-notes";
import { ProjectNotesDrawer } from "@/components/project-notes-drawer";
import { SceneView } from "@/components/scene";
import { compilePattern } from "@/lib/patterns";
import { hasBeats, isPatternScene } from "@/lib/scene";
import { warmBeats } from "@/lib/tts";
import { LessonPreparation } from "@/components/lesson-preparation";
import { Button } from "@/components/ui/button";
import {
  completeTopic,
  draftLessonStream,
  gradeTeachBack,
  saveCheckAttempt,
  draftSectionIndex,
  hasCards,
  sectionsOf,
  suggestions,
  type Confidence,
  type AskCard,
  type Lesson,
  type LessonCheck,
  type LessonDraft,
  type LessonPart,
  type LessonSection,
  type LessonSpeed,
  type LessonTopic,
  type TeachBackIdea,
  type TeachBackResult,
} from "@/lib/lessons";
import type { Depth } from "@/lib/probe";

type State =
  | { kind: "loading" }
  | { kind: "error"; message: string }
  | { kind: "drafting"; lesson: LessonDraft }
  | { kind: "ready"; lesson: Lesson };

/** What the learner picked to ask about: the words, and the line they came from. */
export type Selection = { key: string; part: string; context?: string };

/** One question in a doubt thread, and the answer as it arrives. */
export type AskTurn = {
  question: string;
  answer: string;
  done: boolean;
  error?: string;
  card?: AskCard;
  explain?: boolean;
  prose?: string;
};

/** One doubt thread on the board: a question and its follow-ups. */
export type Ask = {
  id: number;
  section: number;
  turns: AskTurn[];
};

/** What the ask endpoint needs to know about the card the learner is on. */
export type AskContext = { card: AskCard; prose?: string };

// The lesson as a chain of cards: the header, one per part, then the quiz, then whatever was asked.
// `position` is the index the learner has reached; cards past it are not on the board yet.
type Card =
  | { kind: "header" }
  | { kind: "part"; index: number }
  | { kind: "check"; index: number }
  | { kind: "ask"; index: number };

// While the model writes, a card exists as soon as its content has arrived whole; the quiz waits for
// the validated lesson, because its options are shuffled server-side.
function cardsOf(lesson: LessonSection, done: boolean, asks: number): Card[] {
  const cards: Card[] = [];
  if (lesson.objective || lesson.misconception) cards.push({ kind: "header" });
  lesson.parts.forEach((_, index) => cards.push({ kind: "part", index }));
  if (done) {
    if (lesson.check.length === 0) cards.push({ kind: "check", index: 0 });
    else lesson.check.forEach((_, index) => cards.push({ kind: "check", index }));
  }
  for (let index = 0; index < asks; index++) cards.push({ kind: "ask", index });
  return cards;
}

const CARD_WIDTH = 920;
const CARD_GAP = 96;
const GUTTER = 44;
const MARGIN = 32;
const MOVE_MS = 450;
// The bar floats above the dock with a little space; keep the current card clear of it.
const BAR_CLEARANCE = 52;
const REDUCED = "(prefers-reduced-motion: reduce)";
const cardId = (index: number) => `card-${index}`;

// Room a card gets until it is drawn and measured. A close guess keeps the board from jumping; the
// only unmeasured card is always the newest one, at the end of the chain.
function estimate(card: Card, lesson: LessonSection) {
  if (card.kind === "header") return 340;
  if (card.kind === "check") return 420;
  if (card.kind === "ask") return 240;
  const part = lesson.parts[card.index];
  return (
    120 +
    (part.scene ? (hasBeats(part.scene) ? 600 : 300) : 0) +
    (part.teachBack ? 130 : 0)
  );
}

/** A check answer counts once the learner says how sure they are. */
type Answer = { choice: number; confidence?: Confidence };

const CONFIDENCE: { value: Confidence; label: string }[] = [
  { value: "guessing", label: "Guessing" },
  { value: "fairly_sure", label: "Fairly sure" },
  { value: "certain", label: "Certain" },
];

/** What the cards need to know about asking: the pick, and how to change it or ask about it. */
type TeachBackState = { loading: boolean; error?: string; result?: TeachBackResult };

type Stage = {
  selection: Selection | null;
  onSelect?: (selection: Selection | null) => void;
  onAsk?: (question: string) => void;
  onExplain?: (ask: Ask) => void;
  asks: Ask[];
  section: number;
  artwork?: { projectId: string; topicId: string };
  picked: Record<number, Answer>;
  onPick: (question: number, option: number) => void;
  onCommit: (question: number, choice: number, confidence: Confidence) => void;
  teachBack: Record<number, string>;
  onTeachBack: (part: number, value: string) => void;
  teachBackGrades: Record<number, TeachBackState>;
  onTeachBackSubmit: (part: number) => void;
  peeked: boolean;
  onPeek: (peeked: boolean) => void;
};

const NONE = {};

/** Runs `work` when the browser is idle; returns a cancel. */
function whenIdle(work: () => void): () => void {
  if (typeof requestIdleCallback === "function") {
    const id = requestIdleCallback(work, { timeout: 2000 });
    return () => cancelIdleCallback(id);
  }
  const id = setTimeout(work, 200);
  return () => clearTimeout(id);
}

const StageContext = createContext<Stage>({
  selection: null,
  asks: [],
  section: 0,
  picked: {},
  onPick: () => {},
  onCommit: () => {},
  teachBack: {},
  onTeachBack: () => {},
  teachBackGrades: {},
  onTeachBackSubmit: () => {},
  peeked: false,
  onPeek: () => {},
});

// Drawn in a stretched 100 by 100 box, so it needs no measuring. The loop a marker draws around the
// words that were picked.
const LOOP = "M 9 3 C 40 -2, 88 -3, 97 9 C 102 32, 102 78, 95 93 C 72 102, 22 102, 4 94 C -2 74, -3 22, 3 8 C 5 3, 10 1, 17 0";

function MarkerLoop() {
  return (
    <svg aria-hidden="true" viewBox="0 0 100 100" preserveAspectRatio="none" className="board-loop">
      <path d={LOOP} />
    </svg>
  );
}

/** Words on the board the learner can pick to ask about. Without an ask handler they are plain text. */
function Selectable({
  id,
  part,
  context,
  children,
}: {
  id: string;
  part: string;
  context?: string;
  children: ReactNode;
}) {
  const { selection, onSelect } = useContext(StageContext);
  if (!onSelect) return <>{children}</>;
  const picked = selection?.key === id;
  return (
    <button
      type="button"
      aria-pressed={picked}
      onClick={() => {
        // Selecting words to copy is not picking the part.
        if (!window.getSelection()?.isCollapsed) return;
        onSelect(picked ? null : { key: id, part, context });
      }}
      className="board-part"
    >
      {picked && <MarkerLoop />}
      {children}
    </button>
  );
}

const LETTERS = "ABCDEFGH";
const TICK = "M 3.5 13 C 6 14.5, 8 17, 9.5 20 C 12 13.5, 16 7.5, 21 3.5";
const CROSS = "M 4.5 4 C 9 9, 15 15, 20 20.5 M 19.5 4 C 14 9.5, 9.5 15, 4 20";
const ARROW = "M 2 8 C 8 7, 14 9, 20 8 M 14.5 3 C 16.5 5, 18.5 6.5, 20 8 C 18.5 9.5, 16.5 11, 14.5 13";

export function Check({
  questions,
  index,
  next,
}: {
  questions: LessonSection["check"];
  index: number;
  next: string[];
}) {
  const { onAsk, section, artwork, picked, onPick, onCommit } = useContext(StageContext);
  const q = index;
  const question = questions[q];
  const choice = picked[q]?.choice;
  const confidence = picked[q]?.confidence;
  const answered = confidence !== undefined;
  const correct = question !== undefined && choice === question.answer;
  const last = q >= questions.length - 1;

  return (
    <section aria-labelledby={`check-heading-${q}`}>
      <h2
        id={`check-heading-${q}`}
        className={q === 0 ? "board-question" : "sr-only"}
      >
        Check yourself
      </h2>
      {q === 0 && (
        <p className="board-note mb-6 text-[15px] opacity-70">
          Not a gate. Pick an answer, then say how sure you are.
        </p>
      )}
      {question && (
        <>
          <span className="board-number">
            Question {q + 1} of {questions.length}
          </span>
          <p id={`check-${q}-q`} className="board-question text-pretty">
            <MathText>{question.question}</MathText>
          </p>
          <div role="group" aria-labelledby={`check-${q}-q`} className="board-choices">
            {question.options.map((option, o) => {
              const right = answered && o === question.answer;
              const wrong = answered && o === choice && !correct;
              const state = right ? (o === choice ? "is-right" : "is-revealed") : wrong ? "is-wrong" : "";
              return (
                <button
                  key={o}
                  type="button"
                  disabled={answered}
                  aria-pressed={o === choice}
                  onClick={() => onPick(q, o)}
                  className={`board-choice ${state}`}
                >
                  <span aria-hidden="true" className="board-choice-key">
                    {LETTERS[o]}
                  </span>
                  <span className="board-choice-text">
                    <MathText>{option}</MathText>
                  </span>
                  {(right || wrong) && (
                    <svg aria-hidden="true" viewBox="0 0 24 24" className="board-choice-mark">
                      <path pathLength={1} d={right ? TICK : CROSS} />
                    </svg>
                  )}
                  {right && <span className="sr-only"> (the correct answer)</span>}
                </button>
              );
            })}
          </div>
          {choice !== undefined && (
            <div role="group" aria-label="How sure are you?" className="board-confidence">
              <span className="board-confidence-label">How sure are you?</span>
              {CONFIDENCE.map(({ value, label }) => (
                <button
                  key={value}
                  type="button"
                  disabled={answered}
                  aria-pressed={value === confidence}
                  onClick={() => onCommit(q, choice, value)}
                  className="board-choice"
                >
                  {label}
                </button>
              ))}
            </div>
          )}
          <div aria-live="polite">
            {answered && (
              <>
                <Selectable
                  id={`check-${section}-${q}`}
                  part={question.explanation}
                  context={question.question}
                >
                  <p className={`board-note board-verdict ${correct ? "is-right" : "is-wrong"}`}>
                    {!correct && confidence === "certain" && (
                      <>
                        <strong>You were sure, so this one&rsquo;s worth a second look.</strong>{" "}
                      </>
                    )}
                    <strong className={correct ? "marker-green" : "marker-red"}>
                      {correct ? "Right." : "Not quite."}
                    </strong>{" "}
                    <MathText>{question.explanation}</MathText>
                  </p>
                </Selectable>
                {artwork && (
                  <ProjectIllustration {...artwork} className="mt-3 size-24 object-contain" />
                )}
              </>
            )}
          </div>
        </>
      )}
      {last && onAsk && (
        <nav aria-labelledby={`next-heading-${q}`} className="board-next">
          <h3 id={`next-heading-${q}`} className="board-next-heading">
            Where to next?
          </h3>
          <ul>
            {next.map((suggestion) => (
              <li key={suggestion}>
                <button type="button" className="board-next-link" onClick={() => onAsk(suggestion)}>
                  <svg aria-hidden="true" viewBox="0 0 22 16" className="board-next-arrow">
                    <path d={ARROW} />
                  </svg>
                  <span className="board-next-text">{suggestion}</span>
                </button>
              </li>
            ))}
          </ul>
        </nav>
      )}
    </section>
  );
}

const TEACHBACK_STATUS: Record<TeachBackIdea["status"], string> = {
  present: "Present",
  missing: "Missing",
  contradicted: "Contradicted",
};

export function TeachBackFeedback({ result }: { result: TeachBackResult }) {
  return (
    <div role="status" aria-live="polite" className="mt-3">
      <p className="board-note">
        <strong className={result.score === 100 ? "marker-green" : "marker-red"}>
          Score: {result.score}%
        </strong>
      </p>
      <ul className="mt-1 space-y-1 text-sm">
        {result.ideas.map((item, index) => (
          <li key={index} className="flex gap-2">
            <span
              className={`shrink-0 font-medium ${
                item.status === "present" ? "marker-green" : "marker-red"
              }`}
            >
              {TEACHBACK_STATUS[item.status]}
            </span>
            <span className="text-pretty">
              <LessonMarkdown inline>{item.idea}</LessonMarkdown>
            </span>
          </li>
        ))}
      </ul>
      {result.followUp && (
        <p className="board-note mt-2">
          <strong className="marker-blue">One thing to think about:</strong>{" "}
          <LessonMarkdown inline>{result.followUp}</LessonMarkdown>
        </p>
      )}
    </div>
  );
}

function PartBody({ part, index, current, intro }: { part: LessonPart; index: number; current: boolean; intro: ReactNode }) {
  const {
    section,
    teachBack,
    onTeachBack,
    teachBackGrades,
    onTeachBackSubmit,
    peeked,
    onPeek,
  } = useContext(StageContext);
  const id = `part-${section}-${index}`;
  const grade = teachBackGrades[index];
  const value = teachBack[index] ?? "";
  return (
    <div className={`board-row ${part.scene ? "has-drawing" : ""}`}>
      <div className="board-notes">
        <span className="board-number">{String(index + 1).padStart(2, "0")}</span>
        <Selectable id={id} part={part.prose}>
          <p className="text-pretty">
            <MathText>{part.prose}</MathText>
          </p>
        </Selectable>
        {intro}
        {part.teachBack && (
          <div className="mt-5">
            <Selectable id={`${id}-teach`} part={part.teachBack} context={part.prose}>
              <span className="block text-pretty">
                <MathText>{part.teachBack}</MathText>
              </span>
            </Selectable>
            <label className="block">
              <span className="sr-only">
                <MathText>{part.teachBack}</MathText>
              </span>
              <textarea
                rows={3}
                value={value}
                onChange={(event) => onTeachBack(index, event.target.value)}
                placeholder="Write it in your own words."
                className="board-input mt-2"
              />
            </label>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                disabled={!value.trim() || grade?.loading}
                onClick={() => onTeachBackSubmit(index)}
              >
                {grade?.loading ? "Grading…" : "Check explanation"}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                aria-pressed={peeked}
                title={peeked ? "Hide earlier cards" : "Show earlier cards"}
                onClick={() => onPeek(!peeked)}
              >
                Peek
              </Button>
            </div>
            {grade?.error && (
              <p role="alert" className="board-note marker-red mt-2">
                {grade.error}
              </p>
            )}
            {grade?.result && <TeachBackFeedback result={grade.result} />}
          </div>
        )}
      </div>
      {part.scene && (
        <div className="board-drawing">
          {hasBeats(part.scene) ? (
            <BoardPlayer scene={part.scene} active={current} />
          ) : (
            <SceneView scene={part.scene} active={current} className="block max-w-full" />
          )}
        </div>
      )}
    </div>
  );
}

function AskCard({ ask }: { ask: Ask }) {
  const { onExplain } = useContext(StageContext);
  const last = ask.turns[ask.turns.length - 1];
  const canExplain =
    Boolean(onExplain) &&
    last?.card !== undefined &&
    last.card !== "instruction" &&
    last.done &&
    !last.error &&
    !last.explain;
  return (
    <article aria-busy={ask.turns.some((turn) => !turn.done)}>
      {ask.turns.map((turn, index) => (
        <div key={index} className={index > 0 ? "mt-6" : undefined}>
          <h2 className="board-question marker-blue">
            <MathText>{turn.question}</MathText>
          </h2>
          {turn.answer ? (
            <p className="whitespace-pre-wrap text-pretty">
              <MathText>{turn.answer}</MathText>
            </p>
          ) : turn.error ? null : (
            <p className="board-waiting">Thinking…</p>
          )}
          {turn.error && <p className="board-note marker-red">{turn.error}</p>}
        </div>
      ))}
      {canExplain && (
        <Button variant="outline" size="sm" className="mt-4" onClick={() => onExplain?.(ask)}>
          Just explain it
        </Button>
      )}
    </article>
  );
}

// Only what the card draws, so a card whose content is finished skips the re-render a new draft causes.
type CardData = {
  kind: Card["kind"];
  index: number;
  current: boolean;
  intro: boolean;
  title: string;
  objective?: string;
  misconception?: string;
  part?: LessonPart;
  check?: LessonCheck[];
  next?: string[];
};
type CardNode = Node<CardData, "card">;

// A drafted card has not been through the server's schema check, so a malformed one blanks its card
// instead of taking the board down. `reset` is the draft it was drawn from: a new one tries again.
class CardBoundary extends Component<{ reset: unknown; children: ReactNode }, { reset: unknown; failed: boolean }> {
  state = { reset: this.props.reset, failed: false };

  static getDerivedStateFromProps(
    props: { reset: unknown },
    state: { reset: unknown; failed: boolean },
  ) {
    return state.failed && props.reset !== state.reset ? { reset: props.reset, failed: false } : null;
  }

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    return this.state.failed ? null : this.props.children;
  }
}

const Measure = createContext<(id: string, height: number) => void>(() => {});

const LessonCard = memo(function LessonCard({ id, data }: NodeProps<CardNode>) {
  const report = useContext(Measure);
  const { asks, artwork } = useContext(StageContext);
  const ref = useRef<HTMLDivElement>(null);
  const { kind, index, current, title, objective, misconception, part, check, next } = data;
  const intro = data.intro && current && artwork ? (
    <ProjectIllustration {...artwork} className="mt-3 size-40 max-w-full object-contain" />
  ) : null;

  // Report the real height, so the chain makes room as the card grows.
  const measure = useCallback(() => {
    if (ref.current) report(id, ref.current.offsetHeight);
  }, [id, report]);
  useLayoutEffect(measure);
  useLayoutEffect(() => {
    const observer = new ResizeObserver(measure);
    if (ref.current) observer.observe(ref.current);
    return () => observer.disconnect();
  }, [measure]);

  return (
    <div
      ref={ref}
      style={{ width: CARD_WIDTH }}
      // pointer-events-auto: React Flow turns pointer events off on nodes that can't be dragged or selected.
      // nopan keeps drag-pan from stealing text selection and the teach-back textarea.
      className={`board-card nopan pointer-events-auto relative text-left ${current ? "" : "is-faded"}`}
    >
      <Handle type="target" position={Position.Top} isConnectable={false} className="opacity-0!" />
      <CardBoundary reset={data}>
        {kind === "header" ? (
          <header>
            <p className="board-eyebrow">Lesson</p>
            <h1 className="board-question">
              <MathText>{title}</MathText>
            </h1>
            {objective && (
              <p className="board-note">
                <MathText>{objective}</MathText>
              </p>
            )}
            {misconception && (
              <p className="board-note">
                <strong className="marker-red">
                  At the end you&apos;ll explain <MathText>{title}</MathText> to a beginner who
                  thinks
                </strong>{" "}
                <MathText>{misconception.replace(/[.!?]+$/, "")}</MathText>.
              </p>
            )}
            {intro}
          </header>
        ) : kind === "part" ? (
          <PartBody part={part!} index={index} current={current} intro={intro} />
        ) : kind === "check" ? (
          <Check questions={check!} index={index} next={suggestions({ next }, title)} />
        ) : (
          <AskCard ask={asks[index]} />
        )}
      </CardBoundary>
      <Handle type="source" position={Position.Bottom} isConnectable={false} className="opacity-0!" />
    </div>
  );
},
(prev, next) =>
  prev.id === next.id &&
  (Object.keys(next.data) as (keyof CardData)[]).every((key) => prev.data[key] === next.data[key]));

const nodeTypes = { card: LessonCard };

/** The same key gives the same wobble, so a line never jitters when it renders again. */
function seeded(key: string) {
  let state = 7;
  for (const char of key) state = (state * 31 + char.codePointAt(0)!) | 0;
  state = Math.abs(state) || 1;
  return () => {
    state = (state * 1103515245 + 12345) & 0x7fffffff;
    return state / 0x7fffffff;
  };
}

const round = (value: number) => value.toFixed(1);

/** A straight line between two cards, drawn by hand: six steps, each nudged sideways a little. */
function sketchLine(key: string, [sx, sy]: [number, number], [tx, ty]: [number, number]) {
  const rand = seeded(key);
  const dx = tx - sx;
  const dy = ty - sy;
  const length = Math.hypot(dx, dy) || 1;
  const steps = 6;
  const points: [number, number][] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const wobble = i === 0 || i === steps ? 0 : (rand() - 0.5) * 3.2;
    points.push([sx + dx * t - (dy / length) * wobble, sy + dy * t + (dx / length) * wobble]);
  }
  return {
    path: points.map(([x, y], i) => `${i ? "L" : "M"} ${round(x)} ${round(y)}`).join(" "),
    points,
  };
}

/** An open arrowhead at the end of `points`. */
function arrowhead(points: [number, number][], size = 12) {
  const [x, y] = points.at(-1)!;
  const [fromX, fromY] = points.at(-2)!;
  const angle = Math.atan2(y - fromY, x - fromX);
  const wing = (turn: number) => [x - size * Math.cos(angle + turn), y - size * Math.sin(angle + turn)];
  const [ax, ay] = wing(0.45);
  const [bx, by] = wing(-0.45);
  return `M ${round(ax)} ${round(ay)} L ${round(x)} ${round(y)} L ${round(bx)} ${round(by)}`;
}

const SketchEdge = memo(function SketchEdge({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
}: EdgeProps) {
  const { path, points } = sketchLine(id, [sourceX, sourceY], [targetX, targetY]);
  return (
    <g className="board-edge">
      <path d={path} />
      <path d={arrowhead(points)} />
    </g>
  );
});

const edgeTypes = { sketch: SketchEdge };

function Board({
  lesson,
  title,
  cards,
  position,
  writing,
}: {
  lesson: LessonSection;
  title: string;
  cards: Card[];
  position: number;
  writing: boolean;
}) {
  const flow = useReactFlow();
  const container = useRef<HTMLDivElement>(null);
  const [measures, setMeasures] = useState<Record<string, number>>({});
  const [placed, setPlaced] = useState(false);
  const onMeasure = useCallback(
    (id: string, height: number) =>
      setMeasures((prev) => (prev[id] === height ? prev : { ...prev, [id]: height })),
    [],
  );

  const heightOf = (index: number) => measures[cardId(index)] ?? estimate(cards[index], lesson);
  const tops: number[] = [];
  for (let top = 0, index = 0; index < cards.length; index++) {
    tops.push(top);
    top += heightOf(index) + CARD_GAP;
  }

  const nodes: CardNode[] = cards.slice(0, position + 1).map((card, index) => ({
    id: cardId(index),
    type: "card",
    position: { x: 0, y: tops[index] },
    width: CARD_WIDTH,
    height: heightOf(index),
    draggable: false,
    selectable: false,
    data: {
      kind: card.kind,
      index: card.kind === "header" ? 0 : card.index,
      current: index === position,
      intro: card.kind === "header" || (
        card.kind === "part" && card.index === 0 && !lesson.objective && !lesson.misconception &&
        !lesson.parts[card.index]?.teachBack
      ),
      title,
      objective: card.kind === "header" ? lesson.objective : undefined,
      misconception: card.kind === "header" ? lesson.misconception : undefined,
      part: card.kind === "part" ? lesson.parts[card.index] : undefined,
      check: card.kind === "check" ? lesson.check : undefined,
      next: card.kind === "check" ? lesson.next : undefined,
    },
  }));
  const edges: Edge[] = nodes.slice(1).map((_, index) => ({
    id: `${cardId(index)}-${cardId(index + 1)}`,
    source: cardId(index),
    target: cardId(index + 1),
    type: "sketch",
  }));

  // Brings the current card, centered, into the space above the chat dock, which holds the lesson bar.
  function show(duration: number) {
    const element = container.current;
    if (!element) return;
    const root = element.parentElement;
    const dock = root?.parentElement?.querySelector<HTMLElement>('[data-slot="board-dock"]');
    const fits = Math.min(1, (element.clientWidth - 2 * GUTTER) / CARD_WIDTH);
    const space = element.clientHeight - (dock?.offsetHeight ?? 0) - BAR_CLEARANCE;
    const height = heightOf(position);
    // A finished card taller than the room above the dock is shown whole, like a finished answer. While
    // the model writes, the scale stays put so cards don't shrink under the learner mid-stream.
    const scale =
      !writing && height * fits > space - MARGIN
        ? Math.max(0.25, (space - MARGIN) / height)
        : fits;
    const top = MARGIN + Math.max(0, (space - MARGIN - height * scale) / 2);
    setPlaced(true);
    void flow.setViewport(
      {
        x: element.clientWidth / 2 - (CARD_WIDTH / 2) * scale,
        y: top - tops[position] * scale,
        zoom: scale,
      },
      { duration: window.matchMedia(REDUCED).matches ? 0 : duration },
    );
  }
  const showRef = useRef(show);
  useEffect(() => {
    showRef.current = show;
  });

  // The first look jumps into place. A new card glides in, and the same card re-aims when it grows or
  // shrinks: instantly while the model is still writing, so each card measuring doesn't stutter the
  // board, and gliding once it is done, so an opened answer moves the camera with it. Two frames let
  // the card mount and report its height first, so the camera lands on measured coordinates.
  const opened = useRef(false);
  const aimed = useRef({ position, writing });
  const aim = `${position}:${tops[position]}:${heightOf(position)}`;
  useEffect(() => {
    const moved = aimed.current.position !== position;
    aimed.current = { position, writing };
    const duration = !opened.current ? 0 : moved || !writing ? MOVE_MS : 0;
    opened.current = true;
    let inner = 0;
    const outer = requestAnimationFrame(() => {
      inner = requestAnimationFrame(() => showRef.current(duration));
    });
    return () => {
      cancelAnimationFrame(outer);
      if (inner) cancelAnimationFrame(inner);
    };
  }, [aim, position, writing]);

  // Keep the current card centered when the board itself changes size (window, sidebar drag).
  useLayoutEffect(() => {
    const element = container.current;
    if (!element) return;
    let first = true;
    const observer = new ResizeObserver(() => {
      if (first) {
        first = false;
        return;
      }
      showRef.current(0);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  return (
    <div ref={container} className={`whiteboard h-full w-full ${placed ? "" : "invisible"}`}>
      <Measure.Provider value={onMeasure}>
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          edgeTypes={edgeTypes}
          defaultViewport={{ x: 0, y: 0, zoom: 1 }}
          minZoom={0.15}
          maxZoom={1.5}
          fitViewOptions={{ padding: 0.15 }}
          panOnScroll
          zoomOnScroll={false}
          zoomOnPinch
          zoomOnDoubleClick={false}
          panActivationKeyCode={null}
          nodesDraggable={false}
          nodesConnectable={false}
          nodesFocusable={false}
          edgesFocusable={false}
          elementsSelectable={false}
        >
          <Controls showInteractive={false} position="top-right" />
        </ReactFlow>
      </Measure.Provider>
    </div>
  );
}

function LessonBoard(props: {
  lesson: LessonSection;
  title: string;
  cards: Card[];
  position: number;
  writing: boolean;
}) {
  return (
    <ReactFlowProvider>
      <Board {...props} />
    </ReactFlowProvider>
  );
}

function LessonBar({
  position,
  parts,
  cards,
  writing,
  sectionWriting,
  completed,
  saving,
  section,
  lastSection,
  nextSection,
  deep,
  showComplete,
  first,
  onBack,
  onNext,
  onComplete,
}: {
  position: number;
  parts: number;
  cards: number;
  writing: boolean;
  sectionWriting: boolean;
  completed: boolean;
  saving: boolean;
  section?: { index: number; count: number };
  lastSection: boolean;
  nextSection: boolean;
  deep: boolean;
  showComplete: boolean;
  first: boolean;
  onBack: () => void;
  onNext: () => void;
  onComplete: () => void;
}) {
  const last = position === cards - 1;
  const quizLocked = writing && !sectionWriting && last;
  const advance = last && nextSection && !quizLocked;
  const showNext = !last || !lastSection || (deep && writing);
  const completeRef = useRef<HTMLButtonElement>(null);
  const focusComplete = useRef(false);
  const lastArmedAt = useRef(0);
  useEffect(() => {
    if (!last) return;
    lastArmedAt.current = Date.now();
    if (focusComplete.current) {
      focusComplete.current = false;
      completeRef.current?.focus();
    }
  }, [last]);
  const where = sectionWriting
    ? "Writing…"
    : position === 0
      ? "Intro"
      : position > parts
        ? `All ${parts} parts`
        : `${position} of ${parts}`;
  const label =
    section && section.count > 1
      ? `Lesson ${section.index + 1} of ${section.count} · ${where}`
      : where;

  return (
    <div className="pointer-events-auto flex w-full items-center gap-1 rounded-t-3xl rounded-b-none border border-b-0 border-border bg-card p-1">
      <Button
        variant="ghost"
        size="icon-lg"
        className="size-11 shrink-0 rounded-full sm:size-9"
        aria-label="Back"
        title="Back (left arrow)"
        disabled={first}
        onClick={onBack}
      >
        <ArrowLeft aria-hidden="true" />
      </Button>
      <span
        role="status"
        className="min-w-0 flex-1 truncate px-1 text-center text-sm whitespace-nowrap text-muted-foreground tabular-nums"
      >
        {label}
      </span>
      {showComplete && (
        <Button
          ref={completeRef}
          variant={completed || !last ? "outline" : "default"}
          size="lg"
          className={`h-11 shrink-0 rounded-full px-2.5 ${
            last ? "min-w-32" : "min-w-11 min-[390px]:min-w-32"
          } sm:h-9 sm:px-4 ${
            completed
              ? "border-emerald-600/30 bg-emerald-600/10 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-600/10"
              : saving
                ? "opacity-70"
                : ""
          }`}
          title={completed ? "Completed" : saving ? "Saving…" : "Mark this topic complete"}
          aria-label={completed ? "Completed" : saving ? "Saving…" : "Mark this topic complete"}
          disabled={writing}
          aria-disabled={completed || saving || undefined}
          onClick={() => {
            if (!saving && !completed && Date.now() - lastArmedAt.current > 450) onComplete();
          }}
        >
          {saving ? (
            <LoaderCircle aria-hidden="true" className="motion-safe:animate-spin" />
          ) : (
            <CheckIcon aria-hidden="true" />
          )}
          <span className={last ? "" : "hidden min-[390px]:inline"}>
            {saving ? "Saving…" : completed ? "Completed" : "Complete"}
          </span>
        </Button>
      )}
      {showNext && (
        <Button
          size="lg"
          className="ml-1 h-11 min-w-[5.5rem] shrink-0 rounded-full px-4 sm:h-9 sm:min-w-40"
          title={quizLocked ? "Quiz unlocks when writing finishes" : "Next (right arrow)"}
          disabled={(sectionWriting && last && !nextSection) || quizLocked}
          onClick={() => {
            focusComplete.current = !advance && position + 1 === cards - 1;
            onNext();
          }}
          onKeyDown={(event) => {
            if (event.key === "ArrowRight") {
              focusComplete.current = !advance && position + 1 === cards - 1;
            }
          }}
        >
          {quizLocked ? (
            "Quiz pending"
          ) : advance ? (
            "Next lesson"
          ) : position === parts && !sectionWriting ? (
            <>
              <span className="sm:hidden">Quiz</span>
              <span className="hidden sm:inline">Check yourself</span>
            </>
          ) : (
            "Next"
          )}
          {!sectionWriting && !quizLocked && <ArrowRight aria-hidden="true" />}
        </Button>
      )}
      <span role="status" className="sr-only">
        {completed ? "Topic completed" : saving ? "Saving topic completion" : ""}
      </span>
    </div>
  );
}

export function LessonView({
  projectId,
  topicId,
  goal,
  topic,
  lesson: preview,
  depth = "standard",
  selection = null,
  onSelect,
  onAsk,
  onExplain,
  onSectionChange,
  onContextChange,
  asks = [],
  nextHref,
}: {
  projectId: string;
  topicId: string;
  goal: string;
  topic: LessonTopic;
  lesson?: Lesson;
  depth?: Depth;
  selection?: Selection | null;
  onSelect?: (selection: Selection | null) => void;
  onAsk?: (question: string) => void;
  onExplain?: (ask: Ask) => void;
  onSectionChange?: (section: number) => void;
  onContextChange?: (context: AskContext) => void;
  asks?: Ask[];
  /** The topic the learner most likely opens after this one. */
  nextHref?: string;
}) {
  const { getToken } = useAuth();
  const router = useRouter();
  const [state, setState] = useState<State>(
    preview ? { kind: "ready", lesson: preview } : { kind: "loading" },
  );
  const [attempt, setAttempt] = useState(0);
  const [position, setPosition] = useState(0);
  const [prepared, setPrepared] = useState<number[]>([]);
  const [sublesson, setSublesson] = useState(0);
  const [picked, setPicked] = useState<Record<number, Record<number, Answer>>>({});
  const [teachBack, setTeachBack] = useState<Record<number, Record<number, string>>>({});
  const [teachBackGrades, setTeachBackGrades] = useState<
    Record<number, Record<number, TeachBackState>>
  >({});
  const [peeked, setPeeked] = useState(false);
  const everPeeked = useRef(false);
  const teachBackText = useRef<Record<number, Record<number, string>>>({});
  const [speed, setSpeed] = useState<LessonSpeed | null>(null);
  const [navigated, setNavigated] = useState(false);
  const navigatedRef = useRef(false);
  const markNavigated = useCallback(() => {
    navigatedRef.current = true;
    setNavigated(true);
  }, []);
  const { title, objective, known } = topic;
  // Completing the topic flips topic.known; the lesson itself must not reload.
  const wasKnown = useRef(known);
  const [completed, setCompleted] = useState(known);
  const [saving, setSaving] = useState(false);
  const [completeError, setCompleteError] = useState<string | null>(null);
  const [firstDue, setFirstDue] = useState<string | null>(null);
  // Strict mode runs effects twice; drafting costs a model call, so each project, topic and retry fetches once.
  const started = useRef<string | null>(null);

  useEffect(() => {
    if (preview) return;
    const run = JSON.stringify([projectId, topicId, attempt, goal, title, objective, wasKnown.current]);
    if (started.current === run) return;
    started.current = run;
    navigatedRef.current = false;
    setNavigated(false);
    setState({ kind: "loading" });
    setPosition(0);
    setSublesson(0);
    setPrepared([]);
    setPicked({});
    setTeachBack({});
    setTeachBackGrades({});
    setPeeked(false);
    everPeeked.current = false;
    teachBackText.current = {};
    setSpeed(null);

    const controller = new AbortController();
    (async () => {
      try {
        const token = await getToken();
        if (!token) throw new Error("Sign in to open this lesson");
        if (controller.signal.aborted) return;
        await draftLessonStream(
          token,
          projectId,
          topicId,
          goal,
          { title, objective, known: wasKnown.current },
          {
            onLesson: (lesson) => {
              if (started.current === run) setState({ kind: "drafting", lesson });
            },
            onReset: () => {
              if (started.current === run) {
                navigatedRef.current = false;
                setNavigated(false);
                setState({ kind: "loading" });
                setSublesson(0);
                setPosition(0);
                setPicked({});
                setTeachBack({});
                setTeachBackGrades({});
                setPeeked(false);
                everPeeked.current = false;
                teachBackText.current = {};
                setSpeed(null);
              }
            },
            onSpeed: (next) => {
              if (started.current === run) setSpeed(next);
            },
            onDone: (lesson) => {
              if (started.current !== run) return;
              setState({ kind: "ready", lesson });
              if (Array.isArray(lesson.sublessons) && !navigatedRef.current) {
                setSublesson(0);
                setPosition(0);
              }
            },
            onError: (message) => {
              if (started.current === run) setState({ kind: "error", message });
            },
          },
          controller.signal,
        );
      } catch (error) {
        if (started.current === run) {
          setState({
            kind: "error",
            message: error instanceof Error ? error.message : "Request failed",
          });
        }
      }
    })();

    // A remount after Strict mode's first pass has to start again, so the guard is released here.
    return () => {
      controller.abort();
      if (started.current === run) started.current = null;
    };
  }, [getToken, projectId, topicId, goal, title, objective, attempt, preview]);

  const current: State = useMemo(
    () => (preview && state.kind !== "ready" ? { kind: "ready", lesson: preview } : state),
    [preview, state],
  );
  const writing = current.kind === "drafting";
  const inDepth = depth === "in_depth";
  const deep =
    inDepth &&
    (current.kind === "ready" || current.kind === "drafting") &&
    Array.isArray(current.lesson.sublessons);
  const sections = useMemo(
    () =>
      current.kind === "ready" || current.kind === "drafting" ? sectionsOf(current.lesson) : [],
    [current],
  );
  // Before a deep lesson's sublessons arrive, its top-level objective would read as a standard header.
  const pendingShape =
    inDepth &&
    current.kind === "drafting" &&
    current.lesson.sublessons === undefined &&
    !(current.lesson.parts?.length ?? 0);
  const draftIndex = draftSectionIndex(sections);
  const sectionIndex = deep
    ? current.kind === "ready" || navigated
      ? Math.min(sublesson, Math.max(0, sections.length - 1))
      : draftIndex
    : 0;
  const sectionWriting = writing && sectionIndex === draftIndex;
  const sectionAsks = useMemo(
    () => asks.filter((ask) => (ask.section ?? 0) === sectionIndex),
    [asks, sectionIndex],
  );
  const lastSectionAsk = sectionAsks[sectionAsks.length - 1];
  const asking = Boolean(lastSectionAsk?.turns.some((turn) => !turn.done));
  const section = sections[sectionIndex];
  const needsExample = !preview && current.kind === "ready" && !current.lesson.teaching_version &&
    !prepared.includes(sectionIndex);
  const lastSection = sectionIndex === sections.length - 1;
  const nextSection = useMemo(() => {
    if (!deep) return -1;
    if (!writing) return sectionIndex + 1 < sections.length ? sectionIndex + 1 : -1;
    for (let index = sectionIndex + 1; index < sections.length; index++) {
      if (hasCards(sections[index])) return index;
    }
    return -1;
  }, [deep, writing, sectionIndex, sections]);
  const cards = useMemo(
    () => (pendingShape || !section ? [] : cardsOf(section, !writing, sectionAsks.length)),
    [pendingShape, section, writing, sectionAsks.length],
  );
  const last = cards.length - 1;

  useEffect(() => {
    onSectionChange?.(sectionIndex);
  }, [onSectionChange, sectionIndex]);

  useEffect(() => {
    setPeeked(false);
    everPeeked.current = false;
  }, [sectionIndex, projectId, topicId]);

  const followDraft = writing && sectionIndex === draftIndex && !(deep && navigated);
  useEffect(() => {
    if (!followDraft && !asking) return;
    const frame = requestAnimationFrame(() => setPosition(Math.max(0, last)));
    return () => cancelAnimationFrame(frame);
  }, [followDraft, asking, sectionAsks.length, last]);

  const back = useCallback(() => {
    setCompleteError(null);
    if (position > 0) {
      markNavigated();
      if (deep) setSublesson(sectionIndex);
      setPosition(position - 1);
      return;
    }
    if (deep && sectionIndex > 0) {
      const prev = sectionIndex - 1;
      const prevAsks = asks.filter((ask) => (ask.section ?? 0) === prev).length;
      markNavigated();
      setSublesson(prev);
      setPosition(Math.max(0, cardsOf(sections[prev], !writing, prevAsks).length - 1));
    }
  }, [position, deep, sectionIndex, sections, asks, writing, markNavigated]);
  const next = useCallback(() => {
    setCompleteError(null);
    if (writing && position === last && (!sectionWriting || nextSection < 0)) return;
    if (position < last) {
      markNavigated();
      if (deep) setSublesson(sectionIndex);
      setPosition(position + 1);
      return;
    }
    if (nextSection >= 0) {
      markNavigated();
      setSublesson(nextSection);
      setPosition(0);
    }
  }, [position, last, deep, nextSection, sectionIndex, markNavigated, sectionWriting, writing]);
  const complete = useCallback(async () => {
    setSaving(true);
    setCompleteError(null);
    try {
      const token = await getToken();
      if (!token) throw new Error("Sign in to complete this topic");
      const result = await completeTopic(token, projectId, topicId);
      setFirstDue(result.review_due?.[topicId] ?? null);
      setCompleted(true);
      router.refresh();
    } catch {
      setCompleteError("Couldn't save. Try again.");
    } finally {
      setSaving(false);
    }
  }, [getToken, projectId, topicId, router]);
  const pick = useCallback(
    (question: number, option: number) =>
      setPicked((prev) => ({
        ...prev,
        [sectionIndex]: { ...prev[sectionIndex], [question]: { choice: option } },
      })),
    [sectionIndex],
  );
  const commit = useCallback(
    (question: number, choice: number, confidence: Confidence) => {
      setPicked((prev) => ({
        ...prev,
        [sectionIndex]: { ...prev[sectionIndex], [question]: { choice, confidence } },
      }));
      void (async () => {
        const token = await getToken();
        if (!token) throw new Error("Sign in to save this answer");
        await saveCheckAttempt(token, projectId, topicId, {
          section: sectionIndex,
          question,
          choice,
          confidence,
        });
      })().catch((error) => console.warn(error));
    },
    [getToken, projectId, topicId, sectionIndex],
  );
  const writeTeachBack = useCallback(
    (part: number, value: string) => {
      teachBackText.current = {
        ...teachBackText.current,
        [sectionIndex]: { ...teachBackText.current[sectionIndex], [part]: value },
      };
      setTeachBack((prev) => ({
        ...prev,
        [sectionIndex]: { ...prev[sectionIndex], [part]: value },
      }));
      setTeachBackGrades((prev) => {
        const sectionGrades = prev[sectionIndex];
        if (!sectionGrades || !(part in sectionGrades)) return prev;
        const next = { ...sectionGrades };
        delete next[part];
        return { ...prev, [sectionIndex]: next };
      });
    },
    [sectionIndex],
  );
  const submitTeachBack = useCallback(
    async (part: number) => {
      const text = (teachBackText.current[sectionIndex]?.[part] ?? "").trim();
      if (!text) return;
      setTeachBackGrades((prev) => ({
        ...prev,
        [sectionIndex]: { ...prev[sectionIndex], [part]: { loading: true } },
      }));
      try {
        const token = await getToken();
        if (!token) throw new Error("Sign in to grade this explanation");
        const result = await gradeTeachBack(token, {
          project_id: projectId,
          topic_id: topicId,
          section: sectionIndex,
          text,
          peeked: everPeeked.current,
        });
        if ((teachBackText.current[sectionIndex]?.[part] ?? "").trim() !== text) return;
        setTeachBackGrades((prev) => ({
          ...prev,
          [sectionIndex]: { ...prev[sectionIndex], [part]: { loading: false, result } },
        }));
      } catch (error) {
        if ((teachBackText.current[sectionIndex]?.[part] ?? "").trim() !== text) return;
        setTeachBackGrades((prev) => ({
          ...prev,
          [sectionIndex]: {
            ...prev[sectionIndex],
            [part]: {
              loading: false,
              error: error instanceof Error ? error.message : "Could not grade this explanation",
            },
          },
        }));
      }
    },
    [sectionIndex, getToken, projectId, topicId],
  );

  useEffect(() => {
    if (needsExample) return;
    function onKey(event: KeyboardEvent) {
      if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
      const target = event.target as HTMLElement | null;
      // Space is the composer's; arrows stay free while the learner types.
      if (target?.closest("input, textarea, select, [contenteditable=true]")) return;
      event.preventDefault();
      if (event.key === "ArrowLeft") back();
      else next();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [back, next, needsExample]);

  const [notesOpen, setNotesOpen] = useState(false);
  const [barSlot, setBarSlot] = useState<HTMLElement | null>(null);
  const attachRoot = useCallback((node: HTMLDivElement | null) => {
    setBarSlot(node?.parentElement?.querySelector<HTMLElement>('[data-slot="composer-bar"]') ?? null);
  }, []);

  const shownPosition = Math.min(position, last);
  const activeCard = cards[shownPosition];
  const activePart = activeCard?.kind === "part" ? section?.parts[activeCard.index] : undefined;
  const askCard: AskCard =
    activeCard?.kind === "check" ? "check" : activePart?.teachBack ? "teachBack" : "instruction";
  const askProse =
    activePart?.prose ?? (activeCard?.kind === "check" ? selection?.context ?? selection?.part : undefined);
  useEffect(() => {
    onContextChange?.({ card: askCard, prose: askProse });
  }, [onContextChange, askCard, askProse]);

  const ready = current.kind === "ready";
  const upcoming = cards[shownPosition + 1];
  const upcomingScene = upcoming?.kind === "part" ? section?.parts[upcoming.index]?.scene : undefined;
  useEffect(() => {
    if (!ready || !nextHref) return;
    return whenIdle(() => router.prefetch(nextHref));
  }, [ready, nextHref, router]);
  useEffect(() => {
    if (!ready) return;
    return whenIdle(() => {
      if (upcomingScene && hasBeats(upcomingScene)) {
        const scene = isPatternScene(upcomingScene) ? compilePattern(upcomingScene) : upcomingScene;
        warmBeats(scene.beats, (refresh) => getToken(refresh ? { skipCache: true } : undefined));
      }
    });
  }, [ready, upcomingScene, getToken]);

  const submitTeachBackPart = useCallback(
    (part: number) => void submitTeachBack(part),
    [submitTeachBack],
  );
  const peek = useCallback((next: boolean) => {
    setPeeked(next);
    if (next) everPeeked.current = true;
  }, []);
  const sectionPicked = picked[sectionIndex] ?? NONE;
  const sectionTeachBack = teachBack[sectionIndex] ?? NONE;
  const sectionGrades = teachBackGrades[sectionIndex] ?? NONE;
  const stage: Stage = useMemo(
    () => ({
      selection,
      onSelect,
      onAsk,
      onExplain,
      asks: sectionAsks,
      section: sectionIndex,
      artwork: { projectId, topicId },
      picked: sectionPicked,
      onPick: pick,
      onCommit: commit,
      teachBack: sectionTeachBack,
      onTeachBack: writeTeachBack,
      teachBackGrades: sectionGrades,
      onTeachBackSubmit: submitTeachBackPart,
      peeked,
      onPeek: peek,
    }),
    [
      selection,
      onSelect,
      onAsk,
      onExplain,
      sectionAsks,
      sectionIndex,
      projectId,
      topicId,
      sectionPicked,
      pick,
      commit,
      sectionTeachBack,
      writeTeachBack,
      sectionGrades,
      submitTeachBackPart,
      peeked,
      peek,
    ],
  );

  if (current.kind === "loading" || (current.kind === "drafting" && cards.length === 0)) {
    return (
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-3 px-4 pt-24">
        <div className="h-4 w-24 animate-pulse rounded bg-muted" />
        <div className="h-7 w-2/3 animate-pulse rounded bg-muted" />
        <div className="mt-4 h-40 animate-pulse rounded-2xl bg-muted" />
        <p className="text-xs text-muted-foreground">Drafting this lesson.</p>
      </div>
    );
  }

  if (current.kind === "error") {
    return (
      <div className="mx-auto flex w-full max-w-2xl flex-col items-start gap-3 px-4 pt-24">
        <p className="text-sm text-muted-foreground">{current.message}</p>
        <Button size="sm" onClick={() => setAttempt((n) => n + 1)}>
          Try again
        </Button>
      </div>
    );
  }

  if (needsExample) {
    return (
      <div className="mx-auto w-full max-w-3xl overflow-y-auto px-4 py-10">
        <LessonPreparation
          key={JSON.stringify([projectId, topicId, sectionIndex])}
          projectId={projectId}
          topicId={topicId}
          section={sectionIndex}
          onReady={() => setPrepared((previous) => [...previous, sectionIndex])}
        />
      </div>
    );
  }

  const boardTitle = section?.title?.trim() || title;
  const closedBook =
    activeCard?.kind === "part" && Boolean(activePart?.teachBack) && !writing && !asking && !peeked;
  const boardCards = closedBook && activeCard ? [activeCard] : cards;
  const boardPosition = closedBook ? 0 : shownPosition;
  const speedParts = speed ? [`TTFT ${(speed.ttftMs / 1000).toFixed(2)}s`] : [];
  if (speed?.tokPerSec !== undefined) speedParts.push(`${Math.round(speed.tokPerSec)} tok/s`);
  const speedText = speedParts.join(" · ");

  return (
    <StageContext.Provider value={stage}>
      <div ref={attachRoot} className="relative flex h-full min-h-0 w-full">
        <div className="relative flex min-w-0 flex-1 flex-col">
        {/* ponytail: text stays in the DOM so the lesson reads without the canvas */}
        <ol className="sr-only" aria-label="Lesson text">
          {sections.map((item, index) => (
            <Fragment key={index}>
              <li>
                {[
                  item.title || title,
                  item.objective,
                  item.misconception &&
                    `At the end you'll explain ${item.title || title} to a beginner who thinks ${item.misconception.replace(/[.!?]+$/, "")}.`,
                ]
                  .filter(Boolean)
                  .join(" ")}
              </li>
              {item.parts.map((part, partIndex) => (
                <li key={partIndex}>
                  {part.prose}
                  {part.teachBack ? ` ${part.teachBack}` : ""}
                </li>
              ))}
            </Fragment>
          ))}
        </ol>
        <LessonBoard
          key={deep ? sectionIndex : undefined}
          lesson={section}
          title={boardTitle}
          cards={boardCards}
          position={boardPosition}
          writing={writing || asking}
        />
        {speed && (
          <div
            role="note"
            aria-label={`Lesson stream speed: ${speedText}`}
            className="pointer-events-none absolute top-3 right-3 z-10 rounded-full border border-border bg-card px-2.5 py-1 font-mono text-xs text-muted-foreground tabular-nums shadow-xs"
          >
            {speedText}
          </div>
        )}
        <Button
          variant="outline"
          size="sm"
          aria-expanded={notesOpen}
          onClick={() => setNotesOpen((open) => !open)}
          onPointerEnter={preloadNoteEditor}
          onFocus={preloadNoteEditor}
          className="pointer-events-auto absolute top-3 left-3 z-10 shadow-xs"
        >
          <NotebookPen aria-hidden="true" />
          Notes
        </Button>
        </div>
        {notesOpen && (
          <ProjectNotesDrawer
            key={projectId}
            projectId={projectId}
            topicId={topicId}
            title={title}
            onClose={() => setNotesOpen(false)}
          />
        )}
        {barSlot &&
          createPortal(
            <div className="pointer-events-auto flex w-full flex-col">
              {completeError && (
                <p
                  role="alert"
                  className="mb-2 self-center rounded-full border border-destructive/30 bg-card px-3 py-1 text-xs whitespace-nowrap text-destructive shadow-xs"
                >
                  {completeError}
                </p>
              )}
              {completed && firstDue && (
                <p
                  role="status"
                  className="mb-2 self-center rounded-full border border-border bg-card px-3 py-1 text-xs whitespace-nowrap text-muted-foreground shadow-xs"
                >
                  First revision: <DueLabel due={firstDue} className="font-medium text-foreground lowercase" />
                </p>
              )}
              <LessonBar
                position={shownPosition}
                parts={section.parts.length}
                cards={cards.length}
                writing={writing}
                sectionWriting={sectionWriting}
                completed={completed}
                saving={saving}
                section={
                  deep && sections.length > 1
                    ? { index: sectionIndex, count: sections.length }
                    : undefined
                }
                lastSection={lastSection}
                nextSection={nextSection >= 0}
                deep={deep}
                showComplete={!deep || (!writing && lastSection && shownPosition === last)}
                first={shownPosition === 0 && !(deep && sectionIndex > 0)}
                onBack={back}
                onNext={next}
                onComplete={complete}
              />
            </div>,
            barSlot,
          )}
      </div>
    </StageContext.Provider>
  );
}
