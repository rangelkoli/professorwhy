"use client";

import { ArrowUp, FileText, Mic, MicOff, Plus, X } from "lucide-react";
import { useRef, useState } from "react";

import { ObjectivesPopover } from "@/components/objectives-popover";
import { Alert, AlertTitle } from "@/components/ui/alert";
import type { CanvasObjective } from "@/lib/canvas";

export type Attachment = { name: string; content: string };

const MAX_FILES = 5;
const MAX_FILE_BYTES = 100_000;
const MAX_MESSAGE_CHARS = 20_000;
const TEXT_FILE = /\.(txt|md|markdown|csv|tsv|json|ya?ml|toml|xml|html?|css|jsx?|tsx?|py|rb|go|rs|java|kt|c|h|cc|cpp|cs|php|sh|sql|log)$/i;
const TEXT_ACCEPT =
  "text/*,.txt,.md,.markdown,.csv,.tsv,.json,.yml,.yaml,.toml,.xml,.html,.css,.js,.jsx,.ts,.tsx,.py,.rb,.go,.rs,.java,.kt,.c,.h,.cc,.cpp,.cs,.php,.sh,.sql,.log";

function isTextFile(file: File) {
  return file.type.startsWith("text/") || TEXT_FILE.test(file.name);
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
}: {
  onSubmit: (content: string, attachments: Attachment[]) => Promise<boolean>;
  busy?: boolean;
  disabled?: boolean;
  placeholder?: string;
  voiceActive?: boolean;
  onMic?: () => void;
  micDisabled?: boolean;
  objectives?: CanvasObjective[];
}) {
  const [input, setInput] = useState("");
  const [attachError, setAttachError] = useState<string | null>(null);
  const [files, setFiles] = useState<Attachment[]>([]);
  const fileInput = useRef<HTMLInputElement>(null);
  const sending = useRef(false);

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
    const content = input.trim();
    if ((!content && files.length === 0) || busy || disabled || sending.current) return;

    // Clear now so typing during the reply is kept; put the draft back only if the send failed.
    sending.current = true;
    const draft = input;
    const sent = files;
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
      <form
        onSubmit={send}
        className="rounded-3xl border border-border bg-card p-2.5 shadow-[0_4px_20px_rgba(0,0,0,0.05)] transition-[border-color,box-shadow] focus-within:border-[#7251FA]/40 focus-within:shadow-[0_6px_24px_rgba(114,81,250,0.08)]"
      >
        {files.length > 0 && (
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
        <textarea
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
          placeholder={placeholder}
          aria-label="Message"
          disabled={disabled}
          className="field-sizing-content max-h-[30dvh] w-full resize-none bg-transparent px-3 pt-2 pb-1 font-marker text-base leading-6 outline-none [scrollbar-width:thin] placeholder:text-muted-foreground/70 disabled:opacity-50 md:max-h-48 md:text-sm"
        />
        <div className="flex items-center justify-between gap-2 px-0.5 pb-0.5">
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
          <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => fileInput.current?.click()}
            disabled={busy || disabled}
            aria-label="Attach files"
            title="Attach text files"
            className="flex size-8 items-center justify-center rounded-full border border-border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent"
          >
            <Plus className="size-4" />
          </button>
          {objectives && objectives.length > 0 && <ObjectivesPopover objectives={objectives} />}
          </div>
          <div className="flex items-center gap-2">
          {onMic && (
            <button
              type="button"
              onClick={onMic}
              disabled={micDisabled}
              aria-label={voiceActive ? "Stop voice" : "Talk to your tutor"}
              aria-pressed={Boolean(voiceActive)}
              title={voiceActive ? "Stop voice" : "Talk to your tutor"}
              className={`flex size-8 items-center justify-center rounded-full border transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                voiceActive
                  ? "border-[#5B3FD0] bg-[#5B3FD0] text-white"
                  : "border-border text-muted-foreground hover:bg-muted hover:text-foreground"
              }`}
            >
              {voiceActive ? <MicOff className="size-4" /> : <Mic className="size-4" />}
            </button>
          )}
          <button
            type="submit"
            aria-label="Send"
            disabled={busy || disabled || (!input.trim() && files.length === 0)}
            className="flex size-8 items-center justify-center rounded-full bg-[#5B3FD0] text-white transition-[background-color,transform] hover:bg-[#7251FA] active:scale-95 disabled:bg-muted disabled:text-muted-foreground/60 disabled:active:scale-100"
          >
            <ArrowUp className="size-4" />
          </button>
          </div>
        </div>
      </form>
    </>
  );
}
