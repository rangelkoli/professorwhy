"use client";

import { useAuth } from "@clerk/nextjs";
import { ArrowRight, ChevronLeft, ChevronRight } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";

import { ChatComposer } from "@/components/chat-composer";
import { LiveBoard } from "@/components/live-board";
import { Alert, AlertAction, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  applyCanvasOps,
  emptyCanvas,
  type CanvasDoc,
  type CanvasOp,
} from "@/lib/canvas";
import {
  loadCanvas,
  loadTutor,
  postCanvasOps,
  transcribe,
  tutorNeedsRecap,
  tutorStream,
  type LessonTopic,
} from "@/lib/lessons";
import {
  cancelSpeech,
  listen,
  listenAvailable,
  speak,
  speakable,
  takeSentences,
  unlockSpeech,
  type ListenHandle,
  type SpeakHandle,
} from "@/lib/speech";
import { streamSpeech, type VoicePlayback } from "@/lib/voice-player";

type Turn = { role: "user" | "assistant"; content: string };

const ChatMarkdown = dynamic(() => import("@/components/chat-markdown"));

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : "Request failed";
}

function chunkSpeech(text: string, max = 500): string[] {
  const chunks: string[] = [];
  let rest = text;
  while (rest.length > max) {
    const sentence = rest.slice(0, max + 1).match(/^[\s\S]*[.?!](?=\s)/);
    let cut = sentence && sentence[0].length <= max ? sentence[0].length : rest.slice(0, max).lastIndexOf(" ");
    if (cut <= 0) cut = max;
    const chunk = rest.slice(0, cut).trim();
    if (chunk) chunks.push(chunk);
    rest = rest.slice(cut).trim();
  }
  if (rest) chunks.push(rest);
  return chunks;
}

export function TutorBoard({
  projectId,
  topicId,
  topic,
  prevHref,
  nextHref,
  prevTitle,
  nextTitle,
}: {
  projectId: string;
  topicId: string;
  topic: LessonTopic;
  prevHref?: string;
  nextHref?: string;
  prevTitle?: string;
  nextTitle?: string;
}) {
  const { getToken } = useAuth();
  const router = useRouter();
  const [doc, setDoc] = useState<CanvasDoc | null>(null);
  const docRef = useRef<CanvasDoc>(emptyCanvas());
  const [turns, setTurns] = useState<Turn[]>([]);
  const logRef = useRef<HTMLDivElement>(null);
  const pinnedRef = useRef(true);
  const [busy, setBusy] = useState(false);
  const [recapLoading, setRecapLoading] = useState(false);
  const [recapFailed, setRecapFailed] = useState(false);
  const knownRef = useRef(topic.known);
  const [done, setDone] = useState(topic.known);
  const [voice, setVoice] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const started = useRef<string | null>(null);
  const streamAbortRef = useRef<AbortController | null>(null);
  const [listening, setListening] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const [listenCycle, setListenCycle] = useState(0);
  const [speechCaption, setSpeechCaption] = useState("");
  const [speechAudio, setSpeechAudio] = useState<VoicePlayback | null>(null);
  const [spokenSentences, setSpokenSentences] = useState<string[]>([]);
  const [follow, setFollow] = useState<{ ids: string[]; seq: number }>({ ids: [], seq: 0 });
  const dockRef = useRef<HTMLDivElement>(null);
  const [dockHeight, setDockHeight] = useState(0);
  useEffect(() => {
    const el = dockRef.current;
    if (!el) return;
    const observer = new ResizeObserver(() => setDockHeight(el.offsetHeight));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const voiceRef = useRef(false);
  const playbackRef = useRef<VoicePlayback | null>(null);
  type SpeechItem = { text: string; display: string; ops?: CanvasOp[]; version?: number };
  const speechQueueRef = useRef<SpeechItem[]>([]);
  const currentSpeechRef = useRef<SpeechItem | null>(null);
  const speakingRef = useRef(false);
  const [speaking, setSpeaking] = useState(false);
  const streamDoneRef = useRef(true);
  const speechBufferRef = useRef("");
  const tokenRef = useRef<string | null>(null);
  const listenRef = useRef<ListenHandle | null>(null);
  const speakRef = useRef<SpeakHandle | null>(null);
  const fallbackTimerRef = useRef<number | null>(null);
  const transcribeGenRef = useRef(0);
  const idleRestartsRef = useRef(0);
  const completeRef = useRef(topic.known);
  const sendRef = useRef<(content: string) => Promise<boolean>>(async () => false);
  const startListenRef = useRef<() => void>(() => {});
  const micSupported = useSyncExternalStore(
    () => () => {},
    listenAvailable,
    () => false,
  );

  const setDocState = useCallback((next: CanvasDoc) => {
    docRef.current = next;
    setDoc(next);
  }, []);

  const followOps = useCallback((ops: CanvasOp[]) => {
    const ids = ops
      .map((op) => (op.op === "add" ? op.element.id : op.op === "update" ? op.id : null))
      .filter((id): id is string => Boolean(id));
    if (ids.length > 0) setFollow((prev) => ({ ids, seq: prev.seq + 1 }));
  }, []);

  const speakFallback = useCallback((spoken: string, display: string, onEnd: () => void) => {
    cancelSpeech();
    setSpeechCaption(display || spoken);
    setSpeechAudio(null);
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      if (fallbackTimerRef.current !== null) window.clearTimeout(fallbackTimerRef.current);
      fallbackTimerRef.current = null;
      speakRef.current = null;
      onEnd();
    };
    const handle = speak(spoken, finish);
    speakRef.current = handle;
    fallbackTimerRef.current = window.setTimeout(() => {
      handle.stop();
      finish();
    }, Math.max(2000, spoken.length * 90));
  }, []);

  const playNextSpeechRef = useRef<() => void>(() => {});

  const playNextSpeech = useCallback(() => {
    if (speakingRef.current || !voiceRef.current || listenRef.current) return;
    const next = speechQueueRef.current.shift();
    if (!next) {
      currentSpeechRef.current = null;
      setSpeechCaption("");
      setSpeechAudio(null);
      if (completeRef.current && voiceRef.current) {
        voiceRef.current = false;
        setVoice(false);
        setListening(false);
        return;
      }
      if (streamDoneRef.current && voiceRef.current) startListenRef.current();
      return;
    }
    currentSpeechRef.current = next;
    setSpeechAudio(null);
    if (next.ops) {
      const updated = applyCanvasOps(docRef.current, next.ops);
      setDocState({ ...updated, version: Math.max(next.version ?? 0, docRef.current.version) });
      followOps(next.ops);
      next.ops = undefined;
    }
    speakingRef.current = true;
    setPreparing(true);
    const after = () => {
      if (currentSpeechRef.current === next) currentSpeechRef.current = null;
      speakingRef.current = false;
      setSpeaking(false);
      setPreparing(false);
      setSpeechCaption("");
      setSpeechAudio(null);
      const display = next.display || next.text;
      if (display) setSpokenSentences((prev) => [...prev, display]);
      playNextSpeechRef.current();
    };
    const fallback = () => {
      if (currentSpeechRef.current !== next) return;
      playbackRef.current = null;
      setPreparing(false);
      setSpeaking(true);
      speakFallback(next.text, next.display || next.text, () => {
        if (currentSpeechRef.current === next) after();
      });
    };
    const playback = streamSpeech(
      next.text,
      (refresh) => getToken(refresh ? { skipCache: true } : undefined),
      {
        onStart: () => {
          if (currentSpeechRef.current !== next) return;
          setPreparing(false);
          setSpeaking(true);
          setSpeechCaption(next.display || next.text);
          setSpeechAudio(playbackRef.current);
        },
        onEnd: () => {
          if (currentSpeechRef.current !== next) return;
          playbackRef.current = null;
          after();
        },
        onError: () => {
          if (currentSpeechRef.current !== next) return;
          playbackRef.current = null;
          fallback();
        },
      },
    );
    playbackRef.current = playback;
  }, [speakFallback, getToken, followOps, setDocState]);

  const enqueueSpeech = useCallback(
    (chunk: string) => {
      const spoken = speakable(chunk);
      if (!spoken) return;
      const display = chunk.trim();
      const queue = speechQueueRef.current;
      const last = queue.at(-1);
      if (last && !last.ops && last.text.length + spoken.length <= 220) {
        last.text = `${last.text} ${spoken}`;
        last.display = `${last.display} ${display}`.trim();
      } else {
        const parts = chunkSpeech(spoken);
        parts.forEach((text, index) => {
          queue.push({ text, display: index === 0 ? display : "" });
        });
      }
      playNextSpeechRef.current();
    },
    [],
  );

  const flushSpeechBuffer = useCallback(() => {
    const { sentences } = takeSentences(speechBufferRef.current, true);
    speechBufferRef.current = "";
    for (const sentence of sentences) enqueueSpeech(sentence);
  }, [enqueueSpeech]);

  const runStream = useCallback(
    async (token: string, message: string, recap = false) => {
      setBusy(true);
      setError(null);
      setRecapFailed(false);
      if (recap) setRecapLoading(true);
      pinnedRef.current = true;
      setTurns((prev) => [
        ...prev,
        ...(message ? [{ role: "user" as const, content: message }] : []),
        { role: "assistant", content: "" },
      ]);
      const controller = new AbortController();
      streamAbortRef.current = controller;
      tokenRef.current = token;
      streamDoneRef.current = false;
      speechBufferRef.current = "";
      speechQueueRef.current = [];
      setSpokenSentences([]);
      setSpeechCaption("");
      setSpeechAudio(null);
      let complete = false;
      let failed = false;
      let errorText: string | null = null;
      let text = "";
      await tutorStream(
        token,
        projectId,
        topicId,
        message,
        {
          onDelta: (delta) => {
            text += delta;
            setTurns((prev) => [...prev.slice(0, -1), { role: "assistant", content: text }]);
            if (!voiceRef.current) return;
            speechBufferRef.current += delta;
            const { sentences, rest } = takeSentences(speechBufferRef.current);
            speechBufferRef.current = rest;
            for (const sentence of sentences) enqueueSpeech(sentence);
          },
          onCanvas: (ops, version) => {
            if (!voiceRef.current) {
              const next = applyCanvasOps(docRef.current, ops);
              setDocState({ ...next, version });
              followOps(ops);
              return;
            }
            flushSpeechBuffer();
            const pending = speechQueueRef.current.at(-1);
            if (pending) {
              pending.ops = [...(pending.ops ?? []), ...ops];
              pending.version = version;
              return;
            }
            const next = applyCanvasOps(docRef.current, ops);
            setDocState({ ...next, version });
            followOps(ops);
          },
          onState: (state) => {
            const current = docRef.current;
            setDocState({
              ...current,
              version: state.version ?? current.version,
              phase: state.phase,
              objectives: state.objectives,
            });
            if (state.complete) {
              complete = true;
              completeRef.current = true;
              setDone(true);
            }
          },
          onDone: (finished) => {
            complete = complete || finished;
          },
          onError: (message) => {
            failed = true;
            errorText = message;
          },
        },
        controller.signal,
        recap,
      );
      if (controller.signal.aborted) {
        if (recap) {
          setRecapLoading(false);
          setTurns((prev) => (prev.at(-1)?.role === "assistant" ? prev.slice(0, -1) : prev));
        }
        return;
      }
      streamAbortRef.current = null;
      setBusy(false);
      if (recap) setRecapLoading(false);
      if (failed) {
        setError(errorText ?? "Could not generate a reply");
        if (recap) {
          setRecapFailed(true);
          setTurns((prev) => (prev.at(-1)?.role === "assistant" ? prev.slice(0, -1) : prev));
        }
        streamDoneRef.current = true;
        if (voiceRef.current) playNextSpeechRef.current();
        return;
      }
      if (complete) {
        completeRef.current = true;
        setDone(true);
        router.refresh();
      }
      streamDoneRef.current = true;
      if (voiceRef.current) {
        flushSpeechBuffer();
        playNextSpeechRef.current();
      }
    },
    [projectId, topicId, router, enqueueSpeech, flushSpeechBuffer, followOps, setDocState],
  );

  useEffect(() => {
    const key = `${projectId}:${topicId}:${reload}`;
    if (started.current === key) return;
    started.current = key;
    const controller = new AbortController();
    setDoc(null);
    setTurns([]);
    setBusy(false);
    setRecapLoading(false);
    setRecapFailed(false);
    setDone(knownRef.current);
    completeRef.current = knownRef.current;
    setError(null);
    setLoadError(null);

    (async () => {
      try {
        const token = await getToken();
        if (!token) throw new Error("Sign in to open this lesson");
        const [loaded, history] = await Promise.all([
          loadCanvas(token, projectId, topicId),
          loadTutor(token, projectId, topicId),
        ]);
        if (controller.signal.aborted) return;
        setDocState(loaded);
        setTurns(history);
        if (history.length === 0) {
          void runStream(token, "");
        } else if (tutorNeedsRecap(loaded, history, topic.known)) {
          void runStream(token, "", true);
        }
      } catch (err) {
        if (controller.signal.aborted) return;
        setLoadError(errorMessage(err));
        setDocState(emptyCanvas());
      }
    })();

    return () => {
      controller.abort();
      streamAbortRef.current?.abort();
      streamAbortRef.current = null;
      voiceRef.current = false;
      // Invalidate any transcription still in flight for this lesson.
      // eslint-disable-next-line react-hooks/exhaustive-deps
      transcribeGenRef.current++;
      playbackRef.current?.stop();
      playbackRef.current = null;
      listenRef.current?.stop();
      listenRef.current = null;
      speakRef.current?.stop();
      speakRef.current = null;
      if (fallbackTimerRef.current !== null) window.clearTimeout(fallbackTimerRef.current);
      fallbackTimerRef.current = null;
      speechQueueRef.current = [];
      currentSpeechRef.current = null;
      speechBufferRef.current = "";
      speakingRef.current = false;
      setSpeaking(false);
      setPreparing(false);
      setTranscribing(false);
      setListening(false);
      setVoice(false);
      setSpeechCaption("");
      setSpeechAudio(null);
      setSpokenSentences([]);
      if (started.current === key) started.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId, topicId, reload, getToken, runStream]);

  function stopReplyAudio() {
    const playback = playbackRef.current;
    if (!playback) return;
    playbackRef.current = null;
    playback.stop();
  }

  function stopListening() {
    transcribeGenRef.current++;
    listenRef.current?.stop();
    listenRef.current = null;
    setListening(false);
    setTranscribing(false);
  }

  function startListening() {
    if (!voiceRef.current || listenRef.current || completeRef.current) return;
    let heard = false;
    setListenCycle((value) => value + 1);
    setListening(true);
    listenRef.current = listen(
      (audio) => {
        heard = true;
        idleRestartsRef.current = 0;
        listenRef.current = null;
        setListening(false);
        const gen = transcribeGenRef.current;
        setTranscribing(true);
        void (async () => {
          let token: string | null = null;
          try {
            token = await getToken();
          } catch {
            token = null;
          }
          if (!token) {
            if (transcribeGenRef.current !== gen) return;
            setTranscribing(false);
            voiceRef.current = false;
            setVoice(false);
            setError("Sign in to use voice");
            return;
          }
          try {
            const text = await transcribe(token, audio);
            if (!voiceRef.current || transcribeGenRef.current !== gen) return;
            setTranscribing(false);
            if (text) {
              const ok = await sendRef.current(text);
              if (!ok && voiceRef.current) {
                setError("Could not send that — try again.");
                startListenRef.current();
              }
            } else if (voiceRef.current) {
              startListenRef.current();
            }
          } catch (err) {
            if (transcribeGenRef.current !== gen) return;
            setTranscribing(false);
            if (!voiceRef.current) return;
            voiceRef.current = false;
            setVoice(false);
            setError(errorMessage(err));
          }
        })();
      },
      () => {
        if (heard) return;
        listenRef.current = null;
        setListening(false);
        if (!voiceRef.current) return;
        if (++idleRestartsRef.current > 3) {
          voiceRef.current = false;
          setVoice(false);
          setError("No speech heard. Tap Talk to try again.");
          return;
        }
        startListenRef.current();
      },
      (message) => {
        heard = true;
        listenRef.current = null;
        setListening(false);
        setTranscribing(false);
        voiceRef.current = false;
        setVoice(false);
        setError(message);
      },
    );
  }

  function stopSpeech() {
    for (const item of speechQueueRef.current) {
      if (!item.ops) continue;
      const updated = applyCanvasOps(docRef.current, item.ops);
      setDocState({ ...updated, version: Math.max(item.version ?? 0, docRef.current.version) });
      followOps(item.ops);
    }
    currentSpeechRef.current = null;
    speechQueueRef.current = [];
    speechBufferRef.current = "";
    speakingRef.current = false;
    setSpeaking(false);
    setPreparing(false);
    setSpeechCaption("");
    setSpeechAudio(null);
    if (fallbackTimerRef.current !== null) window.clearTimeout(fallbackTimerRef.current);
    fallbackTimerRef.current = null;
    stopReplyAudio();
    speakRef.current?.stop();
    speakRef.current = null;
    cancelSpeech();
  }

  function toggleMic() {
    if (voiceRef.current) {
      voiceRef.current = false;
      setVoice(false);
      stopListening();
      stopSpeech();
      return;
    }
    voiceRef.current = true;
    idleRestartsRef.current = 0;
    setVoice(true);
    setError(null);
    unlockSpeech();
    void new Audio(
      "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAESsAABErAAABAAgAZGF0YQAAAAA=",
    )
      .play()
      .catch(() => {});
    if (
      streamDoneRef.current &&
      speechQueueRef.current.length === 0 &&
      !currentSpeechRef.current &&
      !speakingRef.current
    ) {
      startListening();
    }
  }

  function interrupt() {
    streamAbortRef.current?.abort();
    streamAbortRef.current = null;
    streamDoneRef.current = true;
    setBusy(false);
    stopSpeech();
    if (voiceRef.current) startListenRef.current();
  }

  function finishListening() {
    listenRef.current?.finish();
  }

  async function send(content: string) {
    if (busy) return false;
    const message = content.trim();
    if (!message) return false;
    stopListening();
    stopSpeech();
    let token: string | null = null;
    try {
      token = await getToken();
    } catch {
      token = null;
    }
    if (!token) {
      setError("Sign in to continue this lesson");
      return false;
    }
    void runStream(token, message);
    return true;
  }

  useEffect(() => {
    const onPop = () => router.refresh();
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [router]);

  useEffect(() => {
    startListenRef.current = startListening;
    sendRef.current = send;
    playNextSpeechRef.current = playNextSpeech;
  });

  const applyUserOps = useCallback(
    async (ops: CanvasOp[]) => {
      const next = applyCanvasOps(docRef.current, ops);
      setDocState(next);
      let token: string | null = null;
      try {
        token = await getToken();
      } catch {
        token = null;
      }
      if (!token) return;
      try {
        const saved = await postCanvasOps(token, projectId, topicId, ops);
        if (saved.version < docRef.current.version) return;
        setDocState({
          ...docRef.current,
          version: saved.version,
          elements: saved.elements,
          phase: saved.phase,
          objectives: saved.objectives,
          teaching_version: saved.teaching_version ?? docRef.current.teaching_version,
        });
      } catch (err) {
        setError(errorMessage(err));
      }
    },
    [getToken, projectId, topicId, setDocState],
  );
  const handleUserOps = useCallback(
    (ops: CanvasOp[]) => {
      void applyUserOps(ops);
    },
    [applyUserOps],
  );

  const visible = turns.filter(
    (turn, index) => turn.content || (busy && index === turns.length - 1),
  );
  const tail = visible.slice(-2);
  const shown =
    tail.length === 2 && tail[0].role === "assistant" && tail[1].role === "assistant"
      ? tail.slice(1)
      : recapFailed && tail.at(-1)?.role === "assistant"
        ? tail.slice(0, -1)
        : tail;
  const turnOffset = turns.length - shown.length;
  const objectives = doc?.objectives ?? [];
  const loadingText = recapLoading ? "Reviewing where we left off…" : "Thinking…";

  useEffect(() => {
    const el = logRef.current;
    if (el && pinnedRef.current) el.scrollTop = el.scrollHeight;
  }, [turns, busy]);

  return (
    <div data-tutor-stage id="tutor-board" className="relative h-full min-h-0 w-full">
      <h1 className="sr-only">{topic.title}</h1>
      <div className="absolute inset-0">
        {doc && (
          <LiveBoard
            elements={doc.elements}
            onOps={handleUserOps}
            follow={follow}
            bottomInset={dockHeight}
            nav={
              <nav aria-label="Lesson topics" className="flex items-center gap-1">
                {prevHref && (
                  <Link
                    href={prevHref}
                    aria-label={prevTitle ? `Previous topic: ${prevTitle}` : "Previous topic"}
                    title={prevTitle ? `Previous topic: ${prevTitle}` : "Previous topic"}
                    className="board-player-button"
                  >
                    <ChevronLeft size={14} aria-hidden="true" />
                  </Link>
                )}
                {nextHref && (
                  <Link
                    href={nextHref}
                    aria-label={nextTitle ? `Next topic: ${nextTitle}` : "Next topic"}
                    title={nextTitle ? `Next topic: ${nextTitle}` : "Next topic"}
                    className="board-player-button"
                  >
                    <ChevronRight size={14} aria-hidden="true" />
                  </Link>
                )}
              </nav>
            }
          />
        )}
      </div>
      <div
        ref={dockRef}
        data-slot="board-dock"
        className="pointer-events-none absolute inset-x-0 bottom-0 z-20 flex justify-center px-4 pb-4 md:pb-6"
      >
        <div className="pointer-events-auto flex max-h-[45dvh] w-full max-w-2xl flex-col gap-2">
          {error && (
            <Alert variant="destructive">
              <AlertTitle>{error}</AlertTitle>
              <AlertAction>
                {recapFailed ? (
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    onClick={() => setReload((value) => value + 1)}
                  >
                    Retry
                  </Button>
                ) : micSupported && !voice ? (
                  <Button type="button" size="xs" variant="outline" onClick={toggleMic}>
                    Try voice
                  </Button>
                ) : (
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    onClick={() => {
                      setError(null);
                      setRecapFailed(false);
                    }}
                  >
                    Dismiss
                  </Button>
                )}
              </AlertAction>
            </Alert>
          )}
          {loadError && (
            <Alert variant="destructive">
              <AlertTitle>{loadError}</AlertTitle>
              <AlertAction>
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  onClick={() => setReload((value) => value + 1)}
                >
                  Retry
                </Button>
              </AlertAction>
            </Alert>
          )}
          <div
            data-slot="tutor-panel"
            className={`flex min-h-0 flex-col rounded-3xl shadow-[0_4px_20px_rgba(0,0,0,0.05)] ${shown.length > 0 || done ? "[&_form]:rounded-t-none" : ""} [&_form]:shadow-none`}
          >
            {(shown.length > 0 || done) && (
              <div className="flex min-h-[4.5rem] flex-1 flex-col rounded-t-3xl border border-b-0 border-border bg-card">
                {done && (
                  <div
                    role="status"
                    className={`flex min-h-11 items-center justify-between gap-2 py-1.5 pr-1.5 pl-4 ${shown.length > 0 ? "border-b border-border/60" : ""}`}
                  >
                    <span className="text-sm font-medium text-muted-foreground">
                      Topic complete · all objectives met
                    </span>
                    {nextHref && (
                      <Button asChild size="sm" className="shrink-0 rounded-full px-3.5">
                        <Link href={nextHref}>
                          Next topic
                          <ArrowRight aria-hidden="true" />
                        </Link>
                      </Button>
                    )}
                  </div>
                )}
                {shown.length > 0 && (
                  <div
                    ref={logRef}
                    role="log"
                    aria-label="Conversation with your tutor"
                    onScroll={(event) => {
                      const el = event.currentTarget;
                      pinnedRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
                    }}
                    aria-busy={busy}
                    className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto overscroll-contain px-4 py-3 font-marker text-sm [scrollbar-width:thin]"
                  >
                  {shown.map((turn, index) =>
                    turn.role === "user" ? (
                      <p
                        key={turnOffset + index}
                        className="tutor-turn tutor-turn-user ml-auto w-fit max-w-[85%] rounded-2xl bg-primary px-3.5 py-2 wrap-anywhere whitespace-pre-wrap text-primary-foreground"
                      >
                        <span className="sr-only">You said: </span>
                        {turn.content}
                      </p>
                    ) : (
                      <div key={turnOffset + index} className="tutor-turn wrap-anywhere">
                        <span className="sr-only">Your tutor said: </span>
                        {voice && index === shown.length - 1 ? (
                          spokenSentences.length > 0 ? (
                            spokenSentences.map((sentence, sentenceIndex) => (
                              <div
                                key={sentenceIndex}
                                className="tutor-sentence"
                              >
                                <ChatMarkdown content={sentence} streaming={false} />
                              </div>
                            ))
                          ) : (
                            <p className="text-muted-foreground">{loadingText}</p>
                          )
                        ) : turn.content ? (
                          <ChatMarkdown
                            content={turn.content}
                            streaming={busy && index === shown.length - 1}
                          />
                        ) : (
                          <p className="text-muted-foreground">{loadingText}</p>
                        )}
                      </div>
                    ),
                  )}
                </div>
                )}
              </div>
            )}
            <ChatComposer
              objectives={objectives}
              onSubmit={send}
              busy={busy}
              disabled={doc === null || Boolean(loadError)}
              placeholder="Reply to your tutor…"
              voiceActive={voice}
              onMic={micSupported ? toggleMic : undefined}
              micDisabled={doc === null || Boolean(loadError)}
              listening={listening}
              transcribing={transcribing}
              tutorPreparing={preparing}
              tutorSpeaking={speaking}
              tutorCaption={speechCaption}
              tutorAudio={speechAudio}
              listenCycle={listenCycle}
              onFinishListening={finishListening}
              onInterrupt={interrupt}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
