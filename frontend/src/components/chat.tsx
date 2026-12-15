"use client";

import { useAuth } from "@clerk/nextjs";
import { ArrowUp, FileText, Plus, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

import { Alert, AlertAction, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";

type Attachment = { name: string; content: string };
type Message = {
  role: "user" | "assistant";
  content: string;
  attachments?: Attachment[];
};
type ChatHistory = { messages: Message[] };

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";
const MAX_FILES = 5;
const MAX_FILE_BYTES = 100_000;
const TEXT_FILE = /\.(txt|md|markdown|csv|tsv|json|ya?ml|toml|xml|html?|css|jsx?|tsx?|py|rb|go|rs|java|kt|c|h|cc|cpp|cs|php|sh|sql|log)$/i;
const TEXT_ACCEPT =
  "text/*,.txt,.md,.markdown,.csv,.tsv,.json,.yml,.yaml,.toml,.xml,.html,.css,.js,.jsx,.ts,.tsx,.py,.rb,.go,.rs,.java,.kt,.c,.h,.cc,.cpp,.cs,.php,.sh,.sql,.log";

function isTextFile(file: File) {
  return file.type.startsWith("text/") || TEXT_FILE.test(file.name);
}

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : "Request failed";
}

export function Chat() {
  const { getToken } = useAuth();
  const [messages, setMessages] = useState<Message[] | null>(null);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [sendError, setSendError] = useState<string | null>(null);
  const [attachError, setAttachError] = useState<string | null>(null);
  const [files, setFiles] = useState<Attachment[]>([]);
  const [reload, setReload] = useState(0);
  const fileInput = useRef<HTMLInputElement>(null);

  const request = useCallback(
    async (init: RequestInit = {}) => {
      const token = await getToken();
      if (!token) throw new Error("Sign in to chat");
      return fetch(`${API_URL}/api/chat`, {
        ...init,
        cache: "no-store",
        headers: { ...init.headers, Authorization: `Bearer ${token}` },
      });
    },
    [getToken],
  );

  useEffect(() => {
    const controller = new AbortController();

    async function load() {
      try {
        const res = await request({ signal: controller.signal });
        if (!res.ok) throw new Error(`Could not load saved chat (${res.status})`);
        const data: ChatHistory = await res.json();
        if (!controller.signal.aborted) setMessages(data.messages);
      } catch (err) {
        if (!controller.signal.aborted) setHistoryError(errorMessage(err));
      }
    }

    void load();
    return () => controller.abort();
  }, [request, reload]);

  function reloadHistory() {
    setHistoryError(null);
    setMessages(null);
    setReload((value) => value + 1);
  }

  async function addFiles(selected: FileList | null) {
    if (!selected) return;
    setAttachError(null);

    const next = [...files];
    for (const file of Array.from(selected)) {
      if (next.length >= MAX_FILES) {
        setAttachError(`Up to ${MAX_FILES} files per message.`);
        break;
      }
      if (next.some((f) => f.name === file.name)) continue;
      if (!isTextFile(file)) {
        setAttachError(`${file.name} is not a text file.`);
        continue;
      }
      if (file.size > MAX_FILE_BYTES) {
        setAttachError(`${file.name} is over 100 KB.`);
        continue;
      }
      next.push({ name: file.name, content: await file.text() });
    }
    setFiles(next);
  }

  function removeFile(name: string) {
    setAttachError(null);
    setFiles((current) => current.filter((file) => file.name !== name));
  }

  async function send(e: React.FormEvent) {
    e.preventDefault();
    const content = input.trim();
    if ((!content && files.length === 0) || busy || messages === null) return;

    setBusy(true);
    setSendError(null);
    setAttachError(null);

    try {
      const res = await request({
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content, attachments: files }),
      });
      if (res.status === 502) {
        setInput("");
        setFiles([]);
        throw new Error("Your message was saved, but no reply was generated.");
      }
      if (!res.ok)
        throw new Error(
          `Could not complete chat (${res.status}). Check your history before resending.`,
        );
      const data: ChatHistory = await res.json();
      setMessages(data.messages);
      setInput("");
      setFiles([]);
    } catch (err) {
      setSendError(errorMessage(err));
      reloadHistory();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-6">
      <div className="flex-1 space-y-4 overflow-y-auto">
        {messages === null && !historyError && (
          <p className="text-sm text-muted-foreground">Loading saved chat…</p>
        )}
        {messages?.length === 0 && (
          <p className="text-sm text-muted-foreground">
            Ask something — start with a “why”.
          </p>
        )}
        {messages?.map((m, i) => (
          <div
            key={i}
            className={
              m.role === "user"
                ? "ml-auto w-fit max-w-[85%] rounded-lg bg-primary px-4 py-2 font-marker text-sm wrap-anywhere whitespace-pre-wrap text-primary-foreground"
                : "max-w-[85%] font-marker text-sm wrap-anywhere whitespace-pre-wrap"
            }
          >
            {m.attachments && m.attachments.length > 0 && (
              <ul
                className={`${m.content ? "mb-1.5" : ""} flex flex-wrap gap-1.5 whitespace-normal`}
              >
                {m.attachments.map((file) => (
                  <li
                    key={file.name}
                    className="flex max-w-52 items-center gap-1 rounded-md bg-primary-foreground/15 px-1.5 py-0.5 text-xs"
                  >
                    <FileText className="size-3 shrink-0" />
                    <span className="truncate">{file.name}</span>
                  </li>
                ))}
              </ul>
            )}
            {m.content}
          </div>
        ))}
        {busy && (
          <p className="font-marker text-sm text-muted-foreground">Thinking…</p>
        )}
      </div>

      {sendError && (
        <Alert variant="destructive">
          <AlertTitle>{sendError}</AlertTitle>
        </Alert>
      )}
      {attachError && (
        <Alert variant="destructive">
          <AlertTitle>{attachError}</AlertTitle>
        </Alert>
      )}
      {historyError && (
        <Alert variant="destructive">
          <AlertTitle>{historyError}</AlertTitle>
          <AlertAction>
            <Button type="button" size="xs" variant="outline" onClick={reloadHistory}>
              Retry
            </Button>
          </AlertAction>
        </Alert>
      )}

      <form
        onSubmit={send}
        className="rounded-3xl border border-border bg-card p-2 shadow-[0_2px_10px_rgba(0,0,0,0.04)] transition-[border-color,box-shadow] focus-within:border-foreground/25 focus-within:shadow-[0_4px_20px_rgba(0,0,0,0.06)]"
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
          placeholder="Ask anything…"
          aria-label="Message"
          disabled={messages === null}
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
          <button
            type="button"
            onClick={() => fileInput.current?.click()}
            disabled={busy || messages === null}
            aria-label="Attach files"
            title="Attach text files"
            className="flex size-8 items-center justify-center rounded-full text-muted-foreground/80 transition-colors hover:bg-muted hover:text-foreground disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent"
          >
            <Plus className="size-4" />
          </button>
          <button
            type="submit"
            aria-label="Send"
            disabled={
              busy || messages === null || (!input.trim() && files.length === 0)
            }
            className="flex size-8 items-center justify-center rounded-full bg-primary text-primary-foreground transition-[background-color,transform] hover:opacity-90 active:scale-95 disabled:bg-muted disabled:text-muted-foreground/60 disabled:active:scale-100"
          >
            <ArrowUp className="size-4" />
          </button>
        </div>
      </form>
    </div>
  );
}
