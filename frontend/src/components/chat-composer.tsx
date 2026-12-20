"use client";

import { ArrowRight, ArrowUp, Check, FileText, Mic, Play, Plus, Volume2, VolumeX, X } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { ObjectivesPopover } from "@/components/objectives-popover";
import { Alert, AlertTitle } from "@/components/ui/alert";
import type { CanvasObjective } from "@/lib/canvas";
import { onVoiceLevel } from "@/lib/speech";
import type { AudioProgress } from "@/lib/voice-player";

export type Attachment = { name: string; content: string };
/** A chip above the composer: a question to send, or a demo to play (`demo`). */
export type Suggestion = { label: string; demo?: boolean };

type Mode = "resting" | "listening" | "transcribing" | "preparing" | "speaking" | "thinking";

// What a screen reader hears for each mode; the ring and glow come from the `is-<mode>` class.
const STATUS: Record<Mode, string> = {
  resting: "",
  listening: "Listening",
  transcribing: "Transcribing",
  preparing: "Professor Why is getting ready",
  speaking: "Professor Why is speaking",
  thinking: "Thinking",
};

const MAX_FILES = 5;
const MAX_FILE_BYTES = 100_000;
const MAX_MESSAGE_CHARS = 20_000;
const TEXT_FILE = /\.(txt|md|markdown|csv|tsv|json|ya?ml|toml|xml|html?|css|jsx?|tsx?|py|rb|go|rs|java|kt|c|h|cc|cpp|cs|php|sh|sql|log)$/i;
const TEXT_ACCEPT =
  "text/*,.txt,.md,.markdown,.csv,.tsv,.json,.yml,.yaml,.toml,.xml,.html,.css,.js,.jsx,.ts,.tsx,.py,.rb,.go,.rs,.java,.kt,.c,.h,.cc,.cpp,.cs,.php,.sh,.sql,.log";

function isTextFile(file: File) {
  return file.type.startsWith("text/") || TEXT_FILE.test(file.name);
}

function formatElapsed(seconds: number) {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

function ListeningTimer() {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => setSeconds((value) => value + 1), 1000);
    return () => window.clearInterval(id);
  }, []);
  return <>{formatElapsed(seconds)}</>;
}

function TutorCaption({ text, audio }: { text: string; audio?: AudioProgress | null }) {
  const words = text.trim().split(/\s+/).filter(Boolean);
  const [now, setNow] = useState(0);
  const caption = useRef<HTMLParagraphElement>(null);
  // Keeps the spoken word on the last visible line when the caption is height-capped.
  useEffect(() => {
    const box = caption.current;
    const word = box?.querySelector<HTMLElement>(".vc-now");
    if (box && word) box.scrollTop = Math.max(0, word.offsetTop + word.offsetHeight - box.clientHeight);
  }, [now]);
  useEffect(() => {
    if (words.length < 2) return;
    if (audio) {
      const id = window.setInterval(() => {
        const span = Math.max(audio.duration, words.length * 0.33);
        const fraction =
          Number.isFinite(span) && span > 0 ? Math.min(1, audio.currentTime / span) : 0;
        const next = Math.min(words.length - 1, Math.max(0, Math.floor(fraction * words.length)));
        setNow((prev) => Math.max(prev, next));
      }, 80);
      return () => window.clearInterval(id);
    }
    const id = window.setInterval(
      () => setNow((index) => Math.min(index + 1, words.length - 1)),
      320,
    );
    return () => window.clearInterval(id);
  }, [words.length, audio]);

  if (words.length === 0) {
    return (
      <p className="voice-caption text-muted-foreground" aria-label="Tutor caption">
        Professor Why is talking…
      </p>
    );
  }
  return (
    <p ref={caption} className="voice-caption" aria-label="Tutor caption">
      {words.map((word, index) => (
        <span key={index}>
          {index > 0 && " "}
          <span className={index < now ? undefined : index === now ? "vc-now" : "vc-later"}>
            {word}
          </span>
        </span>
      ))}
    </p>
  );
}

export function ChatComposer({
  onSubmit,
  busy,
  disabled,
  placeholder,
  voiceActive,
  onMic,
  micDisabled,
  objectives,
  listening,
  transcribing,
  tutorPreparing,
  tutorSpeaking,
  tutorCaption = "",
  tutorAudio,
  listenCycle,
  onFinishListening,
  onInterrupt,
  draft,
  allowAttachments = true,
  variant = "default",
  suggestions,
  onSuggestion,
  latency,
  muted,
  onToggleMute,
  next,
}: {
  onSubmit: (content: string, attachments: Attachment[]) => Promise<boolean>;
  draft?: { text: string; seq: number } | null;
  allowAttachments?: boolean;
  busy?: boolean;
  disabled?: boolean;
  /** A node (with a kbd hint, say) is drawn over the empty input; a string is the native placeholder. */
  placeholder?: ReactNode;
  voiceActive?: boolean;
  onMic?: () => void;
  micDisabled?: boolean;
  objectives?: CanvasObjective[];
  listening?: boolean;
  transcribing?: boolean;
  tutorPreparing?: boolean;
  tutorSpeaking?: boolean;
  tutorCaption?: string;
  tutorAudio?: AudioProgress | null;
  listenCycle?: number;
  onFinishListening?: () => void;
  onInterrupt?: () => void;
  /** "live" is the frosted composer of the live whiteboard: a one-line pill at rest, sans type, state rings. */
  variant?: "default" | "live";
  suggestions?: Suggestion[];
  onSuggestion?: (suggestion: Suggestion) => void;
  /** Speed badge text, shown while the tutor answers. */
  latency?: string;
  muted?: boolean;
  /** Shows a mute-voice toggle while the tutor answers. */
  onToggleMute?: () => void;
  /** Step forward (Continue): takes the Talk and send slot while the input is empty and nobody is talking. `auto` presses it after a short countdown. */
  next?: { label: string; onClick: () => void; disabled?: boolean; auto?: boolean };
}) {
  const [input, setInput] = useState("");
  const [appliedDraftSeq, setAppliedDraftSeq] = useState<number | null>(null);
  if (draft && draft.seq !== appliedDraftSeq) {
    setAppliedDraftSeq(draft.seq);
    setInput(draft.text);
  }
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [attachError, setAttachError] = useState<string | null>(null);
  const [files, setFiles] = useState<Attachment[]>([]);
  const fileInput = useRef<HTMLInputElement>(null);
  const sending = useRef(false);
  const form = useRef<HTMLFormElement>(null);
  const mode: Mode = listening
    ? "listening"
    : transcribing
      ? "transcribing"
      : tutorSpeaking
        ? "speaking"
        : tutorPreparing
          ? "preparing"
          : busy && voiceActive
            ? "thinking"
            : "resting";

  const statusText = mode === "resting" && voiceActive ? "Voice mode on" : STATUS[mode];
  const live = variant === "live";
  const compact = live && mode === "resting" && !input.includes("\n");
  const replying = mode === "speaking" || mode === "preparing" || mode === "thinking";
  const canInterrupt = replying && Boolean(onInterrupt);
  const content = input.trim();
  const hasDraft = Boolean(content) || (allowAttachments && files.length > 0);
  const sendDisabled = disabled || !hasDraft || (busy && !(onInterrupt && content));
  const action = hasDraft
    ? "send"
    : canInterrupt
      ? "interrupt"
      : mode === "listening" && onFinishListening
        ? "finish"
        : "send";
  const continuing = Boolean(next) && !hasDraft && mode === "resting" && !voiceActive;
  const interrupting = action === "interrupt";
  const finishing = action === "finish";
  const answering = live && replying;
  const canSpeakToInterrupt = canInterrupt && voiceActive;

  useEffect(
    () => onVoiceLevel((level) => form.current?.style.setProperty("--vc-level", level.toFixed(3))),
    [],
  );

  useEffect(() => {
    if (draft) textareaRef.current?.focus();
  }, [draft]);

  useEffect(() => {
    if (!canInterrupt) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape" || event.defaultPrevented || event.isComposing) return;
      const target = event.target as HTMLElement | null;
      if (
        target?.closest('[role="dialog"]') ||
        target?.isContentEditable ||
        (target !== textareaRef.current && /^(INPUT|TEXTAREA|SELECT)$/.test(target?.tagName ?? ""))
      ) {
        return;
      }
      event.preventDefault();
      onInterrupt?.();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [canInterrupt, onInterrupt]);

  async function addFiles(selected: FileList | null) {
    if (!selected) return;

    const errors: string[] = [];
    const next = [...files];
    for (const file of Array.from(selected)) {
      if (next.length >= MAX_FILES) {
        errors.push(`Up to ${MAX_FILES} files per message.`);
        break;
      }
      if (next.some((f) => f.name === file.name)) {
        errors.push(`${file.name} is already attached.`);
        continue;
      }
      if (!isTextFile(file)) {
        errors.push(`${file.name} is not a text file.`);
        continue;
      }
      if (file.size > MAX_FILE_BYTES) {
        errors.push(`${file.name} is over 100 KB.`);
        continue;
      }
      next.push({ name: file.name, content: await file.text() });
    }
    setAttachError(errors.join(" ") || null);
    // Merge into the latest files: another pick or a removal may have landed while the text was read.
    const added = next.slice(files.length);
    setFiles((current) =>
      [...current, ...added.filter((a) => !current.some((f) => f.name === a.name))].slice(0, MAX_FILES),
    );
  }

  function removeFile(name: string) {
    setAttachError(null);
    setFiles((current) => current.filter((file) => file.name !== name));
  }

  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (sendDisabled || sending.current) return;
    const sent = allowAttachments ? files : [];

    // Clear now so typing during the reply is kept; put the draft back only if the send failed.
    sending.current = true;
    const draft = input;
    setInput("");
    setFiles([]);
    setAttachError(null);
    const ok = await onSubmit(content, sent);
    sending.current = false;
    if (!ok) {
      setInput((current) => current || draft);
      setFiles((current) => (current.length > 0 ? current : sent));
    }
  }

  return (
    <>
      {attachError && (
        <Alert variant="destructive">
          <AlertTitle>{attachError}</AlertTitle>
        </Alert>
      )}
      {suggestions && suggestions.length > 0 && (
        <ul className="voice-suggestions" aria-label="Suggestions">
          {suggestions.map((suggestion) => (
            <li key={suggestion.label}>
              <button
                type="button"
                className="voice-suggestion"
                onClick={() => onSuggestion?.(suggestion)}
                disabled={disabled}
              >
                {suggestion.demo && <Play className="size-2.5 fill-current" aria-label="Demo:" />}
                {suggestion.label}
              </button>
            </li>
          ))}
        </ul>
      )}
      <form
        ref={form}
        onSubmit={send}
        role={mode === "resting" ? undefined : "group"}
        aria-label={mode === "resting" ? undefined : "Voice conversation"}
        className={`voice-composer${mode === "resting" ? "" : ` is-${mode}`}${voiceActive ? " is-voice" : ""}${live ? " is-live" : ""}${compact ? " is-compact" : ""}`}
      >
        <p role="status" aria-live="polite" className="sr-only">
          {statusText}
        </p>
        <span className="voice-aurora" aria-hidden="true">
          <i />
          <i />
          <i />
        </span>
        {allowAttachments && files.length > 0 && (
          <ul className="flex flex-wrap gap-1.5 px-2 pt-2">
            {files.map((file) => (
              <li
                key={file.name}
                className="flex h-7 max-w-52 items-center gap-1 rounded-lg bg-muted pl-2 pr-0.5 text-xs"
              >
                <FileText className="size-3.5 shrink-0 text-muted-foreground" />
                <span className="truncate">{file.name}</span>
                <button
                  type="button"
                  onClick={() => removeFile(file.name)}
                  aria-label={`Remove ${file.name}`}
                  className="flex size-6 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-background hover:text-foreground"
                >
                  <X className="size-3.5" />
                </button>
              </li>
            ))}
          </ul>
        )}
        {mode === "speaking" && tutorCaption && (
          <div key="speaking-caption" className="voice-enter">
            <TutorCaption key={tutorCaption} text={tutorCaption} audio={tutorAudio} />
          </div>
        )}
        {typeof placeholder !== "string" && placeholder && !input && mode === "resting" && (
          <span className="voice-placeholder" aria-hidden="true">
            {placeholder}
          </span>
        )}
        <textarea
          ref={textareaRef}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              e.currentTarget.form?.requestSubmit();
            }
          }}
          rows={1}
          maxLength={MAX_MESSAGE_CHARS}
          placeholder={
            mode === "listening"
              ? "Listening…"
              : typeof placeholder === "string"
                ? placeholder
                : mode !== "resting"
                  ? "Type a message…"
                  : undefined
          }
          aria-label="Message"
          aria-keyshortcuts={canInterrupt ? "Escape" : undefined}
          disabled={disabled}
          className={live ? "voice-input" : "field-sizing-content max-h-[30dvh] min-h-12 w-full resize-none bg-transparent px-2.5 pt-2 pb-1.5 font-marker text-base leading-6 caret-[#5b3fd0] outline-none [scrollbar-width:thin] placeholder:text-muted-foreground/85 focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-[#5b3fd0] disabled:opacity-50 md:max-h-48 dark:caret-[#a897ff] dark:focus-visible:outline-[#a897ff]"}
        />
        <div className="voice-toolbar">
          <div className="voice-side">
            {mode === "listening" && (
              <div className="voice-status voice-enter" aria-hidden="true">
                <span className="voice-meter">
                  <i />
                  <i />
                  <i />
                  <i />
                  <i />
                </span>
                <span className="voice-status-text">
                  <span className="voice-who">Listening</span>
                  <span className="voice-meta">
                    <ListeningTimer key={listenCycle} />
                    <span className="voice-meta-long"> · pause to send</span>
                  </span>
                </span>
              </div>
            )}
            {mode === "transcribing" && (
              <div className="voice-status voice-enter" aria-hidden="true">
                <span className="voice-meter">
                  <i />
                  <i />
                  <i />
                  <i />
                  <i />
                </span>
                <span className="voice-status-text">
                  <span className="voice-who">Transcribing…</span>
                </span>
              </div>
            )}
            {(mode === "speaking" || mode === "preparing") && (
              <div className="voice-status voice-enter" aria-hidden="true">
                <span className="voice-ink">
                  <span className="voice-ink-env">
                    <svg width="88" height="16" aria-hidden="true">
                      <path
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.8"
                        strokeLinecap="round"
                        vectorEffect="non-scaling-stroke"
                        d="M0 8C3.6 2 7.4 2 11 8S18.4 14 22 8S29.4 2 33 8S40.4 14 44 8S51.4 2 55 8S62.4 14 66 8S73.4 2 77 8S84.4 14 88 8"
                      />
                    </svg>
                  </span>
                </span>
                <span className="voice-status-text voice-can-hide">
                  <span className="voice-who">Professor Why</span>
                  <span className="voice-meta">
                    <span className="voice-meta-long">
                      {canSpeakToInterrupt ? (
                        "Speak to interrupt"
                      ) : mode === "preparing" ? (
                        "getting ready"
                      ) : !canInterrupt ? (
                        "speaking"
                      ) : live ? (
                        <>
                          <kbd className="voice-kbd">Esc</kbd> to interrupt
                        </>
                      ) : (
                        "Esc to interrupt"
                      )}
                    </span>
                  </span>
                </span>
              </div>
            )}
            {mode === "thinking" && (
              <div className="voice-status voice-enter" aria-hidden="true">
                <span className="voice-meter">
                  <i />
                  <i />
                  <i />
                  <i />
                  <i />
                </span>
                <span className="voice-status-text">
                  <span className="voice-who">Thinking…</span>
                </span>
              </div>
            )}
            {allowAttachments && (
              <>
                <input
                  ref={fileInput}
                  type="file"
                  multiple
                  accept={TEXT_ACCEPT}
                  className="hidden"
                  onChange={(e) => {
                    void addFiles(e.target.files);
                    e.target.value = "";
                  }}
                />
                <button
                  type="button"
                  onClick={() => fileInput.current?.click()}
                  disabled={busy || disabled}
                  aria-label="Attach files"
                  title="Attach text files"
                  className="voice-icon-btn"
                >
                  <Plus className="size-4" />
                </button>
              </>
            )}
            {objectives && objectives.length > 0 && <ObjectivesPopover objectives={objectives} />}
          </div>
          <div className="voice-side voice-side-end">
            {answering && latency && (
              <span className="voice-badge" title="First token · whole turn">
                <i aria-hidden="true" />
                {latency}
              </span>
            )}
            {answering && onToggleMute && (
              <button
                type="button"
                onClick={onToggleMute}
                aria-pressed={Boolean(muted)}
                aria-label="Mute voice"
                title={muted ? "Voice off: captions only" : "Mute voice"}
                className="voice-icon-btn"
              >
                {muted ? <VolumeX className="size-4" /> : <Volume2 className="size-4" />}
              </button>
            )}
            {onMic && !voiceActive && !continuing && (
              <button
                type="button"
                onClick={onMic}
                disabled={micDisabled}
                aria-label="Start voice mode"
                title="Talk to your tutor"
                className="voice-chip"
              >
                <Mic className="size-4" />
                <span className="voice-chip-label">Talk</span>
              </button>
            )}
            {onMic && voiceActive && (
              <button
                type="button"
                onClick={onMic}
                disabled={micDisabled}
                aria-label="End voice mode"
                aria-pressed={true}
                title="End voice mode"
                className="voice-mic"
              >
                <Mic className="size-4" />
              </button>
            )}
            {continuing && next ? (
              <button
                type="button"
                onClick={next.onClick}
                disabled={next.disabled}
                className="voice-primary is-pill voice-enter"
              >
                {next.auto && !next.disabled && <AutoPress onPress={next.onClick} />}
                <span>{next.label}</span>
                <ArrowRight className="size-4" aria-hidden="true" />
              </button>
            ) : (
            <button
              type={interrupting || finishing ? "button" : "submit"}
              onClick={interrupting ? onInterrupt : finishing ? onFinishListening : undefined}
              aria-label={
                interrupting ? "Interrupt Professor Why" : finishing ? "Done talking" : "Send"
              }
              aria-keyshortcuts={interrupting ? "Escape" : undefined}
              title={finishing ? "Done talking" : interrupting ? "Interrupt (Esc)" : undefined}
              disabled={interrupting || finishing ? false : sendDisabled}
              className={`voice-primary${interrupting || finishing ? " is-pill" : ""}`}
            >
              {interrupting ? (
                <>
                  <span className="vc-sq" aria-hidden="true" />
                  <span>Interrupt</span>
                </>
              ) : finishing ? (
                <>
                  <Check className="size-4" aria-hidden="true" />
                  <span>Done</span>
                </>
              ) : (
                <ArrowUp className="size-4" />
              )}
            </button>
            )}
          </div>
        </div>
      </form>
    </>
  );
}

const AUTO_PRESS_MS = 3000;

/** Presses the step forward once its countdown fill runs out; unmounting (typing, talking) cancels it. */
function AutoPress({ onPress }: { onPress: () => void }) {
  const press = useRef(onPress);
  useEffect(() => {
    press.current = onPress;
  }, [onPress]);
  useEffect(() => {
    const timer = setTimeout(() => press.current(), AUTO_PRESS_MS);
    return () => clearTimeout(timer);
  }, []);
  return (
    <>
      <span aria-hidden="true" className="voice-autopress" style={{ animationDuration: `${AUTO_PRESS_MS}ms` }} />
      <span className="sr-only">Continuing automatically in {AUTO_PRESS_MS / 1000} seconds.</span>
    </>
  );
}
