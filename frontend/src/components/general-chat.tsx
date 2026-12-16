"use client";

import { useAuth } from "@clerk/nextjs";
import { Brain, Trash2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

import { ChatComposer, type Attachment } from "@/components/chat-composer";
import { preloadChatChunks, MessageList, type Message } from "@/components/chat";
import { Alert, AlertAction, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { streamEvents, StreamHttpError } from "@/lib/lessons";

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";

const SUGGESTIONS = [
  "Why is the sky blue?",
  "Explain how DNS works",
  "Help me plan what to learn next",
];

type Memory = { id: number; fact: string };

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : "Request failed";
}

export function GeneralChat() {
  const { getToken } = useAuth();
  const [messages, setMessages] = useState<Message[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [sendError, setSendError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const [memories, setMemories] = useState<Memory[] | null>(null);
  const [memoryOpen, setMemoryOpen] = useState(false);
  const [memoryError, setMemoryError] = useState<string | null>(null);
  const [forgetting, setForgetting] = useState<Set<number>>(new Set());
  const endRef = useRef<HTMLDivElement>(null);
  const stickRef = useRef(true);
  const streamAbortRef = useRef<AbortController | null>(null);

  const request = useCallback(
    async (path: string, init: RequestInit = {}) => {
      const token = await getToken();
      if (!token) throw new Error("Sign in to chat");
      return fetch(`${API_URL}${path}`, {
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
        const res = await request("/api/general-chat", { signal: controller.signal });
        if (!res.ok) throw new Error(`Could not load saved chat (${res.status})`);
        const data: { messages: Message[] } = await res.json();
        await chunksReady();
        if (!controller.signal.aborted) setMessages(data.messages);
      } catch (err) {
        if (!controller.signal.aborted) setHistoryError(errorMessage(err));
      }
    }

    void load();
    return () => controller.abort();
  }, [request, reload]);

  useEffect(() => {
    const controller = new AbortController();

    async function load() {
      try {
        const res = await request("/api/memories", { signal: controller.signal });
        if (!res.ok) throw new Error(`Could not load memory (${res.status})`);
        const data: { memories: Memory[] } = await res.json();
        if (!controller.signal.aborted) {
          setMemories(data.memories);
          setMemoryError(null);
        }
      } catch (err) {
        if (!controller.signal.aborted) setMemoryError(errorMessage(err));
      }
    }

    void load();
    return () => controller.abort();
  }, [request]);

  const loadMemories = useCallback(async () => {
    try {
      const res = await request("/api/memories");
      if (!res.ok) throw new Error(`Could not load memory (${res.status})`);
      const data: { memories: Memory[] } = await res.json();
      setMemories(data.memories);
      setMemoryError(null);
    } catch (err) {
      setMemoryError(errorMessage(err));
    }
  }, [request]);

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
    setHistoryError(null);
    setMessages(null);
    setReload((value) => value + 1);
  }

  async function forget(id: number) {
    if (!window.confirm("Delete this memory?")) return;
    setForgetting((current) => new Set(current).add(id));
    setMemoryError(null);
    try {
      const res = await request(`/api/memories/${id}`, { method: "DELETE" });
      if (!res.ok && res.status !== 404) {
        throw new Error(`Could not delete memory (${res.status})`);
      }
      setMemories((current) => (current ?? []).filter((memory) => memory.id !== id));
    } catch (err) {
      setMemoryError(errorMessage(err));
    } finally {
      setForgetting((current) => {
        const next = new Set(current);
        next.delete(id);
        return next;
      });
    }
  }

  async function send(content: string, attachments: Attachment[]) {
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

    try {
      const token = await getToken();
      if (!token) throw new Error("Sign in to chat");
      const events = streamEvents(
        token,
        "/api/general-chat",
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
    if (failed) {
      setSendError(
        accepted ? "Your message was saved, but no reply was generated." : errorText,
      );
      void loadMemories();
      reloadHistory();
      return accepted;
    }
    void loadMemories();
    return true;
  }

  const hasMessages = (messages?.length ?? 0) > 0;
  const waiting = busy && (messages?.at(-1)?.content ?? "") === "";
  const visibleMessages = waiting ? messages?.slice(0, -1) : messages;

  return (
    <div data-dashboard-shell className="flex flex-1 flex-col px-4 sm:px-6">
      <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col pt-6 md:pt-8">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-[11px] font-medium tracking-wider text-muted-foreground uppercase">
              Ask
            </p>
            <h1 id="chat-heading" className="mt-0.5 text-2xl font-semibold tracking-tight">
              Chat
            </h1>
            <p className="mt-0.5 text-sm text-muted-foreground">
              Ask anything. I remember what matters and can add topics to your mastery map.
            </p>
          </div>
          <Sheet open={memoryOpen} onOpenChange={setMemoryOpen}>
            <SheetTrigger asChild>
              <Button type="button" variant="outline" size="sm">
                <Brain />
                Memory
              </Button>
            </SheetTrigger>
            <SheetContent side="right" className="w-full sm:max-w-sm">
              <SheetHeader>
                <SheetTitle>Memory</SheetTitle>
                <SheetDescription>
                  Facts the assistant reads on every turn. It can add or forget facts as you chat.
                  Delete any you want gone.
                </SheetDescription>
              </SheetHeader>
              <div className="flex-1 overflow-y-auto px-4 pb-4">
                {memories && (
                  <p className="mb-3 text-xs text-muted-foreground">
                    {memories.length} / 100 facts saved
                  </p>
                )}
                {memoryError && (
                  <Alert variant="destructive" className="mb-3">
                    <AlertTitle>{memoryError}</AlertTitle>
                    <AlertAction>
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        onClick={() => void loadMemories()}
                      >
                        Retry
                      </Button>
                    </AlertAction>
                  </Alert>
                )}
                {memories === null && !memoryError && (
                  <p className="text-sm text-muted-foreground">Loading memory…</p>
                )}
                {memories?.length === 0 && (
                  <p className="text-sm text-muted-foreground">
                    No memories yet. They build up as you chat.
                  </p>
                )}
                <ul className="space-y-2">
                  {memories?.map((memory) => (
                    <li
                      key={memory.id}
                      className="flex items-start gap-2 rounded-lg border border-border bg-card px-3 py-2 text-sm"
                    >
                      <span className="min-w-0 flex-1 wrap-anywhere">{memory.fact}</span>
                      <button
                        type="button"
                        onClick={() => void forget(memory.id)}
                        disabled={forgetting.has(memory.id)}
                        aria-label={`Delete memory: ${memory.fact}`}
                        title="Delete memory"
                        className="inline-flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:opacity-50"
                      >
                        <Trash2 className="size-3.5" />
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            </SheetContent>
          </Sheet>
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
                    className="rounded-full border border-border bg-card px-3.5 py-1.5 text-xs text-foreground/85 shadow-[0_1px_2px_rgba(0,0,0,0.03)] transition-colors hover:border-[#7251FA]/40 hover:bg-[#7251FA]/[0.04] hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:opacity-50"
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
                      <Button type="button" size="xs" variant="outline" onClick={reloadHistory}>
                        Retry
                      </Button>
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
