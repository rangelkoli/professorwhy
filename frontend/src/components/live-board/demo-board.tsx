"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { ChatComposer, type Suggestion } from "@/components/chat-composer";
import { PAGE } from "@/lib/layout";

import type { Board } from "./board";
import { fitContent } from "./camera";
import { LiveCanvas } from "./live-canvas";
import { demoSlug } from "./simulation/demos";
import narration from "./simulation/narration.json";
import { DEMOS, type Demo } from "./welcome";

const SCRIPTS: Record<string, string[]> = narration;
const CHIPS: Suggestion[] = DEMOS.map(({ label }) => ({ label, demo: true }));
// Matches the caption's word pace when there is no audio to follow.
const readingMs = (sentence: string) => sentence.split(/\s+/).length * 330 + 600;

type Speech = { caption: string; audio: HTMLAudioElement | null };

/** The live board with its offline demos, narrated from pre-rendered audio, so anyone can try it without an account. */
export function DemoBoard() {
  const router = useRouter();
  const boardRef = useRef<Board | null>(null);
  const playing = useRef(0);
  const stopSpeech = useRef(() => {});
  const mutedRef = useRef(false);
  const clipRef = useRef<HTMLAudioElement | null>(null);
  const [speech, setSpeech] = useState<Speech | null>(null);
  const [muted, setMuted] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => () => stopSpeech.current(), []);

  function narrate(slug: string) {
    stopSpeech.current();
    const sentences = SCRIPTS[slug] ?? [];
    let stopped = false;
    let timer = 0;
    const say = (i: number) => {
      if (stopped) return;
      if (i === sentences.length) return setSpeech(null);
      const captionOnly = () => {
        if (stopped) return;
        setSpeech({ caption: sentences[i], audio: null });
        timer = window.setTimeout(() => say(i + 1), readingMs(sentences[i]));
      };
      const clip = new Audio(`/demo/narration/${slug}-${i}.mp3`);
      clip.muted = mutedRef.current;
      clipRef.current = clip;
      clip.onended = () => say(i + 1);
      // Autoplay is blocked until the visitor interacts, so the first demo may start as captions only.
      clip.play().then(() => !stopped && setSpeech({ caption: sentences[i], audio: clip }), captionOnly);
    };
    stopSpeech.current = () => {
      stopped = true;
      clipRef.current?.pause();
      window.clearTimeout(timer);
      setSpeech(null);
    };
    say(0);
  }

  async function play(board: Board, demo: Demo) {
    const run = ++playing.current;
    stopSpeech.current();
    setError("");
    board.clear();
    try {
      const failure = await demo.run(board);
      if (run !== playing.current) return;
      if (failure) return setError(failure);
      fitContent(board, PAGE);
      narrate(demoSlug(demo.label));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to run the demo.");
    }
  }

  function onMount(board: Board) {
    const wanted = new URLSearchParams(window.location.search).get("play");
    void play(board, DEMOS.find(({ label }) => demoSlug(label) === wanted) ?? DEMOS[0]);
  }

  function toggleMute() {
    mutedRef.current = !mutedRef.current;
    if (clipRef.current) clipRef.current.muted = mutedRef.current;
    setMuted(mutedRef.current);
  }

  return (
    <LiveCanvas boardRef={boardRef} onMount={onMount}>
      {error && (
        <p role="alert" className="mx-auto w-fit max-w-full rounded-full bg-background/90 px-3 py-1 text-center text-xs text-destructive shadow-sm">
          {error}
        </p>
      )}
      <ChatComposer
        variant="live"
        allowAttachments={false}
        placeholder="Sign up to ask your own question"
        onSubmit={async () => {
          router.push("/sign-up");
          return true;
        }}
        onMic={() => router.push("/sign-up")}
        suggestions={CHIPS}
        onSuggestion={(chip) => {
          const demo = DEMOS.find(({ label }) => label === chip.label);
          if (demo && boardRef.current) void play(boardRef.current, demo);
        }}
        tutorSpeaking={Boolean(speech)}
        tutorCaption={speech?.caption}
        tutorAudio={speech?.audio}
        onInterrupt={() => stopSpeech.current()}
        muted={muted}
        onToggleMute={toggleMute}
      />
    </LiveCanvas>
  );
}
