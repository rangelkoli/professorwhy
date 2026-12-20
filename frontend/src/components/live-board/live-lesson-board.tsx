"use client";

import { useAuth } from "@clerk/nextjs";
import { ArrowRight, NotebookPen, X } from "lucide-react";
import { cn } from "cn";
import { useCallback, useEffect, useRef, useState, type JSX, type ReactNode } from "react";
import type { Editor } from "tldraw";

import { ChatComposer, type Suggestion } from "@/components/chat-composer";
import {
  loadLiveLesson,
  LiveConflict,
  liveTurnUrl,
  noteText,
  saveLiveBoard,
  tutorNotes as notesFromMessages,
} from "@/lib/live-lesson";
import { getAudioContext } from "@/lib/speech";

import { COMPOSER, LiveCanvas } from "./live-canvas";
import { LiveSession, initialLiveView, type LiveView } from "./live-session";
import { describeBoard } from "./tools";

const SAVE_DEBOUNCE_MS = 800;

type NotesTab = "tutor" | "mine";
const NOTES_TABS: { id: NotesTab; label: string }[] = [
  { id: "tutor", label: "Tutor notes" },
  { id: "mine", label: "Your notes" },
];

export function LiveLessonBoard({
  projectId,
  topicId,
  itemKey,
  mode,
  overlay,
  notes,
  onTurnDone,
  next,
}: {
  projectId: string;
  topicId: string;
  /** Changes when the cursor moves to a new timeline item. */
  itemKey: string;
  mode: "segment" | "checkpoint" | "reteach";
  /** Check card etc., floated over the whiteboard. The board stays usable underneath for working it out. */
  overlay?: ReactNode;
  /** The learner's own notes, under the "Your notes" tab. */
  notes: ReactNode;
  /** After each completed turn. */
  onTurnDone?: () => void;
  /** The lesson's step forward, offered in the composer. */
  next?: { label: string; onClick: () => void; disabled?: boolean };
}): JSX.Element {
  const { getToken } = useAuth();
  const tokenRef = useRef(getToken);
  useEffect(() => {
    tokenRef.current = getToken;
  }, [getToken]);

  const editorRef = useRef<Editor | null>(null);
  const session = useRef<LiveSession | null>(null);
  const [view, setView] = useState<LiveView>(initialLiveView);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [started, setStarted] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [tutorNotes, setTutorNotes] = useState<string[]>([]);
  const [panelOpen, setPanelOpen] = useState(false);
  const [tab, setTab] = useState<NotesTab>("tutor");
  const notesListRef = useRef<HTMLOListElement>(null);
  const startedRef = useRef(false);
  const onTurnDoneRef = useRef(onTurnDone);
  useEffect(() => {
    onTurnDoneRef.current = onTurnDone;
  }, [onTurnDone]);

  // Saved state: the lesson revision and board version from the server, plus the restored message count.
  const revRef = useRef("");
  const versionRef = useRef(0);
  const messageCount = useRef(0);
  const restoring = useRef(false);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const saveChain = useRef<Promise<void>>(Promise.resolve());
  // Item keys already taught this mount, and the last mode, so entering a new item or reteach runs one turn.
  const handled = useRef(new Set<string>());
  const prevMode = useRef<string | null>(null);

  const fetchToken = useCallback(async () => {
    const token = await tokenRef.current();
    if (!token) throw new Error("Sign in to use the live lesson");
    return token;
  }, []);

  const restoreBoard = useCallback((ed: Editor, board: unknown) => {
    restoring.current = true;
    try {
      ed.loadSnapshot(board as Parameters<Editor["loadSnapshot"]>[0]);
      // Saved simulations carry a stale clock; start every one of them now.
      const now = performance.now();
      const simulations = ed.getCurrentPageShapes().filter((shape) => shape.type === "simulation");
      if (simulations.length) {
        ed.run(
          () => {
            for (const shape of simulations)
              ed.updateShape({
                id: shape.id,
                type: "simulation",
                props: { start: now },
              });
          },
          { history: "ignore" },
        );
      }
    } finally {
      restoring.current = false;
    }
  }, []);

  const refetch = useCallback(async () => {
    const ed = editorRef.current;
    if (!ed || ed.isDisposed) return;
    try {
      const token = await fetchToken();
      const state = await loadLiveLesson(token, projectId, topicId);
      if (ed.isDisposed) return;
      revRef.current = state.lessonRev;
      versionRef.current = state.version;
      messageCount.current = state.messages.length;
      session.current?.restore(state.messages);
      setTutorNotes(notesFromMessages(state.messages));
      if (state.board) restoreBoard(ed, state.board);
    } catch {
      // Keep the local board; the next save retries with the old version.
    }
  }, [fetchToken, projectId, topicId, restoreBoard]);

  // Saves run one at a time, so two edits never race the version compare-and-set.
  const saveBoard = useCallback(
    (ed: Editor | null = editorRef.current) => {
      saveChain.current = saveChain.current.then(async () => {
        if (!ed || ed.isDisposed || !revRef.current) return;
        try {
          const token = await fetchToken();
          versionRef.current = await saveLiveBoard(token, projectId, topicId, {
            lessonRev: revRef.current,
            version: versionRef.current,
            board: ed.getSnapshot().document,
            summary: describeBoard(ed),
          });
        } catch (error) {
          if (error instanceof LiveConflict) void refetch();
        }
      });
      return saveChain.current;
    },
    [fetchToken, projectId, topicId, refetch],
  );

  const onMount = useCallback(
    (mounted: Editor) => {
      editorRef.current = mounted;
      setEditor(mounted);
      const live = new LiveSession(
        mounted,
        (refresh) => tokenRef.current(refresh ? { skipCache: true } : undefined),
        setView,
        {
          turnUrl: liveTurnUrl(projectId, topicId),
          turnBody: ({ action, message, board }) => ({
            lesson_rev: revRef.current,
            action,
            message,
            board,
          }),
          onDrained: () => {
            void saveBoard();
            onTurnDoneRef.current?.();
          },
          onConflict: () => void refetch(),
          onTool: (name, args) => {
            if (name !== "add_note") return false;
            const text = noteText(args);
            if (text) setTutorNotes((prev) => [...prev, text]);
            return true;
          },
        },
      );
      session.current = live;
      return () => {
        live.stop();
        session.current = null;
        editorRef.current = null;
        setEditor(null);
      };
    },
    [projectId, topicId, saveBoard, refetch],
  );

  // Load the saved conversation and board once the editor exists.
  useEffect(() => {
    if (!editor) return;
    let cancelled = false;
    void (async () => {
      try {
        const token = await fetchToken();
        const state = await loadLiveLesson(token, projectId, topicId);
        if (cancelled || editor.isDisposed) return;
        revRef.current = state.lessonRev;
        versionRef.current = state.version;
        messageCount.current = state.messages.length;
        session.current?.restore(state.messages);
        setTutorNotes(notesFromMessages(state.messages));
        if (state.board) restoreBoard(editor, state.board);
        setLoaded(true);
      } catch (error) {
        if (!cancelled) setLoadError(error instanceof Error ? error.message : "Could not load the lesson");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [editor, projectId, topicId, fetchToken, restoreBoard]);

  // Debounced save on learner edits (user source, document scope only).
  useEffect(() => {
    if (!editor || !loaded) return;
    const stop = editor.store.listen(
      () => {
        if (restoring.current) return;
        if (saveTimer.current) clearTimeout(saveTimer.current);
        saveTimer.current = setTimeout(() => {
          saveTimer.current = null;
          void saveBoard(editor);
        }, SAVE_DEBOUNCE_MS);
      },
      { source: "user", scope: "document" },
    );
    return () => {
      stop();
      if (saveTimer.current) {
        clearTimeout(saveTimer.current);
        saveTimer.current = null;
        void saveBoard(editor);
      }
    };
  }, [editor, loaded, saveBoard]);

  // Automatic turns: one start per new segment item (not the resumed first one), one reteach per detour.
  useEffect(() => {
    if (!started || !loaded) return;
    if (mode === "reteach") {
      if (prevMode.current !== "reteach") {
        prevMode.current = mode;
        session.current?.drive("reteach");
      }
      return;
    }
    // Moving on to a check cuts off whatever the tutor was still saying.
    if (mode === "checkpoint" && prevMode.current !== "checkpoint") session.current?.interrupt();
    prevMode.current = mode;
    if (mode !== "segment" || handled.current.has(itemKey)) return;
    const first = handled.current.size === 0;
    handled.current.add(itemKey);
    if (first && messageCount.current > 0) return;
    session.current?.drive("start");
  }, [started, loaded, itemKey, mode]);

  useEffect(() => {
    const list = notesListRef.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, [tutorNotes, tab]);

  function startLesson() {
    getAudioContext();
    startedRef.current = true;
    setStarted(true);
  }

  const resting = view.state === "idle" || view.state === "listening";
  const suggestions: Suggestion[] = resting && started ? view.followups.map((label) => ({ label })) : [];
  const error = view.error || loadError;
  const ready = loaded && started;

  return (
    <div className="relative flex min-h-0 flex-1">
      <div className="relative flex min-h-0 flex-1 flex-col">
        <LiveCanvas
          editorRef={editorRef}
          onMount={onMount}
          onHoldStart={() => {
            if (startedRef.current) session.current?.holdStart();
          }}
          onHoldEnd={() => void session.current?.holdEnd()}
        >
          {error && (
            <p role="alert" className="text-center text-xs text-destructive">
              {error}
            </p>
          )}
          <ChatComposer
            {...COMPOSER[view.state]}
            disabled={!ready}
            micDisabled={!ready}
            onSubmit={async (content) => session.current?.send(content) ?? false}
            variant="live"
            placeholder={
              <>
                Ask anything, or hold <kbd className="voice-kbd">Space</kbd> to talk
              </>
            }
            suggestions={suggestions}
            onSuggestion={(suggestion) => void session.current?.send(suggestion.label)}
            latency={
              view.latency
                ? `${view.latency.firstTokenMs} ms · turn ${(view.latency.totalMs / 1000).toFixed(1)} s`
                : undefined
            }
            muted={view.muted}
            onToggleMute={() => session.current?.toggleMute()}
            allowAttachments={false}
            voiceActive={view.micOn}
            onMic={() => (view.micOn ? session.current?.stop() : void session.current?.start())}
            tutorCaption={view.caption}
            tutorAudio={view.audio}
            onInterrupt={() => session.current?.interrupt()}
            next={started ? next : undefined}
          />
        </LiveCanvas>

        {loaded && !started && (
          <div className="pointer-events-none absolute inset-0 z-[450] flex items-center justify-center pb-24">
            <button
              type="button"
              onClick={startLesson}
              className="lesson-btn is-primary pointer-events-auto h-10! px-5! text-sm! shadow-lg"
            >
              Start lesson
              <ArrowRight aria-hidden="true" className="size-4" />
            </button>
          </div>
        )}

        {overlay && started && (
          <div className="live-lesson-modal" role="dialog" aria-modal="false" aria-label="Lesson card">
            <div className="live-lesson-modal-card">{overlay}</div>
          </div>
        )}
      </div>

      <button
        type="button"
        onClick={() => setPanelOpen((open) => !open)}
        aria-expanded={panelOpen}
        aria-controls="live-lesson-notes-panel"
        className="absolute right-3 top-3 z-[500] flex items-center gap-1.5 rounded-full border border-border bg-card px-3 py-1.5 text-xs font-medium shadow-sm lg:hidden"
      >
        <NotebookPen aria-hidden="true" className="size-3.5" />
        Notes
        {tutorNotes.length > 0 && <span className="text-muted-foreground">{tutorNotes.length}</span>}
      </button>

      <aside
        id="live-lesson-notes-panel"
        aria-label="Lesson notes"
        className={cn(
          "absolute inset-y-0 right-0 z-[600] w-[min(360px,100vw-1.5rem)] flex-col border-l border-border bg-card shadow-2xl lg:static lg:z-auto lg:w-[360px] lg:shrink-0 lg:shadow-none",
          panelOpen ? "flex" : "hidden lg:flex",
        )}
      >
        <div className="flex shrink-0 items-center justify-between border-b border-border px-4 py-2 lg:hidden">
          <span className="text-xs font-medium tracking-wide text-muted-foreground">Lesson notes</span>
          <button
            type="button"
            onClick={() => setPanelOpen(false)}
            aria-label="Close notes"
            className="rounded-md p-1 text-muted-foreground hover:text-foreground"
          >
            <X aria-hidden="true" className="size-4" />
          </button>
        </div>

        <div role="tablist" aria-label="Notes" className="flex shrink-0 gap-1 border-b border-border px-3 pt-2">
          {NOTES_TABS.map(({ id, label }) => (
            <button
              key={id}
              type="button"
              role="tab"
              id={`live-notes-tab-${id}`}
              aria-selected={tab === id}
              aria-controls={`live-notes-${id}`}
              onClick={() => setTab(id)}
              className={cn(
                "-mb-px flex items-center gap-1.5 border-b-2 px-2.5 pb-2 pt-1 text-xs font-medium transition-colors",
                tab === id
                  ? "border-foreground text-foreground"
                  : "border-transparent text-muted-foreground hover:text-foreground",
              )}
            >
              {label}
              {id === "tutor" && tutorNotes.length > 0 && (
                <span className="text-muted-foreground" aria-label={`${tutorNotes.length} notes`}>
                  {tutorNotes.length}
                </span>
              )}
            </button>
          ))}
        </div>

        <section
          id="live-notes-tutor"
          role="tabpanel"
          aria-labelledby="live-notes-tab-tutor"
          className={cn("min-h-0 flex-1 flex-col", tab === "tutor" ? "flex" : "hidden")}
        >
          <ol ref={notesListRef} className="min-h-0 flex-1 space-y-1.5 overflow-y-auto px-4 py-3">
            {tutorNotes.length === 0 ? (
              <li className="py-1 text-xs text-muted-foreground">Notes appear here as the tutor talks.</li>
            ) : (
              tutorNotes.map((note, index) => (
                <li key={index} className="border-l-2 border-border py-0.5 pl-2.5 text-sm leading-snug break-words">
                  {note}
                </li>
              ))
            )}
          </ol>
        </section>

        <div
          id="live-notes-mine"
          role="tabpanel"
          aria-labelledby="live-notes-tab-mine"
          className={cn("min-h-0 flex-1 flex-col", tab === "mine" ? "flex" : "hidden")}
        >
          {notes}
        </div>
      </aside>
    </div>
  );
}
