"use client";

import { useAuth } from "@clerk/nextjs";
import {
  Background,
  Controls,
  Handle,
  MarkerType,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type Node,
  type NodeProps,
} from "@xyflow/react";
import { ArrowLeft, ArrowRight, CheckIcon, XIcon } from "lucide-react";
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
  type CSSProperties,
  type ReactNode,
} from "react";

import { SceneView } from "@/components/scene";
import { Button } from "@/components/ui/button";
import {
  draftLessonStream,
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

// The lesson as a chain of cards: the header, one per part, then the quiz. `position` is the index the
// learner has reached; cards past it are not on the board yet, so the quiz is unreachable until the
// last part is done.
type Card = { kind: "header" } | { kind: "part"; index: number } | { kind: "check" };

// While the model writes, a card exists as soon as its content has arrived whole; the quiz waits for
// the validated lesson, because its options are shuffled server-side.
function cardsOf(lesson: LessonDraft, done: boolean): Card[] {
  const cards: Card[] = [];
  if (lesson.objective || lesson.misconception) cards.push({ kind: "header" });
  lesson.parts.forEach((_, index) => cards.push({ kind: "part", index }));
  if (done) cards.push({ kind: "check" });
  return cards;
}

const CARD_WIDTH = 640;
const CARD_GAP = 48;
const GUTTER = 24;
const MARGIN = 16;
const MOVE_MS = 450;
const REDUCED = "(prefers-reduced-motion: reduce)";
const cardId = (index: number) => `card-${index}`;

// Room a card gets until it is drawn and measured. A close guess keeps the board from jumping; the
// only unmeasured card is always the newest one, at the end of the chain.
function estimate(card: Card, lesson: LessonDraft) {
  if (card.kind === "header") return 300;
  if (card.kind === "check") return 280 + 220 * lesson.check.length;
  const part = lesson.parts[card.index];
  return 200 + (part.scene ? 360 : 0) + (part.teachBack ? 170 : 0);
}

function Check({ questions }: { questions: Lesson["check"] }) {
  const [picked, setPicked] = useState<Record<number, number>>({});

  return (
    <section aria-labelledby="check-heading">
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

function PartBody({ part, index }: { part: LessonPart; index: number }) {
  return (
    <div>
      <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
        {String(index + 1).padStart(2, "0")}
      </span>
      <p className="mt-1.5 text-base leading-7 font-medium tracking-tight text-pretty">{part.prose}</p>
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
    </div>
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
      className={`card-in nopan pointer-events-auto rounded-2xl border bg-card p-4 text-left shadow-[0_2px_10px_rgba(0,0,0,0.04)] sm:p-6 ${
        current ? "border-foreground/40 ring-2 ring-foreground/10" : "border-border opacity-70"
      }`}
    >
      <Handle type="target" position={Position.Top} isConnectable={false} className="opacity-0!" />
      <CardBoundary reset={lesson}>
        {card.kind === "header" ? (
          <header>
            <p className="text-[11px] font-medium tracking-wider text-muted-foreground uppercase">Lesson</p>
            <h1 className="mt-0.5 text-2xl font-semibold tracking-tight text-balance">{title}</h1>
            {lesson.objective && (
              <p className="mt-1 text-sm text-pretty text-muted-foreground">{lesson.objective}</p>
            )}
            {lesson.misconception && (
              <div className="mt-5 rounded-2xl border border-border bg-muted/35 px-4 py-3">
                <p className="text-xs font-medium text-muted-foreground">The trap this lesson removes</p>
                <p className="mt-0.5 text-sm leading-6 text-pretty">{lesson.misconception}</p>
              </div>
            )}
          </header>
        ) : card.kind === "part" ? (
          <PartBody part={lesson.parts[card.index]} index={card.index} />
        ) : (
          <Check questions={lesson.check} />
        )}
      </CardBoundary>
      <Handle type="source" position={Position.Bottom} isConnectable={false} className="opacity-0!" />
    </div>
  );
});

const nodeTypes = { card: LessonCard };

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
  const edges = nodes.slice(1).map((_, index) => ({
    id: `${cardId(index)}-${cardId(index + 1)}`,
    source: cardId(index),
    target: cardId(index + 1),
    markerEnd: { type: MarkerType.ArrowClosed },
  }));

  // Brings the current card, centered, into the space above the chat dock and the lesson bar. The
  // bar sits one level up (a child of the same wrapper); the dock beside the wrapper in the page.
  function show(duration: number) {
    const element = container.current;
    if (!element) return;
    const root = element.parentElement;
    const dock = root?.parentElement?.querySelector<HTMLElement>('[data-slot="board-dock"]');
    const bar = root?.querySelector<HTMLElement>('[data-slot="lesson-bar"]');
    const scale = Math.min(1, (element.clientWidth - 2 * GUTTER) / CARD_WIDTH);
    const space = element.clientHeight - (dock?.offsetHeight ?? 0) - (bar?.offsetHeight ?? 0);
    const height = heightOf(position);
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
  showRef.current = show;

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
    <div
      ref={container}
      className={`scheme-light h-full w-full bg-muted/20 ${placed ? "" : "invisible"}`}
    >
      <Measure.Provider value={onMeasure}>
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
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
          // ponytail: React Flow defaults resolve light-dark() at :root, so the canvas stays dark on a dark-mode OS
          style={
            {
              "--xy-background-color": "transparent",
              "--xy-background-pattern-color": "var(--color-border)",
              "--xy-edge-stroke": "var(--color-muted-foreground)",
            } as CSSProperties
          }
        >
          <Background gap={20} size={1.5} />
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
  cards,
  writing,
  onBack,
  onNext,
}: {
  position: number;
  cards: number;
  writing: boolean;
  onBack: () => void;
  onNext: () => void;
}) {
  const parts = cards - 2;
  const last = position === cards - 1;
  const where = writing ? "Writing…" : last ? `All ${parts} parts` : `${position} of ${parts}`;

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
        {position === cards - 2 && !writing ? "Check yourself" : "Next"}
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
  const cards = useMemo(
    () =>
      state.kind === "ready" || state.kind === "drafting" ? cardsOf(state.lesson, !writing) : [],
    [state, writing],
  );
  const last = cards.length - 1;

  // The newest card is where the learner already is; Back still steps away until the next one lands.
  useEffect(() => {
    if (writing) setPosition(Math.max(0, last));
  }, [writing, last]);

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
        writing={writing}
      />
      <div
        data-slot="lesson-bar"
        className="pointer-events-none absolute inset-x-0 z-20 flex justify-center px-4 pb-3"
        style={{ bottom: dockHeight + 8 }}
      >
        <LessonBar
          position={Math.min(position, last)}
          cards={cards.length}
          writing={writing}
          onBack={back}
          onNext={next}
        />
      </div>
    </div>
  );
}
