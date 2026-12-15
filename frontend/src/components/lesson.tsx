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
import { ArrowLeft, ArrowRight } from "lucide-react";
import {
  Component,
  createContext,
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

import { SceneView } from "@/components/scene";
import { Button } from "@/components/ui/button";
import {
  draftLessonStream,
  suggestions,
  type Lesson,
  type LessonDraft,
  type LessonPart,
  type LessonTopic,
} from "@/lib/lessons";

type State =
  | { kind: "loading" }
  | { kind: "error"; message: string }
  | { kind: "drafting"; lesson: LessonDraft }
  | { kind: "ready"; lesson: Lesson };

/** What the learner picked to ask about: the words, and the line they came from. */
export type Selection = { key: string; part: string; context?: string };

/** One question asked on the board, and the answer as it arrives. */
export type Ask = { id: number; question: string; answer: string; done: boolean; error?: string };

// The lesson as a chain of cards: the header, one per part, then the quiz, then whatever was asked.
// `position` is the index the learner has reached; cards past it are not on the board yet.
type Card = { kind: "header" } | { kind: "part"; index: number } | { kind: "check" } | { kind: "ask"; index: number };

// While the model writes, a card exists as soon as its content has arrived whole; the quiz waits for
// the validated lesson, because its options are shuffled server-side.
function cardsOf(lesson: LessonDraft, done: boolean, asks: number): Card[] {
  const cards: Card[] = [];
  if (lesson.objective || lesson.misconception) cards.push({ kind: "header" });
  lesson.parts.forEach((_, index) => cards.push({ kind: "part", index }));
  if (done) cards.push({ kind: "check" });
  for (let index = 0; index < asks; index++) cards.push({ kind: "ask", index });
  return cards;
}

const CARD_WIDTH = 920;
const CARD_GAP = 96;
const GUTTER = 44;
const MARGIN = 32;
const MOVE_MS = 450;
const REDUCED = "(prefers-reduced-motion: reduce)";
const cardId = (index: number) => `card-${index}`;

// Room a card gets until it is drawn and measured. A close guess keeps the board from jumping; the
// only unmeasured card is always the newest one, at the end of the chain.
function estimate(card: Card, lesson: LessonDraft) {
  if (card.kind === "header") return 340;
  if (card.kind === "check") return 380 + 240 * lesson.check.length;
  if (card.kind === "ask") return 240;
  const part = lesson.parts[card.index];
  return 120 + (part.scene ? 300 : 0) + (part.teachBack ? 130 : 0);
}

/** What the cards need to know about asking: the pick, and how to change it or ask about it. */
type Stage = {
  selection: Selection | null;
  onSelect?: (selection: Selection | null) => void;
  onAsk?: (question: string) => void;
  asks: Ask[];
};

const StageContext = createContext<Stage>({ selection: null, asks: [] });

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

function Check({ questions, next }: { questions: Lesson["check"]; next: string[] }) {
  const [picked, setPicked] = useState<Record<number, number>>({});
  const { onAsk } = useContext(StageContext);

  return (
    <section aria-labelledby="check-heading">
      <h2 id="check-heading" className="board-question">
        Check yourself
      </h2>
      <p className="board-note text-[15px] opacity-70">
        Not a gate. A wrong answer just shows what to reread.
      </p>
      <ol className="board-quiz">
        {questions.map((question, q) => {
          const choice = picked[q];
          const answered = choice !== undefined;
          const correct = choice === question.answer;
          return (
            <li key={q}>
              <span className="board-number">
                Question {q + 1} of {questions.length}
              </span>
              <p id={`check-${q}-q`} className="text-pretty">
                {question.question}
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
                      onClick={() => setPicked((prev) => ({ ...prev, [q]: o }))}
                      className={`board-choice ${state}`}
                    >
                      <span aria-hidden="true" className="board-choice-key">
                        {LETTERS[o]}
                      </span>
                      <span className="board-choice-text">{option}</span>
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
              <div aria-live="polite">
                {answered && (
                  <Selectable id={`check-${q}`} part={question.explanation} context={question.question}>
                    <p className={`board-note board-verdict ${correct ? "is-right" : "is-wrong"}`}>
                      <strong className={correct ? "marker-green" : "marker-red"}>
                        {correct ? "Right." : "Not quite."}
                      </strong>{" "}
                      {question.explanation}
                    </p>
                  </Selectable>
                )}
              </div>
            </li>
          );
        })}
      </ol>
      {onAsk && (
        <nav aria-labelledby="next-heading" className="board-next">
          <h3 id="next-heading" className="board-next-heading">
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

function PartBody({ part, index }: { part: LessonPart; index: number }) {
  const id = `part-${index}`;
  return (
    <div className={`board-row ${part.scene ? "has-drawing" : ""}`}>
      <div className="board-notes">
        <span className="board-number">{String(index + 1).padStart(2, "0")}</span>
        <Selectable id={id} part={part.prose}>
          <p className="text-pretty">{part.prose}</p>
        </Selectable>
        {part.teachBack && (
          <div className="mt-5">
            <Selectable id={`${id}-teach`} part={part.teachBack} context={part.prose}>
              <span className="block text-pretty">{part.teachBack}</span>
            </Selectable>
            {/* ponytail: practice only, not saved; persist it when lessons track teach-backs. */}
            <label className="block">
              <span className="sr-only">{part.teachBack}</span>
              <textarea
                rows={3}
                placeholder="Write it in your own words."
                className="board-input mt-2"
              />
            </label>
          </div>
        )}
      </div>
      {part.scene && (
        <div className="board-drawing">
          <SceneView scene={part.scene} className="block max-w-none" />
        </div>
      )}
    </div>
  );
}

function AskCard({ ask }: { ask: Ask }) {
  return (
    <article aria-busy={!ask.done}>
      <h2 className="board-question marker-blue">{ask.question}</h2>
      {ask.answer ? (
        <p className="whitespace-pre-wrap text-pretty">{ask.answer}</p>
      ) : ask.error ? null : (
        <p className="board-waiting">Thinking…</p>
      )}
      {ask.error && <p className="board-note marker-red">{ask.error}</p>}
    </article>
  );
}

type CardData = { card: Card; current: boolean; title: string; lesson: LessonDraft };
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
  const { asks } = useContext(StageContext);
  const ref = useRef<HTMLDivElement>(null);
  const { card, current, title, lesson } = data;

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
      <CardBoundary reset={lesson}>
        {card.kind === "header" ? (
          <header>
            <p className="board-eyebrow">Lesson</p>
            <h1 className="board-question">{title}</h1>
            {lesson.objective && <p className="board-note">{lesson.objective}</p>}
            {lesson.misconception && (
              <p className="board-note">
                <strong className="marker-red">The trap this lesson removes.</strong>{" "}
                {lesson.misconception}
              </p>
            )}
          </header>
        ) : card.kind === "part" ? (
          <PartBody part={lesson.parts[card.index]} index={card.index} />
        ) : card.kind === "check" ? (
          <Check questions={lesson.check} next={suggestions(lesson, title)} />
        ) : (
          <AskCard ask={asks[card.index]} />
        )}
      </CardBoundary>
      <Handle type="source" position={Position.Bottom} isConnectable={false} className="opacity-0!" />
    </div>
  );
});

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
  lesson: LessonDraft;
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
    data: { card, current: index === position, title, lesson },
  }));
  const edges: Edge[] = nodes.slice(1).map((_, index) => ({
    id: `${cardId(index)}-${cardId(index + 1)}`,
    source: cardId(index),
    target: cardId(index + 1),
    type: "sketch",
  }));

  // Brings the current card, centered, into the space above the chat dock and the lesson bar. The
  // bar sits one level up (a child of the same wrapper); the dock beside the wrapper in the page.
  function show(duration: number) {
    const element = container.current;
    if (!element) return;
    const root = element.parentElement;
    const dock = root?.parentElement?.querySelector<HTMLElement>('[data-slot="board-dock"]');
    const bar = root?.querySelector<HTMLElement>('[data-slot="lesson-bar"]');
    const fits = Math.min(1, (element.clientWidth - 2 * GUTTER) / CARD_WIDTH);
    const space = element.clientHeight - (dock?.offsetHeight ?? 0) - (bar?.offsetHeight ?? 0);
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
    const frame = requestAnimationFrame(() => requestAnimationFrame(() => showRef.current(duration)));
    return () => cancelAnimationFrame(frame);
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
  lesson: LessonDraft;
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
  onBack,
  onNext,
}: {
  position: number;
  parts: number;
  cards: number;
  writing: boolean;
  onBack: () => void;
  onNext: () => void;
}) {
  const last = position === cards - 1;
  const where = writing ? "Writing…" : position >= parts ? `All ${parts} parts` : `${position} of ${parts}`;

  return (
    <div className="pointer-events-auto flex max-w-full items-center gap-1 rounded-full border border-border bg-card p-1 shadow-xs">
      <Button
        variant="ghost"
        size="icon-lg"
        className="rounded-full"
        aria-label="Back"
        title="Back (left arrow)"
        disabled={position === 0}
        onClick={onBack}
      >
        <ArrowLeft aria-hidden="true" />
      </Button>
      <span role="status" className="min-w-16 px-1 text-center text-sm text-muted-foreground tabular-nums">
        {where}
      </span>
      <Button
        size="lg"
        className="rounded-full px-4"
        title="Next (right arrow)"
        disabled={writing || last}
        onClick={onNext}
      >
        {position === parts && !writing ? "Check yourself" : "Next"}
        {!writing && !last && <ArrowRight aria-hidden="true" />}
      </Button>
    </div>
  );
}

export function LessonView({
  projectId,
  topicId,
  goal,
  topic,
  lesson: preview,
  selection = null,
  onSelect,
  onAsk,
  asks = [],
}: {
  projectId: string;
  topicId: string;
  goal: string;
  topic: LessonTopic;
  lesson?: Lesson;
  selection?: Selection | null;
  onSelect?: (selection: Selection | null) => void;
  onAsk?: (question: string) => void;
  asks?: Ask[];
}) {
  const { getToken } = useAuth();
  const [state, setState] = useState<State>(
    preview ? { kind: "ready", lesson: preview } : { kind: "loading" },
  );
  const [attempt, setAttempt] = useState(0);
  const [position, setPosition] = useState(0);
  const { title, objective, known } = topic;
  // Strict mode runs effects twice; drafting costs a model call, so each project, topic and retry fetches once.
  const started = useRef<string | null>(null);

  useEffect(() => {
    if (preview) return;
    const run = JSON.stringify([projectId, topicId, attempt, goal, title, objective, known]);
    if (started.current === run) return;
    started.current = run;
    setState({ kind: "loading" });
    setPosition(0);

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
          { title, objective, known },
          {
            onLesson: (lesson) => {
              if (started.current === run) setState({ kind: "drafting", lesson });
            },
            onReset: () => {
              if (started.current === run) setState({ kind: "loading" });
            },
            onDone: (lesson) => {
              if (started.current === run) setState({ kind: "ready", lesson });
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
  }, [getToken, projectId, topicId, goal, title, objective, known, attempt, preview]);

  const writing = state.kind === "drafting";
  const asking = asks.length > 0 && !asks[asks.length - 1].done;
  const cards = useMemo(
    () =>
      state.kind === "ready" || state.kind === "drafting"
        ? cardsOf(state.lesson, !writing, asks.length)
        : [],
    [state, writing, asks.length],
  );
  const last = cards.length - 1;

  // The newest card is where the learner already is; Back still steps away until the next one lands.
  useEffect(() => {
    if (!writing && !asking) return;
    const frame = requestAnimationFrame(() => setPosition(Math.max(0, last)));
    return () => cancelAnimationFrame(frame);
  }, [writing, asking, asks.length, last]);

  const back = useCallback(() => setPosition((p) => Math.max(0, p - 1)), []);
  const next = useCallback(() => setPosition((p) => Math.min(p + 1, last)), [last]);

  useEffect(() => {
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
  }, [back, next]);

  const root = useRef<HTMLDivElement>(null);
  const [dockHeight, setDockHeight] = useState(0);
  useLayoutEffect(() => {
    // The chat dock is a sibling of this view in the page; the bar rides just above it.
    const dock = root.current?.parentElement?.querySelector<HTMLElement>('[data-slot="board-dock"]');
    if (!dock) return;
    const report = () => setDockHeight(dock.offsetHeight);
    report();
    const observer = new ResizeObserver(report);
    observer.observe(dock);
    return () => observer.disconnect();
  }, []);

  if (state.kind === "loading" || (state.kind === "drafting" && cards.length === 0)) {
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
    <StageContext.Provider value={{ selection, onSelect, onAsk, asks }}>
      <div ref={root} className="relative h-full min-h-0 w-full">
        {/* ponytail: text stays in the DOM so the lesson reads without the canvas */}
        <ol className="sr-only" aria-label="Lesson text">
          <li>
            {[
              title,
              lesson.objective,
              lesson.misconception && `The trap this lesson removes: ${lesson.misconception}`,
            ]
              .filter(Boolean)
              .join(" ")}
          </li>
          {lesson.parts.map((part, index) => (
            <li key={index}>
              {part.prose}
              {part.teachBack ? ` ${part.teachBack}` : ""}
            </li>
          ))}
        </ol>
        <LessonBoard
          lesson={lesson}
          title={title}
          cards={cards}
          position={Math.min(position, last)}
          writing={writing || asking}
        />
        <div
          data-slot="lesson-bar"
          className="pointer-events-none absolute inset-x-0 z-20 flex justify-center px-4 pb-3"
          style={{ bottom: dockHeight + 8 }}
        >
          <LessonBar
            position={Math.min(position, last)}
            parts={lesson.parts.length}
            cards={cards.length}
            writing={writing}
            onBack={back}
            onNext={next}
          />
        </div>
      </div>
    </StageContext.Provider>
  );
}
