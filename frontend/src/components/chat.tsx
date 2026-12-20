"use client";

import { useAuth } from "@clerk/nextjs";
import { FileText } from "lucide-react";
import dynamic from "next/dynamic";
import {
  memo,
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { ChatComposer, type Attachment } from "@/components/chat-composer";
import MathText from "@/components/math-text";
import { Alert, AlertAction, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";

export type Message = {
  role: "user" | "assistant";
  content: string;
  attachments?: Attachment[];
};
type ChatHistory = { messages: Message[] };

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";

const DEFAULT_SUGGESTIONS = [
  "Why is the sky blue?",
  "How does DNS resolve a domain?",
  "Quiz me on what I've learned",
];

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : "Request failed";
}

export const loadMarkdown = () => import("@/components/chat-markdown");
/**
 * Starts the chat renderers downloading. The returned wait covers the board and scene renderers only when
 * some message has a code fence, the only place an artifact can appear. It rejects if they fail, and gives up after 3s.
 */
export function preloadChatChunks(): (messages: { content: string }[]) => Promise<unknown> {
  const markdown = loadMarkdown();
  const artifacts = Promise.all([markdown, import("@/components/board"), import("@/components/scene")]);
  artifacts.catch(() => {});
  return (messages) => {
    const needed = messages.some((m) => m.content.includes("```")) ? artifacts : markdown;
    return Promise.race([needed, new Promise((resolve) => setTimeout(resolve, 3000))]);
  };
}
const ChatMarkdown = dynamic(loadMarkdown);

export const MessageList = memo(function MessageList({
  messages,
  streaming = false,
}: {
  messages: Message[];
  streaming?: boolean;
}) {
  return (
    <>
      {messages.map((m, i) => (
        <div
          key={i}
          className={
            m.role === "user"
              ? "ml-auto w-fit max-w-[85%] rounded-2xl bg-primary px-4 py-2.5 font-marker text-sm wrap-anywhere whitespace-pre-wrap text-primary-foreground"
              : "max-w-[85%] rounded-2xl border border-border/70 bg-muted/35 px-4 py-2.5 font-marker text-sm wrap-anywhere"
          }
        >
          <span className="sr-only">
            {m.role === "user" ? "You said: " : "professorwhy said: "}
          </span>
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
          {m.role === "assistant" ? (
            <ChatMarkdown content={m.content} streaming={streaming && i === messages.length - 1} />
          ) : (
            <MathText>{m.content}</MathText>
          )}
        </div>
      ))}
    </>
  );
});

export function Chat({
  header,
  suggestions = DEFAULT_SUGGESTIONS,
}: {
  header?: ReactNode;
  suggestions?: string[];
}) {
  const { getToken } = useAuth();
  const [messages, setMessages] = useState<Message[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [sendError, setSendError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const [draft, setDraft] = useState<{ text: string; seq: number } | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const didSendRef = useRef(false);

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
      const chunksReady = preloadChatChunks();
      try {
        const res = await request({ signal: controller.signal });
        if (!res.ok) throw new Error(`Could not load saved chat (${res.status})`);
        const data: ChatHistory = await res.json();
        // Rendering before the markdown chunk lands would draw empty bubbles and miss the scroll to the end.
        await chunksReady(data.messages);
        if (!controller.signal.aborted) setMessages(data.messages);
      } catch (err) {
        if (!controller.signal.aborted) setHistoryError(errorMessage(err));
      }
    }

    void load();
    return () => controller.abort();
  }, [request, reload]);

  useEffect(() => {
    if (!didSendRef.current) return;
    didSendRef.current = false;
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, busy]);

  function reloadHistory() {
    setHistoryError(null);
    setMessages(null);
    setReload((value) => value + 1);
  }

  async function send(content: string, attachments: Attachment[]) {
    setBusy(true);
    setSendError(null);
    didSendRef.current = true;
    setMessages((current) => [...(current ?? []), { role: "user", content, attachments }]);

    try {
      const res = await request({
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content, attachments }),
      });
      if (res.status === 502) {
        setSendError("Your message was saved, but no reply was generated.");
        reloadHistory();
        return true;
      }
      if (!res.ok) {
        setSendError(
          `Could not complete chat (${res.status}). Check your history before resending.`,
        );
        reloadHistory();
        return false;
      }
      const data: ChatHistory = await res.json();
      setMessages(data.messages);
      return true;
    } catch (err) {
      setSendError(errorMessage(err));
      reloadHistory();
      return false;
    } finally {
      setBusy(false);
    }
  }

  const hasMessages = (messages?.length ?? 0) > 0;

  return (
    <div
      data-dashboard-shell
      className="flex flex-1 flex-col px-4 sm:px-6"
    >
      <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col pt-6 md:pt-8">
        {header}

        <section
          aria-labelledby="ask-heading"
          className={header ? "mt-7 flex flex-1 flex-col" : "flex flex-1 flex-col"}
        >
          <div className="mb-3 flex items-baseline justify-between gap-2">
            <h2 id="ask-heading" className="text-sm font-semibold">
              Ask professorwhy
            </h2>
            {hasMessages && (
              <span className="text-xs text-muted-foreground">
                Saved conversation
              </span>
            )}
          </div>

          <div className="flex flex-1 flex-col">
            {messages === null && !historyError && (
              <p className="text-sm text-muted-foreground">Loading saved chat…</p>
            )}

            {messages?.length === 0 && !busy && suggestions.length > 0 && (
              <div className="mb-4 flex flex-wrap gap-2">
                {suggestions.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    disabled={busy}
                    onClick={() => setDraft((prev) => ({ text: prompt, seq: (prev?.seq ?? 0) + 1 }))}
                    className="rounded-full border border-border bg-card px-3.5 py-1.5 text-xs text-foreground/85 shadow-[0_1px_2px_rgba(0,0,0,0.03)] transition-colors hover:border-brand/40 hover:bg-brand/[0.04] hover:text-foreground disabled:opacity-50"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            )}

            <div
              role="log"
              aria-label="Conversation"
              className={hasMessages ? "space-y-4 pb-4" : undefined}
            >
              {messages && <MessageList messages={messages} />}
            </div>

            <p
              role="status"
              className={busy ? "py-2 font-marker text-sm text-muted-foreground" : "sr-only"}
            >
              {busy ? "Thinking…" : ""}
            </p>
            <div ref={endRef} />

            <div
              className={`sticky bottom-0 ${
                hasMessages ? "mt-auto" : "mt-4"
              } bg-gradient-to-t from-background via-background/95 to-transparent pt-3 pb-4 md:pb-6`}
            >
              <div className="flex flex-col gap-2">
                {sendError && (
                  <Alert variant="destructive">
                    <AlertTitle>{sendError}</AlertTitle>
                  </Alert>
                )}
                {historyError && (
                  <Alert variant="destructive">
                    <AlertTitle>{historyError}</AlertTitle>
                    <AlertAction>
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        onClick={reloadHistory}
                      >
                        Retry
                      </Button>
                    </AlertAction>
                  </Alert>
                )}
                <ChatComposer
                  onSubmit={send}
                  busy={busy}
                  disabled={messages === null}
                  placeholder='Ask anything — start with a "why"…'
                  draft={draft}
                />
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
