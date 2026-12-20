"use client";

import { useAuth } from "@clerk/nextjs";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { ChatComposer, type Attachment } from "@/components/chat-composer";
import { preloadChatChunks, MessageList, type Message } from "@/components/chat";
import { KnowledgeSheet } from "@/components/knowledge-sheet";
import { Alert, AlertAction, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  ChatRequestError,
  createChat,
  fallbackChatTitle,
  getChat,
  notifyChatsChanged,
} from "@/lib/chats";
import { streamEvents, StreamHttpError } from "@/lib/lessons";

const SUGGESTIONS = [
  "Why is the sky blue?",
  "Explain how DNS works",
  "Help me plan what to learn next",
];

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : "Request failed";
}

export function GeneralChat({ chatId }: { chatId?: number }) {
  const { getToken } = useAuth();
  const router = useRouter();
  const [messages, setMessages] = useState<Message[] | null>(chatId === undefined ? [] : null);
  const [title, setTitle] = useState<string | null>(null);
  const [createdId, setCreatedId] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [missing, setMissing] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const endRef = useRef<HTMLDivElement>(null);
  const stickRef = useRef(true);
  const streamAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (chatId === undefined) return;
    const id = chatId;
    const controller = new AbortController();

    async function load() {
      const chunksReady = preloadChatChunks();
      try {
        const token = await getToken();
        if (!token) throw new Error("Sign in to chat");
        const chat = await getChat(token, id, controller.signal);
        await chunksReady(chat.messages);
        if (!controller.signal.aborted) {
          setMessages(chat.messages);
          setTitle(chat.title);
          setMissing(false);
          setHistoryError(null);
        }
      } catch (err) {
        if (controller.signal.aborted) return;
        if (err instanceof ChatRequestError && err.status === 404) {
          setMissing(true);
          setHistoryError("Chat not found");
        } else {
          setHistoryError(errorMessage(err));
        }
      }
    }

    void load();
    return () => controller.abort();
  }, [chatId, getToken, reload]);

  useEffect(() => {
    if (chatId === undefined || title !== "New chat") return;
    let cancelled = false;
    const refresh = async () => {
      try {
        const token = await getToken();
        if (!token || cancelled) return;
        const chat = await getChat(token, chatId);
        if (!cancelled) setTitle(chat.title);
      } catch {
        // Background title generation may still be running; the next timer retries.
      }
    };
    const timers = [1500, 4000, 8000].map((ms) =>
      window.setTimeout(() => void refresh(), ms),
    );
    return () => {
      cancelled = true;
      timers.forEach((timer) => window.clearTimeout(timer));
    };
  }, [chatId, title, getToken]);

  useEffect(() => {
    const onScroll = () => {
      stickRef.current =
        window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 120;
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    if (stickRef.current) endRef.current?.scrollIntoView({ block: "end" });
  }, [messages, busy]);

  useEffect(() => () => streamAbortRef.current?.abort(), []);

  function reloadHistory() {
    if (chatId === undefined) return;
    setHistoryError(null);
    setMissing(false);
    setMessages(null);
    setReload((value) => value + 1);
  }

  async function send(content: string, attachments: Attachment[]) {
    if (busy) return false;
    const previous = messages;
    setBusy(true);
    setSendError(null);
    stickRef.current = true;
    setMessages((current) => [
      ...(current ?? []),
      { role: "user", content, attachments },
      { role: "assistant", content: "", attachments: [] },
    ]);

    let accepted = false;
    let failed = false;
    let completed = false;
    let errorText: string | null = null;
    const controller = new AbortController();
    streamAbortRef.current = controller;
    const freshChat = chatId === undefined && createdId === null;
    let threadId: number | undefined = chatId ?? createdId ?? undefined;

    try {
      const token = await getToken();
      if (!token) throw new Error("Sign in to chat");
      if (threadId === undefined) {
        const thread = await createChat(token);
        threadId = thread.id;
        setCreatedId(thread.id);
        setTitle(thread.title || fallbackChatTitle(content));
        notifyChatsChanged();
      }
      const events = streamEvents(
        token,
        `/api/chats/${threadId}/messages`,
        { content, attachments },
        controller.signal,
        () => {
          accepted = true;
        },
      );
      for await (const { event, data } of events) {
        const parsed = JSON.parse(data) as { text?: string; message?: string };
        if (event === "delta" && parsed.text) {
          const piece = parsed.text;
          setMessages((current) => {
            if (!current) return current;
            const next = [...current];
            const last = next[next.length - 1];
            if (last.role !== "assistant") return current;
            next[next.length - 1] = { ...last, content: last.content + piece };
            return next;
          });
        } else if (event === "error") {
          failed = true;
          errorText = parsed.message ?? "Could not generate a reply";
        } else if (event === "done") {
          completed = true;
        }
      }
    } catch (err) {
      if (controller.signal.aborted) return true;
      failed = true;
      errorText =
        err instanceof StreamHttpError
          ? `Could not send message (${err.status}).`
          : errorMessage(err);
    } finally {
      streamAbortRef.current = null;
      setBusy(false);
    }

    if (!completed && !failed) {
      failed = true;
      errorText = "The reply stopped before it finished.";
    }
    notifyChatsChanged();
    if (completed) {
      window.setTimeout(notifyChatsChanged, 2500);
      window.setTimeout(notifyChatsChanged, 6000);
    }

    if (failed) {
      setSendError(
        accepted ? "Your message was saved, but no reply was generated." : errorText,
      );
      if (freshChat && !accepted) {
        setMessages(previous ?? []);
      } else if (!freshChat) {
        reloadHistory();
      }
      if (freshChat && threadId !== undefined && accepted) {
        router.replace(`/dashboard/chat/${threadId}`);
      }
      return accepted;
    }

    if (freshChat && threadId !== undefined) {
      router.replace(`/dashboard/chat/${threadId}`);
    }
    return true;
  }

  const hasMessages = (messages?.length ?? 0) > 0;
  const waiting = busy && (messages?.at(-1)?.content ?? "") === "";
  const visibleMessages = waiting ? messages?.slice(0, -1) : messages;

  return (
    <div data-dashboard-shell className="flex flex-1 flex-col px-4 sm:px-6">
      <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col pt-6 md:pt-8">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[11px] font-medium tracking-wider text-muted-foreground uppercase">
              Ask
            </p>
            <h1
              id="chat-heading"
              className="mt-0.5 truncate text-2xl font-semibold tracking-tight"
            >
              {title ?? "Chat"}
            </h1>
            <p className="mt-0.5 text-sm text-muted-foreground">
              Ask anything. I keep what you learn in your knowledge base and knowledge graph.
            </p>
          </div>
          <KnowledgeSheet />
        </div>

        <section aria-labelledby="chat-heading" className="mt-6 flex flex-1 flex-col">
          <div className="flex flex-1 flex-col">
            {messages === null && !historyError && (
              <p className="text-sm text-muted-foreground">Loading saved chat…</p>
            )}

            {messages?.length === 0 && !busy && (
              <div className="flex flex-wrap gap-2">
                {SUGGESTIONS.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    disabled={busy}
                    onClick={() => void send(prompt, [])}
                    className="rounded-full border border-border bg-card px-3.5 py-1.5 text-xs text-foreground/85 shadow-[0_1px_2px_rgba(0,0,0,0.03)] transition-colors hover:border-brand/40 hover:bg-brand/[0.04] hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:opacity-50"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            )}

            <div
              role="log"
              aria-label="Chat messages"
              aria-busy={busy}
              className={hasMessages ? "space-y-4 pb-4" : undefined}
            >
              {visibleMessages && <MessageList messages={visibleMessages} streaming={busy} />}
            </div>

            <p
              role="status"
              className={waiting ? "py-2 font-marker text-sm text-muted-foreground" : "sr-only"}
            >
              {waiting ? "Thinking…" : ""}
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
                      {missing ? (
                        <Button type="button" size="xs" variant="outline" asChild>
                          <Link href="/dashboard/chat">New chat</Link>
                        </Button>
                      ) : (
                        <Button type="button" size="xs" variant="outline" onClick={reloadHistory}>
                          Retry
                        </Button>
                      )}
                    </AlertAction>
                  </Alert>
                )}
                <ChatComposer
                  onSubmit={send}
                  busy={busy}
                  disabled={messages === null}
                  placeholder="Ask anything…"
                />
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
