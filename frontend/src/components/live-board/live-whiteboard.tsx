"use client";

import { useAuth } from "@clerk/nextjs";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";

import { ChatComposer, type Suggestion } from "@/components/chat-composer";
import { PAGE } from "@/lib/layout";

import type { Board } from "./board";
import { fitContent } from "./camera";
import { COMPOSER, LiveCanvas } from "./live-canvas";
import { LiveSession, initialLiveView, type LiveView } from "./live-session";
import { DEMOS } from "./welcome";

const STARTERS: Suggestion[] = [
  ...DEMOS.map(({ label }) => ({ label, demo: true })),
  { label: "Why do we have seasons?" },
  { label: "How does a neural net learn?" },
];

export function LiveWhiteboard() {
  const { getToken } = useAuth();
  const tokenRef = useRef(getToken);
  useEffect(() => {
    tokenRef.current = getToken;
  }, [getToken]);
  const session = useRef<LiveSession | null>(null);
  const boardRef = useRef<Board | null>(null);
  const [view, setView] = useState<LiveView>(initialLiveView);
  const [board, setBoard] = useState<Board | null>(null);
  const [demoError, setDemoError] = useState("");
  const subscribe = useCallback((onChange: () => void) => board?.subscribe(onChange) ?? (() => {}), [board]);
  const empty = useSyncExternalStore(subscribe, () => board?.nodes.length === 0, () => false);

  const onMount = useCallback((mounted: Board) => {
    setBoard(mounted);
    const live = new LiveSession(
      mounted,
      (refresh) => tokenRef.current(refresh ? { skipCache: true } : undefined),
      setView,
    );
    session.current = live;
    return () => {
      live.stop();
      session.current = null;
      setBoard(null);
    };
  }, []);

  const ask = useCallback((question: string) => void session.current?.send(question), []);

  const resting = view.state === "idle" || view.state === "listening";
  const suggestions: Suggestion[] =
    resting && view.followups.length > 0
      ? view.followups.map((label) => ({ label }))
      : view.state === "idle" && empty
        ? STARTERS
        : [];
  const error = view.error || demoError;

  async function pick({ label, demo }: Suggestion) {
    setDemoError("");
    if (!demo) return void session.current?.send(label);
    const run = DEMOS.find((d) => d.label === label)?.run;
    if (!board || !run) return;
    try {
      const failure = await run(board);
      if (failure) setDemoError(failure);
      else fitContent(board, PAGE);
    } catch (e) {
      setDemoError(e instanceof Error ? e.message : "Unable to run the demo.");
    }
  }

  return (
    <LiveCanvas
      boardRef={boardRef}
      onMount={onMount}
      onHoldStart={() => session.current?.holdStart()}
      onHoldEnd={() => void session.current?.holdEnd()}
      onAsk={ask}
    >
      {error && (
        <p role="alert" className="mx-auto w-fit max-w-full rounded-full bg-background/90 px-3 py-1 text-center text-xs text-destructive shadow-sm">
          {error}
        </p>
      )}
      <ChatComposer
        {...COMPOSER[view.state]}
        onSubmit={async (content) => session.current?.send(content) ?? false}
        variant="live"
        placeholder={
          <>
            Ask anything, or hold <kbd className="voice-kbd">Space</kbd> to talk
          </>
        }
        suggestions={suggestions}
        onSuggestion={(suggestion) => void pick(suggestion)}
        latency={view.latency ? `${view.latency.firstTokenMs} ms · turn ${(view.latency.totalMs / 1000).toFixed(1)} s` : undefined}
        muted={view.muted}
        onToggleMute={() => session.current?.toggleMute()}
        allowAttachments={false}
        voiceActive={view.micOn}
        onMic={() => (view.micOn ? session.current?.stop() : void session.current?.start())}
        tutorCaption={view.caption}
        tutorAudio={view.audio}
        onInterrupt={() => session.current?.interrupt()}
      />
    </LiveCanvas>
  );
}
