"use client";

import { useAuth } from "@clerk/nextjs";
import { useCallback, useEffect, useState } from "react";

type Message = { role: "user" | "assistant"; content: string };
type ChatHistory = { messages: Message[] };

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";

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
  const [reload, setReload] = useState(0);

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

  async function send(e: React.FormEvent) {
    e.preventDefault();
    const content = input.trim();
    if (!content || busy || messages === null) return;

    setBusy(true);
    setSendError(null);

    try {
      const res = await request({
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content }),
      });
      if (res.status === 502) {
        setInput("");
        throw new Error("Your message was saved, but no reply was generated.");
      }
      if (!res.ok)
        throw new Error(
          `Could not complete chat (${res.status}). Check your history before resending.`,
        );
      const data: ChatHistory = await res.json();
      setMessages(data.messages);
      setInput("");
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
                ? "ml-auto max-w-[85%] rounded-lg bg-primary px-4 py-2 text-sm whitespace-pre-wrap text-primary-foreground"
                : "max-w-[85%] text-sm whitespace-pre-wrap"
            }
          >
            {m.content}
          </div>
        ))}
        {busy && <p className="text-sm text-muted-foreground">Thinking…</p>}
      </div>

      {sendError && (
        <p role="alert" className="text-sm text-destructive">
          {sendError}
        </p>
      )}
      {historyError && (
        <div className="flex items-center gap-3">
          <p role="alert" className="text-sm text-destructive">
            {historyError}
          </p>
          <button
            type="button"
            onClick={reloadHistory}
            className="text-sm underline"
          >
            Retry
          </button>
        </div>
      )}

      <form onSubmit={send} className="flex gap-2">
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Message…"
          aria-label="Message"
          disabled={busy || messages === null}
          className="flex-1 rounded-lg border border-border bg-transparent px-3 py-2 text-sm outline-none focus:border-ring"
        />
        <button
          type="submit"
          disabled={busy || messages === null || !input.trim()}
          className="rounded-lg bg-primary px-4 py-2 text-sm text-primary-foreground disabled:opacity-40"
        >
          Send
        </button>
      </form>
    </div>
  );
}
