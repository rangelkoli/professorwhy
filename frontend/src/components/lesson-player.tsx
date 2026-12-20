"use client";

import { useAuth } from "@clerk/nextjs";
import {
  ArrowRight,
  Keyboard,
  LoaderCircle,
  MessageSquare,
  Mic,
  MicOff,
  Pause,
  Play,
} from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import {
  Fragment,
  useCallback,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  useSyncExternalStore,
  type Dispatch,
  type FormEvent,
  type ReactNode,
} from "react";
import { cn } from "cn";

import { BoardPlayer } from "@/components/board";
import { TeachBackFeedback } from "@/components/teach-back-feedback";
import { LessonHeader } from "@/components/lesson-header";
import { LessonSettings } from "@/components/lesson-settings";
import {
  LessonTopicsSheet,
  type SheetLessonTopic,
  type SheetProject,
} from "@/components/lesson-topics-sheet";
import { LessonVoiceLine } from "@/components/lesson-voice-line";
import LessonMarkdown from "@/components/lesson-markdown";
import { ProjectIllustration } from "@/components/project-illustration";
import { ProjectNotes } from "@/components/project-notes";
import { ProjectNotesDrawer } from "@/components/project-notes-drawer";
import { Alert, AlertAction, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  chapterAt,
  chaptersOf,
  isEpisode,
  topicsOf,
  type Cursor,
  type Detour,
  type DetourCheck,
  type DetourReason,
  type Episode,
  type EpisodeResponse,
  type ReteachNext,
  type Rung,
  type Session,
  type TimelineItem,
} from "@/lib/episode";
import {
  draftLesson,
  gradeShort,
  gradeTeachBack,
  LessonHttpError,
  loadChunk,
  loadEpisode,
  postLessonEvent,
  requestDetour,
  transcribe,
  type Confidence,
  type LessonTopic,
  type ShortGradeResult,
  type TeachBackIdea,
  type TeachBackResult,
} from "@/lib/lessons";
import {
  canSeekFrom,
  initialPlayer,
  mergeEpisode,
  nextRung,
  playerReducer,
  doubtResume,
  resumeCursor,
  type PlayerEvent,
  type PlayerState,
  type Reteach,
} from "@/lib/player";
import { listen, listenAvailable, unlockSpeech, type ListenHandle } from "@/lib/speech";
import { warmBeats } from "@/lib/tts";

const LiveLessonBoard = dynamic(
  () => import("@/components/live-board/live-lesson-board").then((m) => m.LiveLessonBoard),
  { ssr: false },
);

const LIVE = process.env.NEXT_PUBLIC_LIVE_LESSON !== "0";
const LETTERS = "ABCD";
const PROMPTS = ["Give me an example", "Why does this matter?"];
const CONFIDENCE: { value: Confidence; label: string }[] = [
  { value: "guessing", label: "Guessing" },
  { value: "fairly_sure", label: "Fairly sure" },
  { value: "certain", label: "Certain" },
];

const errorText = (error: unknown) => (error instanceof Error ? error.message : "Request failed");

const noSubscribe = () => () => {};
const joinSpoken = (text: string, spoken: string) => (text && !/\s$/.test(text) ? `${text} ${spoken}` : text + spoken);

type VoicePhase = "idle" | "listening" | "transcribing";

type DoubtTurn = {
  phase: "armed" | "listening" | "transcribing";
  handle?: ListenHandle;
};

function VoiceStatus({ phase }: { phase: Exclude<VoicePhase, "idle"> }) {
  return (
    <span className="voice-status" role="status">
      {phase === "listening" && (
        <span className="voice-meter" aria-hidden>
          <i />
          <i />
          <i />
          <i />
          <i />
        </span>
      )}
      <span className="voice-status-text">
        <span className="voice-who">{phase === "listening" ? "Listening" : "Transcribing…"}</span>
      </span>
    </span>
  );
}

function VoiceMic({
  token,
  onText,
  onStart,
  onEmpty,
  onError,
  onStatus,
  showStatus = true,
  disabled,
  label = "Start voice input",
  className,
  buttonClassName = "voice-mic",
}: {
  token: () => Promise<string>;
  onText: (text: string) => void;
  onStart?: () => void;
  onEmpty?: () => void;
  onError?: (message?: string) => void;
  onStatus?: (phase: VoicePhase) => void;
  showStatus?: boolean;
  disabled?: boolean;
  label?: string;
  className?: string;
  buttonClassName?: string;
}) {
  const available = useSyncExternalStore(noSubscribe, listenAvailable, () => false);
  const [phase, setPhase] = useState<VoicePhase>("idle");
  const [error, setError] = useState<string | null>(null);
  const listenRef = useRef<ListenHandle | null>(null);
  const generation = useRef(0);

  useEffect(
    () => () => {
      generation.current += 1;
      listenRef.current?.stop();
    },
    [],
  );

  useEffect(() => {
    if (!onStatus) return;
    onStatus(phase);
    return () => onStatus("idle");
  }, [onStatus, phase]);

  if (!available) {
    const reason = "Voice input isn't available in this browser";
    return (
      <span className={cn("inline-flex min-w-0 items-center", showStatus && "lesson-voice", className)}>
        <button type="button" className={buttonClassName} disabled aria-label={reason} title={reason}>
          <Mic size={16} aria-hidden />
        </button>
      </span>
    );
  }

  const start = () => {
    const turn = ++generation.current;
    const live = () => generation.current === turn;
    let heard = false;
    const fail = (message: string) => {
      if (!live()) return;
      setError(message);
      setPhase("idle");
      onError?.(message);
    };
    setError(null);
    onStart?.();
    unlockSpeech();
    setPhase("listening");
    listenRef.current = listen(
      (audio) => {
        heard = true;
        if (!live()) return;
        setPhase("transcribing");
        void (async () => {
          try {
            const text = (await transcribe(await token(), audio)).trim();
            if (!live()) return;
            setPhase("idle");
            if (text) onText(text);
            else {
              setError("No speech heard. Try again.");
              onEmpty?.();
            }
          } catch (err) {
            fail(errorText(err));
          }
        })();
      },
      () => {
        if (heard || !live()) return;
        setPhase("idle");
        setError("No speech heard. Try again.");
        onEmpty?.();
      },
      fail,
    );
  };

  const listening = phase === "listening";
  return (
    <span
      className={cn(
        "inline-flex min-w-0 items-center gap-2",
        showStatus && "lesson-voice",
        className,
      )}
    >
      <button
        type="button"
        className={buttonClassName}
        aria-label={listening ? "Done talking" : label}
        aria-pressed={listening}
        title={listening ? "Done talking" : label}
        disabled={disabled || phase === "transcribing"}
        onClick={() => (listening ? listenRef.current?.finish() : start())}
      >
        {phase === "transcribing" ? (
          <LoaderCircle size={16} className="animate-spin motion-reduce:animate-none" aria-hidden />
        ) : (
          <Mic size={16} aria-hidden />
        )}
      </button>
      {showStatus && phase !== "idle" && <VoiceStatus phase={phase} />}
      {showStatus && error && (
        <span role="alert" className="marker-red text-xs">
          {error}
        </span>
      )}
    </span>
  );
}

function pretestStored(key: string): boolean {
  try {
    return typeof window !== "undefined" && localStorage.getItem(key) === "1";
  } catch {
    return false;
  }
}

type LearningMode = "interactive" | "text";

const MODE_KEY = "learningMode";

function storedMode(): LearningMode | null {
  try {
    const value = typeof window !== "undefined" ? localStorage.getItem(MODE_KEY) : null;
    return value === "interactive" || value === "text" ? value : null;
  } catch {
    return null;
  }
}

const DETOUR_START = { beat: 0, take: 0, paused: false, progress: 0 };

type Loaded = { episode: Episode; rev: string; nextChunk: string | null };

type Props = {
  projectId: string;
  topicId: string;
  topic: LessonTopic;
  goal: string;
  prevHref?: string;
  nextHref?: string;
  prevTitle?: string;
  nextTitle?: string;
  /** The episode as the stage fetched it; absent means there is no lesson yet, so draft one. */
  initial?: EpisodeResponse;
  /** Swap to the live tutor: a v1 lesson, or the learner asked to talk it through. */
  onTutor: () => void;
  topicIndex?: number;
  topicTotal?: number;
  projectSummary?: SheetProject;
  projectList?: SheetProject[];
  reviewDue?: number;
};

function conceptAt(episode: Episode, index: number, session: Session | null): string | undefined {
  const item = episode.timeline[index];
  if (item?.kind === "segment") return item.teaches[0] ?? item.uses[0];
  if (item?.kind === "check" || item?.kind === "short") return item.assesses[0];
  if (item?.kind === "teachback") {
    const shaky = episode.concepts.find((concept) => session?.concepts[concept.id]?.status !== "mastered");
    if (shaky) return shaky.id;
  }
  for (let i = Math.min(index, episode.timeline.length) - 1; i >= 0; i--) {
    const earlier = episode.timeline[i];
    if (earlier.kind === "segment" && earlier.teaches.length) return earlier.teaches[earlier.teaches.length - 1];
  }
  return episode.concepts[0]?.id;
}

function lastSegmentAt(timeline: TimelineItem[], index: number) {
  for (let i = Math.min(index, timeline.length - 1); i >= 0; i--) {
    const item = timeline[i];
    if (item.kind === "segment") return { index: i, item };
  }
  return null;
}

function loadEvent({ episode, session }: EpisodeResponse): PlayerEvent {
  return {
    type: "load",
    session,
    kind: episode.timeline[session.cursor.index]?.kind,
    returnKind: session.detour ? episode.timeline[session.detour.return_to.index]?.kind : undefined,
  };
}

export function EpisodePlayer(props: Props) {
  const { projectId, topicId, topic, goal, initial, onTutor } = props;
  const { getToken } = useAuth();
  const [loaded, setLoaded] = useState<Loaded | null>(
    initial
      ? {
          episode: initial.episode,
          rev: initial.lesson_rev,
          nextChunk: initial.next_chunk ?? null,
        }
      : null,
  );
  const [session, setSession] = useState<Session | null>(initial?.session ?? null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [state, dispatch] = useReducer(playerReducer, initialPlayer, (base) =>
    initial ? playerReducer(base, loadEvent(initial)) : base,
  );
  const [error, setError] = useState<string | null>(null);
  const [captions, setCaptions] = useState(true);

  const token = useCallback(async () => {
    const value = await getToken();
    if (!value) throw new Error("Sign in to continue this lesson");
    return value;
  }, [getToken]);

  const apply = useCallback((data: EpisodeResponse) => {
    setLoaded({
      episode: data.episode,
      rev: data.lesson_rev,
      nextChunk: data.next_chunk ?? null,
    });
    setSession(data.session);
    dispatch(loadEvent(data));
  }, []);

  const reload = useCallback(
    async () => apply(await loadEpisode(await token(), projectId, topicId)),
    [apply, projectId, token, topicId],
  );

  const mergeChunk = useCallback((data: EpisodeResponse) => {
    setLoaded((prev) => {
      if (!prev) return prev;
      return {
        episode: mergeEpisode(prev.episode, data),
        rev: data.lesson_rev,
        nextChunk: data.next_chunk ?? null,
      };
    });
  }, []);

  useEffect(() => {
    let cancelled = false;
    if (initial && attempt === 0) return;
    (async () => {
      try {
        const t = await token();
        if (!initial) {
          const lesson = await draftLesson(t, projectId, topicId, goal, topic);
          if (cancelled) return;
          if (!isEpisode(lesson)) {
            onTutor();
            return;
          }
        }
        const data = await loadEpisode(t, projectId, topicId);
        if (!cancelled) apply(data);
      } catch (err) {
        if (cancelled) return;
        if (err instanceof LessonHttpError && err.status === 422) onTutor();
        else setLoadError(errorText(err));
      }
    })();
    return () => {
      cancelled = true;
    };
    // Runs once per attempt; the props are latched at mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt]);

  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const send = useCallback(
    <R,>(type: string, payload: Record<string, unknown>): Promise<R | undefined> => {
      if (!loaded) return Promise.reject(new Error("The lesson is still loading"));
      const run = queue.current.then(async () => {
        try {
          const res = await postLessonEvent<R>(await token(), projectId, topicId, {
            client_id: crypto.randomUUID(),
            lesson_rev: loaded.rev,
            type,
            payload,
          });
          setSession(res.session);
          return res.result;
        } catch (err) {
          if (err instanceof LessonHttpError && err.status === 409) {
            setError("This lesson changed. Picking up where the server has you.");
            await reload();
          }
          throw err;
        }
      });
      queue.current = run.catch(() => {});
      return run;
    },
    [loaded, projectId, reload, token, topicId],
  );

  if (!loaded) {
    return (
      <div className="mx-auto flex w-full max-w-2xl flex-col items-center gap-3 px-4 pt-24 text-center">
        {loadError ? (
          <Alert variant="destructive">
            <AlertTitle>{loadError}</AlertTitle>
            <AlertAction>
              <Button
                type="button"
                size="xs"
                variant="outline"
                onClick={() => {
                  setLoadError(null);
                  setAttempt((n) => n + 1);
                }}
              >
                Retry
              </Button>
            </AlertAction>
          </Alert>
        ) : (
          <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
            <LoaderCircle className="size-4 animate-spin motion-reduce:animate-none" aria-hidden />
            {initial ? "Loading your lesson." : "Writing your lesson..."}
          </p>
        )}
      </div>
    );
  }

  return (
    <Stage
      {...props}
      episode={loaded.episode}
      rev={loaded.rev}
      nextChunk={loaded.nextChunk}
      session={session}
      setSession={setSession}
      state={state}
      dispatch={dispatch}
      send={send}
      onChunk={mergeChunk}
      token={token}
      error={error}
      setError={setError}
      captions={captions}
      setCaptions={setCaptions}
    />
  );
}

type StageProps = Props & {
  episode: Episode;
  rev: string;
  nextChunk: string | null;
  session: Session | null;
  setSession: (session: Session) => void;
  state: PlayerState;
  dispatch: Dispatch<PlayerEvent>;
  send: <R>(type: string, payload: Record<string, unknown>) => Promise<R | undefined>;
  onChunk: (data: EpisodeResponse) => void;
  token: () => Promise<string>;
  error: string | null;
  setError: (error: string | null) => void;
  captions: boolean;
  setCaptions: (update: (value: boolean) => boolean) => void;
};

function Stage({
  projectId,
  topicId,
  topic,
  prevHref,
  nextHref,
  prevTitle,
  nextTitle,
  topicIndex,
  topicTotal,
  projectSummary,
  projectList,
  reviewDue,
  onTutor,
  episode,
  rev,
  nextChunk,
  session,
  setSession,
  state,
  dispatch,
  send,
  onChunk,
  token,
  error,
  setError,
  captions,
  setCaptions,
}: StageProps) {
  const { timeline } = episode;
  const chapters = chaptersOf(episode);
  const { cursor, mode, detour } = state;
  const item = timeline[cursor.index];
  const chapterIndex = chapterAt(episode, cursor.index);
  const furthest = Math.max(session?.furthest ?? 0, cursor.index);
  const conceptName = (id?: string) => episode.concepts.find((concept) => concept.id === id)?.name ?? "this idea";
  const inDetour = mode === "detour" || mode === "detour_check";

  const pretestKey = `pretest:${topicId}:${rev}`;
  const [pretestDoneKey, setPretestDoneKey] = useState<string | null>(null);
  const pretestDone = pretestDoneKey === pretestKey || pretestStored(pretestKey);
  const freshStart = (session?.furthest ?? 0) === 0 && cursor.index === 0 && cursor.beat === 0 && !inDetour;
  const [learningMode, setLearningMode] = useState<LearningMode | null>(storedMode);
  const showMode = freshStart && learningMode === null;
  const textMode = learningMode === "text";
  const showPretest = Boolean(episode.pretest) && freshStart && !pretestDone && !showMode;
  const held = showMode || showPretest;
  const chooseMode = useCallback((choice: LearningMode) => {
    try {
      localStorage.setItem(MODE_KEY, choice);
    } catch {
      // Storage can be unavailable in private mode; the choice still applies for this visit.
    }
    setLearningMode(choice);
  }, []);
  const finishPretest = useCallback(() => {
    try {
      localStorage.setItem(pretestKey, "1");
    } catch {
      // Storage can be unavailable in private mode; the card still closes for this visit.
    }
    setPretestDoneKey(pretestKey);
  }, [pretestKey]);

  const seek = useCallback(
    (to: Cursor) => {
      const target = timeline[to.index];
      if (!target || !canSeekFrom({ furthest }, cursor, item?.kind, to.index)) return;
      const leavingSegment = item?.kind === "segment" && to.index > cursor.index;
      dispatch({ type: "seek", cursor: to, kind: target.kind });
      if (leavingSegment) {
        const index = cursor.index;
        void send("segment_done", { index })
          .then(() => send("seek", { index: to.index, beat: to.beat }))
          .catch(() => {});
        return;
      }
      void send("seek", { index: to.index, beat: to.beat }).catch(() => {});
    },
    [cursor, dispatch, furthest, item?.kind, send, timeline],
  );

  const stepBeat = useCallback(
    (delta: 1 | -1) => {
      if (item?.kind === "segment") {
        const beat = cursor.beat + delta;
        if (beat >= 0 && beat < item.scene.beats.length) return seek({ index: cursor.index, beat });
      }
      const index = cursor.index + delta;
      const target = timeline[index];
      if (!target) return;
      seek({
        index,
        beat: delta < 0 && target.kind === "segment" ? target.scene.beats.length - 1 : 0,
      });
    },
    [cursor, item, seek, timeline],
  );

  const [detourError, setDetourError] = useState<string | null>(null);
  const [detourTry, setDetourTry] = useState(0);
  const [detourPlayer, setDetourPlayer] = useState(DETOUR_START);
  const detourKey = !LIVE && detour && !detour.data ? `${detour.concept}:${detour.rung}:${detourTry}` : null;
  const heardRef = useRef(state.heard);
  useEffect(() => {
    heardRef.current = state.heard;
  }, [state.heard]);
  useEffect(() => {
    if (!detourKey || !detour) return;
    let cancelled = false;
    (async () => {
      try {
        const data = await requestDetour(await token(), projectId, topicId, {
          lesson_rev: rev,
          index: detour.returnTo.index,
          beat: detour.returnTo.beat,
          reason: detour.reason,
          level: detour.rung,
          concept_id: detour.concept,
          wrong_choice: detour.wrongChoice,
          missing_idea: detour.missingIdea,
          question: detour.question,
          heard: [...heardRef.current].map((key) => key.split(".").map(Number) as [number, number]),
        });
        if (!cancelled) dispatch({ type: "detourReady", data });
      } catch (err) {
        if (!cancelled) setDetourError(errorText(err));
      }
    })();
    return () => {
      cancelled = true;
    };
    // The key captures everything that should trigger a new request.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [detourKey]);

  const [chunkResult, setChunkResult] = useState<{ request: string; error: string | null } | null>(
    null,
  );
  const [chunkTry, setChunkTry] = useState(0);
  const pendingAdvance = useRef<number | null>(null);
  const atPrefixEnd = cursor.index >= Math.max(0, timeline.length - 2);
  const chunkRequest = atPrefixEnd && nextChunk && !inDetour ? `${nextChunk}:${chunkTry}` : null;
  const chunkSettled = chunkRequest && chunkResult?.request === chunkRequest ? chunkResult : null;
  const pendingChunk = chunkRequest && !chunkSettled ? nextChunk : null;
  const chunkError = chunkSettled?.error ?? null;
  useEffect(() => {
    if (!chunkRequest || !nextChunk) return;
    let cancelled = false;
    (async () => {
      try {
        const data = await loadChunk(await token(), projectId, topicId, nextChunk, rev);
        if (cancelled) return;
        onChunk(data);
        setChunkResult({ request: chunkRequest, error: null });
      } catch (err) {
        if (cancelled) return;
        setChunkResult({ request: chunkRequest, error: errorText(err) });
      }
    })();
    return () => {
      cancelled = true;
      setChunkResult(null);
    };
    // The key captures everything that should trigger a new request.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chunkRequest]);

  useEffect(() => {
    const index = pendingAdvance.current;
    if (index === null) return;
    if (cursor.index !== index) {
      pendingAdvance.current = null;
      return;
    }
    const next = timeline[index + 1];
    if (!next) return;
    pendingAdvance.current = null;
    dispatch({ type: "segmentEnded", index, next: next.kind });
  }, [cursor.index, dispatch, timeline]);

  const continueFrom = useCallback(
    (index: number) => {
      const next = timeline[index + 1];
      if (!next && nextChunk) {
        pendingAdvance.current = index;
        dispatch({ type: "pause" });
        return;
      }
      dispatch({ type: "segmentEnded", index, next: next?.kind });
    },
    [dispatch, nextChunk, timeline],
  );

  const openDetour = useCallback(
    (
      reason: DetourReason,
      extra: {
        rung?: Rung;
        wrongChoice?: number;
        missingIdea?: string;
        concept?: string;
        question?: string;
      } = {},
    ) => {
      const concept = extra.concept ?? conceptAt(episode, cursor.index, session);
      if (!concept) return;
      setDetourError(null);
      setDetourPlayer(DETOUR_START);
      dispatch({ type: "confused", concept, reason, ...extra });
    },
    [cursor.index, dispatch, episode, session, setDetourError, setDetourPlayer],
  );

  const canAsk = !inDetour || (mode === "detour" && detour?.reason === "doubt" && Boolean(detour.data));
  const voiceAvailable = useSyncExternalStore(noSubscribe, listenAvailable, () => false);
  const [voiceEnabled, setVoiceEnabled] = useState(false);
  const [voicePhase, setVoicePhase] = useState<VoicePhase>("idle");
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [voiceAttempt, setVoiceAttempt] = useState(0);
  const voiceTurn = useRef<DoubtTurn | null>(null);
  const cancelVoice = useCallback(() => {
    const turn = voiceTurn.current;
    voiceTurn.current = null;
    turn?.handle?.stop();
    setVoicePhase("idle");
    return turn !== null && turn.phase !== "armed";
  }, []);
  const releaseVoicePause = useCallback(() => {
    if (!cancelVoice()) return;
    if (inDetour) setDetourPlayer((prev) => ({ ...prev, paused: false }));
    else dispatch({ type: "toggle" });
  }, [cancelVoice, dispatch, inDetour]);

  const confuse = useCallback(
    (reason: "lost" | "doubt", question?: string) => {
      if (!canAsk || mode === "complete" || mode === "handoff" || mode === "loading") return;
      cancelVoice();
      const concept = conceptAt(episode, cursor.index, session);
      void send("confused", {
        index: cursor.index,
        beat: cursor.beat,
        concept_id: concept,
      }).catch(() => {});
      openDetour(reason, { concept, question });
    },
    [canAsk, cancelVoice, cursor, episode, mode, openDetour, send, session],
  );
  const lost = useCallback(() => confuse("lost"), [confuse]);
  const [doubt, setDoubt] = useState("");
  const askDoubt = (event: FormEvent) => {
    event.preventDefault();
    const question = doubt.trim();
    if (!question) return;
    setDoubt("");
    setAskOpen(false);
    confuse("doubt", question);
  };

  const leaveDetour = useCallback(() => {
    if (!detour) return;
    setDetourPlayer(DETOUR_START);
    const item = timeline[detour.returnTo.index];
    if (detour.reason === "doubt" && detour.returnMode === "playing" && item?.kind === "segment") {
      const resume = doubtResume(detour.returnTo, detour.progress, item.scene.beats.length);
      if (resume === "segmentEnd") {
        const { index } = detour.returnTo;
        dispatch({ type: "detourDone", cursor: { index, beat: 0 } });
        void send("segment_done", { index }).catch(() => {});
        continueFrom(index);
        return;
      }
      dispatch({ type: "detourDone", cursor: resume.cursor });
      void send("seek", {
        index: resume.cursor.index,
        beat: resume.cursor.beat,
      }).catch(() => {});
      return;
    }
    const to = detour.returnMode === "playing" ? resumeCursor(detour.returnTo, detour.progress) : detour.returnTo;
    dispatch({ type: "detourDone" });
    void send("seek", { index: to.index, beat: to.beat }).catch(() => {});
  }, [continueFrom, detour, dispatch, send, timeline]);

  const onSegmentEnd = useCallback(
    (index: number) => {
      continueFrom(index);
      void send("segment_done", { index }).catch(() => {});
    },
    [continueFrom, send],
  );

  const escalate = (rung: Rung) => {
    if (!detour) return;
    void send("reteach_shown", { concept_id: detour.concept, rung }).catch(() => {});
    openDetour(detour.reason, { concept: detour.concept, rung });
  };
  const handoff = () => {
    if (detour) void send("handoff", { concept_id: detour.concept }).catch(() => {});
    onTutor();
  };
  const skipShaky = async () => {
    if (!detour) return;
    const back = detour.returnTo.index;
    const skippedCheck = timeline[back]?.kind === "check" || timeline[back]?.kind === "short";
    let skipped = true;
    await send("skip_shaky", { concept_id: detour.concept }).catch(() => {
      skipped = false;
    });
    setDetourPlayer(DETOUR_START);
    if (skipped && skippedCheck) {
      dispatch({ type: "detourDone" });
      continueFrom(back);
      return;
    }
    leaveDetour();
  };

  const togglePlay = useCallback(() => dispatch({ type: "toggle" }), [dispatch]);
  const detourScene = inDetour ? detour?.data?.scene : undefined;
  const seekDetour = useCallback(
    (beat: number) => {
      dispatch({ type: "detourReplay" });
      setDetourPlayer((prev) => ({ beat, take: prev.take + 1, paused: false, progress: 0 }));
    },
    [dispatch],
  );
  const transport = useMemo(
    () =>
      LIVE
        ? { playing: false }
        : inDetour
        ? {
            playing: mode === "detour" && Boolean(detourScene) && !detourPlayer.paused,
            toggle:
              mode === "detour" && detourScene
                ? () => setDetourPlayer((prev) => ({ ...prev, paused: !prev.paused }))
                : undefined,
            replay: detourScene ? () => seekDetour(0) : undefined,
            back: detourScene && detourPlayer.beat > 0 ? () => seekDetour(detourPlayer.beat - 1) : undefined,
            forward:
              detourScene && detourPlayer.beat < detourScene.beats.length - 1
                ? () => seekDetour(detourPlayer.beat + 1)
                : undefined,
          }
        : {
            playing: mode === "playing",
            toggle: !held && (mode === "playing" || mode === "paused") ? togglePlay : undefined,
            replay: item?.kind === "segment" ? () => seek({ index: cursor.index, beat: 0 }) : undefined,
            back: !held && (cursor.index > 0 || cursor.beat > 0) ? () => stepBeat(-1) : undefined,
            forward: !held ? () => stepBeat(1) : undefined,
          },
    [cursor, detourPlayer, detourScene, held, inDetour, item, mode, seek, seekDetour, stepBeat, togglePlay],
  );

  const toggleTransport = useCallback(() => {
    cancelVoice();
    transport.toggle?.();
  }, [cancelVoice, transport]);

  const gated =
    held ||
    mode === "check" ||
    mode === "feedback" ||
    mode === "short" ||
    mode === "teachback" ||
    mode === "detour_check";

  const [notesOpen, setNotesOpen] = useState(false);
  const [topicsOpen, setTopicsOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [askOpen, setAskOpen] = useState(false);
  const askWrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setTopicsOpen(false);
        setSettingsOpen(false);
        setAskOpen(false);
        setNotesOpen(false);
        return;
      }
      const target = event.target as HTMLElement | null;
      if (event.key === "t" || event.key === "T") {
        if (target?.closest("input, textarea, select, [contenteditable='true']")) return;
        if (!topicsOpen && transport.playing) toggleTransport();
        setTopicsOpen((open) => !open);
        setSettingsOpen(false);
        setAskOpen(false);
        return;
      }
      if (target?.closest("dialog, [role='dialog'], input, textarea, select, [contenteditable='true']")) return;
      if (event.key === "c" || event.key === "C") {
        setCaptions((value) => !value);
        return;
      }
      if (gated || LIVE) return;
      if (event.key === " ") {
        if (target?.closest("button, a")) return;
        event.preventDefault();
        toggleTransport();
      } else if (event.key === "ArrowLeft" && event.shiftKey) {
        event.preventDefault();
        transport.replay?.();
      } else if (event.key === "ArrowLeft") {
        event.preventDefault();
        transport.back?.();
      } else if (event.key === "ArrowRight") {
        event.preventDefault();
        transport.forward?.();
      } else if (event.key === "?") {
        setAskOpen(false);
        lost();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [gated, lost, setCaptions, toggleTransport, topicsOpen, transport]);

  const shown = item?.kind === "segment" ? { index: cursor.index, item } : lastSegmentAt(timeline, cursor.index);
  const shownIndex = shown?.index;
  useEffect(() => {
    if (LIVE || shownIndex === undefined) return;
    const next = timeline[shownIndex + 1];
    if (next?.kind === "segment") warmBeats(next.scene.beats, () => token());
  }, [shownIndex, timeline, token]);
  const detourData = inDetour ? detour?.data : undefined;
  const detourCheck =
    mode === "detour_check" && detour?.data?.check && detour.reason !== "doubt" ? detour.data.check : null;
  const detourEnd =
    mode === "detour_check" && detour?.data && (detour.reason === "doubt" || !detour.data.check) ? detour : null;
  const higher = detourEnd ? nextRung(detourEnd.rung) : null;
  const topics = topicsOf(episode, cursor.index);
  const idle = held || mode === "complete" || mode === "loading" || mode === "handoff";
  const askDisabled = idle || gated || Boolean(pendingChunk);
  const detourLoading = inDetour && Boolean(detour) && !detourData;

  const voiceEligible =
    !LIVE && !textMode && !askDisabled && canAsk && !topicsOpen &&
    item?.kind === "segment" && Boolean(conceptAt(episode, cursor.index, session));
  const voiceRunning =
    voiceEnabled && voiceEligible && !(askOpen && doubt) &&
    (transport.playing || voicePhase !== "idle");
  const narrationPlaying = useEffectEvent(() => transport.playing);
  const submitSpokenDoubt = useEffectEvent((question: string) => {
    setAskOpen(false);
    confuse("doubt", question);
  });

  useLayoutEffect(() => {
    if (!voiceRunning) return;
    const turn: DoubtTurn = { phase: "armed" };
    voiceTurn.current = turn;
    const current = () => voiceTurn.current === turn;
    const retry = () => {
      releaseVoicePause();
      setVoiceAttempt((attempt) => attempt + 1);
    };
    const fail = (message: string) => {
      if (!current()) return;
      releaseVoicePause();
      setVoiceEnabled(false);
      setVoiceError(message);
    };
    turn.handle = listen(
      async (audio) => {
        if (!current() || turn.phase !== "listening") return;
        turn.phase = "transcribing";
        setVoicePhase("transcribing");
        try {
          const auth = await token();
          if (!current()) return;
          const question = (await transcribe(auth, audio)).trim();
          if (!current()) return;
          if (question) submitSpokenDoubt(question);
          else retry();
        } catch (err) {
          fail(errorText(err));
        }
      },
      () => {
        if (current() && turn.phase !== "transcribing") retry();
      },
      fail,
      {
        isPlaybackActive: () => current() && narrationPlaying(),
        onVoiceStart: () => {
          if (!current() || turn.phase !== "armed" || !narrationPlaying()) return;
          turn.phase = "listening";
          setVoicePhase("listening");
          if (inDetour) setDetourPlayer((prev) => ({ ...prev, paused: true }));
          else dispatch({ type: "pause" });
        },
      },
    );
    return () => {
      if (current()) cancelVoice();
    };
  }, [cancelVoice, detourPlayer.take, dispatch, inDetour, projectId, releaseVoicePause, rev, state.take, token, topicId, voiceAttempt, voiceRunning]);

  const caption =
    detourScene && !detourCheck
      ? detourScene.beats[detourPlayer.beat]?.say
      : item?.kind === "segment" && !inDetour && !held
        ? item.scene.beats[cursor.beat]?.say
        : undefined;
  const prevCaption =
    detourScene && !detourCheck
      ? detourPlayer.beat > 0
        ? detourScene.beats[detourPlayer.beat - 1]?.say
        : undefined
      : item?.kind === "segment" && !inDetour && !held && cursor.beat > 0
        ? item.scene.beats[cursor.beat - 1]?.say
        : undefined;
  const captionProgress = detourScene
    ? detourPlayer.progress
    : transport.playing || mode === "paused"
      ? state.progress
      : 1;

  useEffect(() => {
    if (!canAsk || askDisabled) setAskOpen(false);
  }, [askDisabled, canAsk]);

  useEffect(() => {
    if (!askOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (askWrapRef.current?.contains(event.target as Node)) return;
      setAskOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [askOpen]);

  const feedbackArtwork = (
    <ProjectIllustration projectId={projectId} topicId={topicId} className="mt-2 size-20 object-contain" />
  );
  const solo = showMode || showPretest || mode === "complete";
  const onboardCard = showMode ? (
    <ModeCard onChoose={chooseMode} />
  ) : showPretest && episode.pretest ? (
    <PretestCard prompt={episode.pretest} onStart={finishPretest} onSkip={finishPretest} />
  ) : mode === "complete" ? (
    <CompleteCard next={episode.next} nextHref={nextHref} nextTitle={nextTitle} />
  ) : !inDetour && (mode === "check" || mode === "feedback") && item?.kind === "check" ? (
    <CheckCard
      key={`${cursor.index}:${state.take}`}
      question={item.question}
      options={item.options}
      state={state}
      feedbackArtwork={feedbackArtwork}
      onSubmit={async (choice, confidence) => {
        const result = await send<{
          correct: boolean;
          explanation: string;
        }>("check_answered", {
          index: cursor.index,
          choice,
          confidence,
        });
        if (result)
          dispatch({
            type: "answer",
            feedback: {
              correct: result.correct,
              explanation: result.explanation,
              choice,
              confidence,
            },
          });
      }}
      onContinue={() => continueFrom(cursor.index)}
      onDetour={(choice) =>
        openDetour("wrong", {
          wrongChoice: choice,
          concept: item.assesses[0],
        })
      }
    />
  ) : !inDetour && mode === "short" && item?.kind === "short" ? (
    <ShortCard
      key={`${cursor.index}:${state.take}`}
      token={token}
      voice={!textMode}
      prompt={item.prompt}
      feedbackArtwork={feedbackArtwork}
      onGrade={async (text, clientId) => {
        const result = await gradeShort(await token(), projectId, topicId, {
          index: cursor.index,
          text,
          client_id: clientId,
        });
        setSession(result.session);
        return result;
      }}
      onContinue={() => continueFrom(cursor.index)}
      onDetour={(missingIdea) => openDetour("wrong", { concept: item.assesses[0], missingIdea })}
    />
  ) : !inDetour && mode === "teachback" && item?.kind === "teachback" ? (
    <TeachbackCard
      key={`${cursor.index}:${state.take}`}
      token={token}
      voice={!textMode}
      prompt={item.prompt}
      session={session}
      conceptName={conceptName}
      feedbackArtwork={feedbackArtwork}
      onGrade={async (text) => {
        const t = await token();
        const result = await gradeTeachBack(t, {
          project_id: projectId,
          topic_id: topicId,
          section: chapterIndex,
          text,
          peeked: false,
        });
        const { session: next } = await loadEpisode(t, projectId, topicId);
        setSession(next);
        const concepts = Object.values(next.concepts);
        if (next.phase === "complete" || (concepts.length && concepts.every((c) => c.status === "mastered"))) {
          dispatch({ type: "teachbackGraded", mastered: true });
        } else if (next.phase === "playing" && next.cursor.index > cursor.index) {
          dispatch({
            type: "segmentEnded",
            index: cursor.index,
            next: timeline[cursor.index + 1]?.kind,
          });
        }
        return result;
      }}
      onDetour={(concept, missingIdea) => openDetour("gap", { concept, missingIdea })}
    />
  ) : inDetour && detour && detourData && detourCheck ? (
    <DetourPanel
      key={`${detour.concept}:${detour.rung}`}
      data={detourData}
      check={detourCheck}
      reteach={state.reteach}
      feedbackArtwork={feedbackArtwork}
      onBack={leaveDetour}
      onEscalate={escalate}
      onHandoff={handoff}
      onSkip={skipShaky}
      onAnswer={async (choice) => {
        const result = await send<Reteach>("reteach_answered", {
          concept_id: detour.concept,
          rung: detour.rung,
          choice,
        });
        if (result) dispatch({ type: "reteachAnswered", reteach: result });
      }}
    />
  ) : null;
  const faded = !LIVE && !solo && !inDetour && Boolean(onboardCard);

  const liveMode = inDetour ? "reteach" : item?.kind === "segment" ? "segment" : "checkpoint";
  const liveNextLabel =
    liveMode === "reteach"
      ? detour && timeline[detour.returnTo.index]?.kind === "segment"
        ? "Back to the lesson"
        : "Try the check again"
      : liveMode === "segment"
        ? "Continue"
        : null;
  const advanceLive = () => (liveMode === "reteach" ? leaveDetour() : onSegmentEnd(cursor.index));
  const liveNext = liveNextLabel
    ? { label: liveNextLabel, onClick: advanceLive, disabled: liveMode === "segment" && Boolean(pendingChunk) }
    : undefined;
  const liveAction = liveNextLabel && (
    <button
      type="button"
      className="lesson-btn is-primary"
      disabled={liveMode === "segment" && Boolean(pendingChunk)}
      onClick={advanceLive}
    >
      {liveNextLabel}
      {liveMode === "segment" && <ArrowRight className="size-4" aria-hidden />}
    </button>
  );
  const segmentCount = timeline.filter((entry) => entry.kind === "segment").length;
  const railLabel = inDetour
    ? "Reteach"
    : item?.kind === "segment"
      ? `Section ${timeline.slice(0, cursor.index + 1).filter((entry) => entry.kind === "segment").length} of ${segmentCount}`
      : item?.kind === "teachback"
        ? "Teach-back"
        : `Check ${timeline.slice(0, cursor.index + 1).filter((entry) => entry.kind === "check" || entry.kind === "short").length}`;
  const rail = LIVE
    ? {
        label: railLabel,
        steps: timeline.map((entry, index) => ({
          dot: entry.kind !== "segment",
          state: index < cursor.index ? ("done" as const) : index === cursor.index ? ("now" as const) : undefined,
        })),
      }
    : undefined;

  const hairline: { key: string; cls: string }[] = inDetour
    ? detourScene
      ? detourScene.beats.map((_, b) => ({
          key: `d${b}`,
          cls: b < detourPlayer.beat ? "is-done" : b === detourPlayer.beat && mode === "detour" ? "is-current" : "",
        }))
      : []
    : timeline.flatMap((entry, index) =>
        entry.kind !== "segment"
          ? []
          : entry.scene.beats.map((_, b) => {
              const done = index < cursor.index || (index === cursor.index && b < cursor.beat);
              const current = index === cursor.index && b === cursor.beat && !gated;
              return {
                key: `${index}-${b}`,
                cls: done ? "is-done" : current ? "is-current" : "",
              };
            }),
      );

  const sheetSteps: { index: number; beat: number; text: string }[] = [];
  const currentTopic = topics.find((entry) => entry.status === "current");
  if (currentTopic) {
    let start = 0;
    let end = timeline.length;
    let found = true;
    if (episode.chunks?.length) {
      const first = timeline.findIndex((entry) => entry.kind !== "teachback" && entry.chunk === currentTopic.id);
      if (first < 0) found = false;
      else {
        start = first;
        const next = timeline.findIndex(
          (entry, index) =>
            index > first && entry.kind !== "teachback" && Boolean(entry.chunk) && entry.chunk !== currentTopic.id,
        );
        end = next < 0 ? timeline.length : next;
      }
    } else if (chapters.length > 1) {
      const chapter = chapters.find((entry) => String(entry.start) === currentTopic.id);
      if (!chapter) found = false;
      else {
        start = chapter.start;
        end = chapter.end;
      }
    } else {
      start = Number(currentTopic.id) || 0;
      end = start + 1;
    }
    if (found) {
      timeline.slice(start, end).forEach((entry, offset) => {
        if (entry.kind !== "segment") return;
        entry.scene.beats.forEach((beat, index) => {
          sheetSteps.push({ index: start + offset, beat: index, text: beat.say });
        });
      });
    }
  }

  const sheetTopics: SheetLessonTopic[] = topics;
  const sheetProject: SheetProject = projectSummary ?? {
    id: projectId,
    title: topic.title,
    done: 0,
    total: topicTotal ?? 1,
    reviewDue: reviewDue ?? 0,
    topics: [{ id: topicId, title: topic.title, status: "current" }],
  };

  const tray = !LIVE || Boolean(pendingChunk) || Boolean(chunkError);

  const hint =
    held ||
    mode === "check" ||
    mode === "feedback" ||
    mode === "short" ||
    mode === "teachback" ||
    Boolean(detourCheck)
      ? "Answer on the board to carry on."
      : null;

  return (
    <div className="lesson-screen">
      <div className="lesson-main">
      <LessonHeader
        title={topic.title}
        topicsOpen={topicsOpen}
        onTopics={() => {
          if (!topicsOpen && transport.playing) toggleTransport();
          setTopicsOpen((open) => !open);
          setSettingsOpen(false);
          setAskOpen(false);
        }}
        reviewDue={reviewDue}
        notesOpen={!LIVE && notesOpen}
        onNotes={LIVE ? undefined : () => setNotesOpen((open) => !open)}
        settingsOpen={settingsOpen}
        onSettings={() => {
          setSettingsOpen((open) => !open);
          setAskOpen(false);
        }}
        error={error}
        onDismissError={() => setError(null)}
        rail={rail}
        action={LIVE ? liveAction : undefined}
      />

      <section className={cn("lesson-board", inDetour && "is-detour", !tray && "is-closed")} aria-label="Whiteboard">
        {inDetour && detour && (
          <div className="flex flex-none items-center gap-3 border-b border-[var(--ls-line)] px-4 py-2">
            <div className="min-w-0 flex-1">
              {detour.reason === "doubt" && detour.question && (
                <p className="text-xs text-[var(--ls-ink-3)]">Your doubt</p>
              )}
              <h2 id="detour-heading" className="line-clamp-2 text-sm font-medium text-pretty">
                {LIVE
                  ? `Reteaching ${conceptName(detour.concept)}`
                  : detour.reason === "doubt"
                    ? (detour.question ?? "Your doubt")
                    : `Detour · simpler take on ${conceptName(detour.concept)}`}
              </h2>
            </div>
            {!LIVE && (
              <button type="button" className="lesson-btn is-ghost" onClick={leaveDetour}>
                Back to the lesson
              </button>
            )}
          </div>
        )}

        <div className={cn("lesson-board-body", faded && "is-faded")}>
          {inDetour && detour && detourData && detour.reason !== "doubt" && (
            <aside className="lesson-legend" aria-label="Analogy">
              <p className="board-eyebrow">Analogy: {detourData.analogy.source}</p>
              <dl className="grid grid-cols-[auto_auto_1fr] items-center gap-x-2 gap-y-1 text-[13px] text-[var(--ls-ink-2)]">
                {detourData.analogy.mapping.map((pair, index) => (
                  <Fragment key={index}>
                    <dt>{pair.from}</dt>
                    <ArrowRight className="size-3.5 text-[var(--ls-ink-3)]" aria-hidden />
                    <dd className="font-semibold text-[var(--ls-ink)]">{pair.to}</dd>
                  </Fragment>
                ))}
              </dl>
              {detourData.analogy.breaks && (
                <p className="mt-2 text-xs text-[var(--ls-ink-3)]">Where it breaks: {detourData.analogy.breaks}</p>
              )}
            </aside>
          )}

          {!solo && (
            <div className={cn("lesson-scene", LIVE && "is-live")}>
              {LIVE ? (
                <LiveLessonBoard
                  projectId={projectId}
                  topicId={topicId}
                  itemKey={String(cursor.index)}
                  rate={state.rate}
                  mode={liveMode}
                  next={liveNext}
                  overlay={onboardCard && <div className="live-lesson-overlay">{onboardCard}</div>}
                  notes={
                    <ProjectNotes
                      key={projectId}
                      projectId={projectId}
                      topicId={topicId}
                      flush
                    />
                  }
                />
              ) : inDetour ? (
                detourData &&
                detour && (
                  <BoardPlayer
                    key={`${detour.concept}:${detour.rung}:${detourPlayer.take}`}
                    scene={detourData.scene}
                    startBeat={detourPlayer.beat}
                    paused={detourPlayer.paused}
                    rate={state.rate}
                    muted={textMode}
                    bare
                    className="min-h-0 flex-1"
                    onBeat={(beat, progress) =>
                      setDetourPlayer((prev) =>
                        prev.beat === beat && Math.abs(prev.progress - progress) < 0.02
                          ? prev
                          : { ...prev, beat, progress },
                      )
                    }
                    onEnded={() => dispatch({ type: "detourEnded" })}
                  />
                )
              ) : (
                shown &&
                !held && (
                  <BoardPlayer
                    key={`${shown.index}:${state.take}`}
                    scene={shown.item.scene}
                    startBeat={shown.index === cursor.index ? cursor.beat : shown.item.scene.beats.length}
                    preview={shown.index !== cursor.index}
                    paused={mode !== "playing"}
                    muted={textMode}
                    rate={state.rate}
                    bare
                    className="min-h-0 flex-1"
                    onBeat={(beat, progress) => {
                      if (shown.index === cursor.index && progress > 0)
                        dispatch({
                          type: "beatHeard",
                          index: shown.index,
                          beat,
                          progress,
                        });
                    }}
                    onEnded={() => onSegmentEnd(shown.index)}
                  />
                )
              )}
            </div>
          )}

          {!LIVE && !onboardCard && !inDetour && shown && (
            <ProjectIllustration
              projectId={projectId}
              topicId={topicId}
              className="mx-auto mb-3 max-h-[min(14dvh,7rem)] w-28 max-w-[35%] shrink-0 object-contain min-[761px]:mx-4 min-[761px]:my-auto min-[761px]:w-36"
            />
          )}
          {onboardCard && (!LIVE || solo) && <div className={cn("lesson-onboard [justify-content:safe_center]!", solo && "is-solo")}>{onboardCard}</div>}
        </div>

        {!LIVE && (
          <div className="lesson-board-hairline" aria-hidden="true">
            {hairline.map((entry) => (
              <i key={entry.key} className={entry.cls} />
            ))}
          </div>
        )}
      </section>

      {tray && (
      <div className="lesson-tray">
        {!LIVE && (
          <button
            type="button"
            className="lesson-play"
            aria-label={transport.playing ? "Pause" : "Play"}
            title={transport.playing ? "Pause (Space)" : "Play (Space)"}
            disabled={!transport.toggle}
            onClick={toggleTransport}
          >
            {transport.playing ? <Pause size={18} aria-hidden /> : <Play size={18} aria-hidden />}
          </button>
        )}

        <div className="lesson-caption-slot">
          {detourEnd ? (
            <div className="lesson-detour-end" aria-live="polite">
              {detourEnd.data?.bridge && (
                <p>
                  <small>Back in the lesson</small>
                  {detourEnd.data.bridge}
                </p>
              )}
              <div className="flex flex-wrap items-center gap-2">
                {detourEnd.reason === "doubt" || higher ? (
                  <>
                    <button type="button" className="lesson-btn is-primary" onClick={leaveDetour}>
                      Got it
                    </button>
                    {higher ? (
                      <button type="button" className="lesson-btn" onClick={() => escalate(higher)}>
                        {detourEnd.reason === "doubt" ? "Explain another way" : "Still fuzzy"}
                      </button>
                    ) : (
                      <HandoffButtons onHandoff={handoff} onSkip={skipShaky} />
                    )}
                  </>
                ) : (
                  <HandoffButtons onHandoff={handoff} onSkip={skipShaky} />
                )}
              </div>
            </div>
          ) : voiceRunning && voicePhase !== "idle" ? (
            voicePhase === "listening" ? (
              <div className="lesson-listening" role="status">
                <span className="lesson-meter" aria-hidden="true">
                  <i />
                  <i />
                  <i />
                  <i />
                  <i />
                </span>
                Listening
                <span>The lesson is paused.</span>
              </div>
            ) : (
              <p className="lesson-status" role="status">
                <LoaderCircle className="size-4 lesson-spin" aria-hidden />
                Transcribing…
              </p>
            )
          ) : detourLoading && detour ? (
            detourError ? (
              <p className="lesson-status" role="alert">
                <span className="marker-red">{detourError}</span>
                <button
                  type="button"
                  className="lesson-btn"
                  onClick={() => {
                    setDetourError(null);
                    setDetourTry((n) => n + 1);
                  }}
                >
                  Retry
                </button>
              </p>
            ) : (
              <p className="lesson-status" role="status">
                <LoaderCircle className="size-4 lesson-spin" aria-hidden />
                {detour.reason === "doubt" ? "Working through your doubt." : "Let’s try that a different way."}
              </p>
            )
          ) : pendingChunk ? (
            <p className="lesson-status" role="status">
              <LoaderCircle className="size-4 lesson-spin" aria-hidden />
              Writing the next part...
            </p>
          ) : chunkError ? (
            <p className="lesson-status" role="alert">
              <span className="marker-red">{chunkError}</span>
              <button type="button" className="lesson-btn" onClick={() => setChunkTry((n) => n + 1)}>
                Retry
              </button>
            </p>
          ) : voiceError ? (
            <p className="lesson-status marker-red" role="alert">{voiceError}</p>
          ) : captions && caption ? (
            <LessonVoiceLine prev={prevCaption} text={caption} progress={captionProgress} textMode={textMode} />
          ) : hint ? (
            <p className="lesson-caption-hint">{hint}</p>
          ) : null}
        </div>

        {!LIVE && (
          <div ref={askWrapRef} className="lesson-ask-wrap flex items-center gap-1">
            {(!textMode || voiceEnabled) && (canAsk || voiceEnabled) && (
              <button
                type="button"
                className="lesson-icon-btn"
                aria-label="Hands-free microphone"
                aria-pressed={voiceEnabled}
                title={
                  !voiceAvailable
                    ? "Voice input isn't available in this browser"
                    : voiceEnabled
                      ? "Turn off hands-free microphone"
                      : "Turn on hands-free microphone during narration"
                }
                disabled={!voiceEnabled && (!voiceAvailable || !voiceEligible)}
                onClick={() => {
                  setVoiceError(null);
                  if (voiceEnabled) releaseVoicePause();
                  else unlockSpeech();
                  setVoiceEnabled(!voiceEnabled);
                }}
              >
                {voiceEnabled ? <Mic size={16} aria-hidden /> : <MicOff size={16} aria-hidden />}
              </button>
            )}
            {canAsk && (
              <button
                type="button"
                className="lesson-ask-btn"
                aria-expanded={askOpen}
                disabled={askDisabled}
                title="Ask a doubt, or say you are lost (?)"
                onClick={() => {
                  setAskOpen((open) => !open);
                  setSettingsOpen(false);
                }}
              >
                <MessageSquare className="size-4" aria-hidden />
                Ask
              </button>
            )}
            {canAsk && askOpen && !askDisabled && (
              <div className="lesson-ask-pop" role="dialog" aria-label="Ask about this part">
                <button
                  type="button"
                  className="lesson-lost-row"
                  onClick={() => {
                    setAskOpen(false);
                    lost();
                  }}
                >
                  <b>Lost me</b>
                  <span>Explain this part a simpler way</span>
                  <kbd>?</kbd>
                </button>
                <div className="lesson-chip-row">
                  {PROMPTS.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      className="lesson-chip"
                      onClick={() => {
                        setAskOpen(false);
                        confuse("doubt", prompt);
                      }}
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
                <form className={cn("lesson-ask-form", askDisabled && "is-off")} onSubmit={askDoubt}>
                  <input
                    value={doubt}
                    onChange={(event) => {
                      releaseVoicePause();
                      setDoubt(event.target.value);
                    }}
                    disabled={askDisabled}
                    placeholder="Ask a doubt about this part…"
                    aria-label="Ask a doubt about this part"
                  />
                  <button type="submit" className="lesson-ask-submit" disabled={askDisabled || !doubt.trim()}>
                    Ask
                  </button>
                </form>
              </div>
            )}
          </div>
        )}
      </div>
      )}
      </div>

      {!LIVE && notesOpen && (
        <ProjectNotesDrawer
          key={projectId}
          projectId={projectId}
          topicId={topicId}
          title={topic.title}
          onClose={() => setNotesOpen(false)}
        />
      )}

      <LessonTopicsSheet
        open={topicsOpen}
        onClose={() => setTopicsOpen(false)}
        lessonTitle={topic.title}
        lessonIndex={topicIndex ?? 0}
        lessonTotal={topicTotal ?? 1}
        topics={sheetTopics}
        steps={sheetSteps}
        current={{ index: cursor.index, beat: cursor.beat }}
        onSeek={(index, beat) => seek({ index, beat })}
        onReplay={transport.replay}
        onPrevStep={transport.back}
        onNextStep={transport.forward}
        prevHref={prevHref}
        prevTitle={prevTitle}
        nextHref={nextHref}
        nextTitle={nextTitle}
        project={sheetProject}
        projects={projectList ?? []}
      />

      <LessonSettings
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        rate={state.rate}
        onRate={(rate) => dispatch({ type: "rate", rate })}
        captions={captions}
        onCaptions={(on) => setCaptions(() => on)}
        voice={!textMode}
        onVoice={(on) => {
          if (!on) releaseVoicePause();
          chooseMode(on ? "interactive" : "text");
        }}
      />
    </div>
  );
}

function Choices({
  options,
  picked,
  locked,
  answer,
  onPick,
}: {
  options: string[];
  picked: number | null;
  locked: boolean;
  /** Known only after grading; marks right and wrong. */
  answer?: { correct: boolean; choice: number; answer?: number };
  onPick: (choice: number) => void;
}) {
  return (
    <div className="board-choices">
      {options.map((option, o) => {
        const state = !answer
          ? ""
          : o === answer.choice
            ? answer.correct
              ? "is-right"
              : "is-wrong"
            : o === answer.answer
              ? "is-revealed"
              : "";
        return (
          <button
            key={o}
            type="button"
            disabled={locked}
            aria-pressed={o === picked}
            onClick={() => onPick(o)}
            className={`board-choice ${state}`}
          >
            <span aria-hidden="true" className="board-choice-key">
              {LETTERS[o]}
            </span>
            <span className="board-choice-text">
              <LessonMarkdown inline>{option}</LessonMarkdown>
            </span>
          </button>
        );
      })}
    </div>
  );
}

function useFocusHeading(id: string) {
  useEffect(() => {
    document.getElementById(id)?.focus({ preventScroll: true });
  }, [id]);
}

function HandoffButtons({ onHandoff, onSkip }: { onHandoff: () => void; onSkip: () => void }) {
  return (
    <>
      <button type="button" className="lesson-btn is-primary" onClick={onHandoff}>
        Talk it through
      </button>
      <button type="button" className="lesson-btn" onClick={onSkip}>
        Keep going
      </button>
    </>
  );
}

function ModeCard({ onChoose }: { onChoose: (mode: LearningMode) => void }) {
  useFocusHeading("mode-q");
  const options = [
    {
      mode: "interactive",
      Icon: Mic,
      title: "Interactive with voice",
      copy: "Talk your doubts and answers. Narration plays aloud.",
    },
    {
      mode: "text",
      Icon: Keyboard,
      title: "Text-based",
      copy: "Type your doubts and answers. Read the board with captions, no audio.",
    },
  ] as const;

  return (
    <div className="board-card">
      <h2 id="mode-q" tabIndex={-1} className="board-question">
        How do you want to learn this lesson?
      </h2>
      <p className="board-note">You can switch anytime.</p>
      <div className="board-choices">
        {options.map(({ mode, Icon, title, copy }) => (
          <button key={mode} type="button" onClick={() => onChoose(mode)} className="board-choice">
            <span aria-hidden="true" className="board-choice-key">
              <Icon className="size-4" />
            </span>
            <span className="board-choice-text">
              <span className="flex items-center gap-2 font-semibold">
                {title}
                {mode === "interactive" && <span className="lesson-badge">Default</span>}
              </span>
              <span className="block text-sm text-[var(--ls-ink-2)]">{copy}</span>
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}

function PretestCard({ prompt, onStart, onSkip }: { prompt: string; onStart: () => void; onSkip: () => void }) {
  useFocusHeading("pretest-q");
  const [text, setText] = useState("");

  return (
    <div className="board-card">
      <p className="board-eyebrow">Before we start</p>
      <h2 id="pretest-q" tabIndex={-1} className="board-question">
        <LessonMarkdown inline>{prompt}</LessonMarkdown>
      </h2>
      <p className="board-note">Take a guess. It is not graded, and you can skip it.</p>
      <textarea
        value={text}
        onChange={(event) => setText(event.target.value)}
        rows={4}
        aria-label="Your guess"
        placeholder="Optional: write your best guess."
        className="board-input mt-3"
      />
      <div className="mt-4 flex flex-wrap gap-2">
        <button type="button" className="lesson-btn is-primary" onClick={onStart}>
          Start lesson
        </button>
        <button type="button" className="lesson-btn" onClick={onSkip}>
          Skip
        </button>
      </div>
    </div>
  );
}

function CompleteCard({
  next,
  nextHref,
  nextTitle,
}: {
  next?: string[];
  nextHref?: string;
  nextTitle?: string;
}) {
  useFocusHeading("lesson-complete");
  return (
    <div className="board-card">
      <h2 id="lesson-complete" tabIndex={-1} className="board-question">
        Lesson complete
      </h2>
      <p className="board-note">You explained every idea in this lesson.</p>
      {next?.length ? (
        <ul className="board-note list-disc space-y-1 pl-5">
          {next.map((question) => (
            <li key={question}>
              <LessonMarkdown inline>{question}</LessonMarkdown>
            </li>
          ))}
        </ul>
      ) : null}
      {nextHref && (
        <div className="mt-5 flex flex-wrap items-center gap-2">
          <Link href={nextHref} className="lesson-btn is-primary">
            {nextTitle ? `Next: ${nextTitle}` : "Next lesson"}
            <ArrowRight className="size-4" aria-hidden />
          </Link>
        </div>
      )}
    </div>
  );
}

const SHORT_STATUS: Record<TeachBackIdea["status"], string> = {
  present: "Present",
  missing: "Missing",
  contradicted: "Contradicted",
};

function ShortCard({
  token,
  voice,
  prompt,
  feedbackArtwork,
  onGrade,
  onContinue,
  onDetour,
}: {
  feedbackArtwork: ReactNode;
  token: () => Promise<string>;
  voice: boolean;
  prompt: string;
  onGrade: (text: string, clientId: string) => Promise<ShortGradeResult>;
  onContinue: () => void;
  onDetour: (missingIdea?: string) => void;
}) {
  useFocusHeading("short-q");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ShortGradeResult | null>(null);
  const clientId = useRef(crypto.randomUUID());

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!text.trim() || busy || result) return;
    setBusy(true);
    setError(null);
    try {
      setResult(await onGrade(text, clientId.current));
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="board-card">
      <p className="board-eyebrow">Explain it in your own words</p>
      <h2 id="short-q" tabIndex={-1} className="board-question">
        <LessonMarkdown inline>{prompt}</LessonMarkdown>
      </h2>
      <textarea
        value={text}
        onChange={(event) => setText(event.target.value)}
        rows={5}
        disabled={busy || Boolean(result)}
        aria-label="Your explanation"
        placeholder="Explain it in your own words."
        className="board-input mt-3"
      />
      {!result && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button type="submit" className="lesson-btn is-primary" disabled={busy || !text.trim()}>
            {busy && <LoaderCircle className="size-4 lesson-spin" aria-hidden />}
            Check my explanation
          </button>
          {voice && (
            <VoiceMic
              token={token}
              disabled={busy}
              label="Dictate your explanation"
              className="flex-none!"
              onText={(spoken) => setText((current) => joinSpoken(current, spoken))}
            />
          )}
        </div>
      )}
      <div aria-live="polite">
        {error && (
          <p className="board-note marker-red" role="alert">
            {error}
          </p>
        )}
        {result && (
          <>
            <div role="status" className="board-note">
              <p>
                <strong className={result.correct ? "marker-green" : "marker-red"}>
                  {result.correct ? "Right." : "Not quite."}
                </strong>{" "}
                {result.correct ? "You explained every idea." : "Some ideas are still missing or off."}
              </p>
              <ul className="mt-1 space-y-1 text-sm">
                {result.ideas.map((idea, index) => (
                  <li key={index} className="flex gap-2">
                    <span
                      className={`shrink-0 font-medium ${idea.status === "present" ? "marker-green" : "marker-red"}`}
                    >
                      {SHORT_STATUS[idea.status]}
                    </span>
                    <span className="text-pretty">
                      <LessonMarkdown inline>{idea.idea}</LessonMarkdown>
                    </span>
                  </li>
                ))}
              </ul>
              {result.followUp && (
                <p className="mt-2">
                  <strong className="marker-blue">One thing to think about:</strong>{" "}
                  <LessonMarkdown inline>{result.followUp}</LessonMarkdown>
                </p>
              )}
            </div>
            {feedbackArtwork}
            <div className="mt-3 flex gap-2">
              {result.correct ? (
                <button type="button" className="lesson-btn is-primary" onClick={onContinue}>
                  Continue
                </button>
              ) : (
                <button
                  type="button"
                  className="lesson-btn is-primary"
                  onClick={() => onDetour(result.ideas.find((idea) => idea.status !== "present")?.idea)}
                >
                  Try it a different way
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </form>
  );
}

function CheckCard({
  question,
  options,
  state,
  feedbackArtwork,
  onSubmit,
  onContinue,
  onDetour,
}: {
  feedbackArtwork: ReactNode;
  question: string;
  options: string[];
  state: PlayerState;
  onSubmit: (choice: number, confidence: Confidence) => Promise<void>;
  onContinue: () => void;
  onDetour: (choice: number) => void;
}) {
  useFocusHeading("check-q");
  const [picked, setPicked] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const feedback = state.mode === "feedback" ? state.feedback : null;

  return (
    <div className="board-card">
      <p className="board-eyebrow">Check yourself</p>
      <h2 id="check-q" tabIndex={-1} className="board-question">
        <LessonMarkdown inline>{question}</LessonMarkdown>
      </h2>
      <Choices
        options={options}
        picked={picked}
        locked={busy || Boolean(feedback)}
        answer={feedback ?? undefined}
        onPick={setPicked}
      />
      {picked !== null && !feedback && (
        <div role="group" aria-label="How sure are you?" className="board-confidence">
          <span className="board-confidence-label">How sure are you?</span>
          {CONFIDENCE.map(({ value, label }) => (
            <button
              key={value}
              type="button"
              disabled={busy}
              className="board-choice"
              onClick={async () => {
                setBusy(true);
                setError(null);
                try {
                  await onSubmit(picked, value);
                } catch (err) {
                  setError(errorText(err));
                } finally {
                  setBusy(false);
                }
              }}
            >
              {label}
            </button>
          ))}
        </div>
      )}
      <div aria-live="polite">
        {error && (
          <p className="board-note marker-red" role="alert">
            {error}
          </p>
        )}
        {feedback && (
          <>
            <p className={`board-note board-verdict ${feedback.correct ? "is-right" : "is-wrong"}`}>
              <strong className={feedback.correct ? "marker-green" : "marker-red"}>
                {feedback.correct ? "Right." : "Not quite."}
              </strong>{" "}
              <LessonMarkdown inline>{feedback.explanation}</LessonMarkdown>
            </p>
            {feedbackArtwork}
            {!feedback.correct && feedback.confidence === "certain" && (
              <p className="board-note text-[var(--ls-ink-3)]">
                A confident miss is a misconception worth fixing. The detour below will help you unlearn it.
              </p>
            )}
            {feedback.correct && feedback.confidence === "guessing" && (
              <p className="board-note text-[var(--ls-ink-3)]">
                A lucky guess still needs practice. You&rsquo;ll see this idea again.
              </p>
            )}
            <div className="mt-3 flex gap-2">
              {feedback.correct ? (
                <button type="button" className="lesson-btn is-primary" onClick={onContinue}>
                  Continue
                </button>
              ) : (
                <button
                  type="button"
                  className="lesson-btn is-primary"
                  onClick={() => onDetour(feedback.choice)}
                >
                  Try it a different way
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function TeachbackCard({
  token,
  voice,
  prompt,
  session,
  conceptName,
  feedbackArtwork,
  onGrade,
  onDetour,
}: {
  feedbackArtwork: ReactNode;
  token: () => Promise<string>;
  voice: boolean;
  prompt: string;
  session: Session | null;
  conceptName: (id?: string) => string;
  onGrade: (text: string) => Promise<TeachBackResult>;
  onDetour: (concept: string, missingIdea?: string) => void;
}) {
  useFocusHeading("teachback-q");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<TeachBackResult | null>(null);
  const gap = result && session?.phase === "detour" ? session.detour : null;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!text.trim()) return;
    setBusy(true);
    setError(null);
    try {
      setResult(await onGrade(text));
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="board-card">
      <p className="board-eyebrow">Teach it back</p>
      <h2 id="teachback-q" tabIndex={-1} className="board-question">
        {prompt}
      </h2>
      <textarea
        value={text}
        onChange={(event) => setText(event.target.value)}
        rows={5}
        disabled={busy}
        aria-label="Your explanation"
        placeholder="Explain it in your own words."
        className="board-input mt-3"
      />
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button type="submit" className="lesson-btn is-primary" disabled={busy || !text.trim()}>
          {busy && <LoaderCircle className="size-4 lesson-spin" aria-hidden />}
          {result ? "Try again" : "Check my explanation"}
        </button>
        {voice && (
          <VoiceMic
            token={token}
            disabled={busy}
            label="Dictate your explanation"
            className="flex-none!"
            onText={(spoken) => setText((current) => joinSpoken(current, spoken))}
          />
        )}
        {gap && (
          <button
            type="button"
            className="lesson-btn"
            onClick={() => onDetour(gap.concept, result?.ideas.find((idea) => idea.status !== "present")?.idea)}
          >
            Work on {conceptName(gap.concept)}
          </button>
        )}
      </div>
      {error && (
        <p className="board-note marker-red" role="alert">
          {error}
        </p>
      )}
      {result && (
        <>
          <TeachBackFeedback result={result} />
          {feedbackArtwork}
        </>
      )}
    </form>
  );
}

export function DetourPanel({
  data,
  check,
  reteach,
  feedbackArtwork,
  resumeLabel = "Back to the lesson",
  onBack,
  onEscalate,
  onAnswer,
  onHandoff,
  onSkip,
}: {
  feedbackArtwork?: ReactNode;
  data: Detour;
  check: DetourCheck;
  reteach: Reteach | null;
  resumeLabel?: string;
  onBack: () => void;
  onEscalate: (rung: Rung) => void;
  onAnswer: (choice: number) => Promise<void>;
  onHandoff: () => void;
  onSkip: () => void;
}) {
  useFocusHeading("detour-check-q");
  const [picked, setPicked] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [answerError, setAnswerError] = useState<string | null>(null);
  const next: ReteachNext | null = reteach?.next ?? null;

  return (
    <div className="board-card" aria-live="polite">
      {data.bridge && <p className="board-note">{data.bridge}</p>}
      <h3 id="detour-check-q" tabIndex={-1} className="board-question">
        <LessonMarkdown inline>{check.question}</LessonMarkdown>
      </h3>
      <Choices
        options={check.options}
        picked={picked}
        locked={busy || Boolean(reteach)}
        answer={
          reteach && picked !== null
            ? {
                correct: reteach.correct,
                choice: picked,
                answer: check.answer,
              }
            : undefined
        }
        onPick={async (choice) => {
          setPicked(choice);
          setBusy(true);
          setAnswerError(null);
          try {
            await onAnswer(choice);
          } catch (err) {
            setAnswerError(errorText(err));
          } finally {
            setBusy(false);
          }
        }}
      />
      {answerError && (
        <p className="board-note marker-red" role="alert">
          {answerError}
        </p>
      )}
      {reteach && (
        <>
          <p className={`board-note board-verdict ${reteach.correct ? "is-right" : "is-wrong"}`}>
            <strong className={reteach.correct ? "marker-green" : "marker-red"}>
              {reteach.correct ? "Right." : "Not quite."}
            </strong>{" "}
            <LessonMarkdown inline>{reteach.explanation}</LessonMarkdown>
          </p>
          {feedbackArtwork}
        </>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        {next === "resume" ? (
          <button type="button" className="lesson-btn is-primary" onClick={onBack}>
            {resumeLabel}
          </button>
        ) : next && typeof next === "object" ? (
          <button
            type="button"
            className="lesson-btn is-primary"
            onClick={() => onEscalate(Math.min(3, next.rung) as Rung)}
          >
            Try another way
          </button>
        ) : next === "handoff_offer" ? (
          <HandoffButtons onHandoff={onHandoff} onSkip={onSkip} />
        ) : null}
      </div>
    </div>
  );
}
