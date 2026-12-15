"use client";

import { useAuth } from "@clerk/nextjs";
import { FileText } from "lucide-react";
import { useCallback, useEffect, useState } from "react";

import { ChatComposer, type Attachment } from "@/components/chat-composer";
import { Alert, AlertAction, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";

type Message = {
  role: "user" | "assistant";
  content: string;
  attachments?: Attachment[];
};
type ChatHistory = { messages: Message[] };

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : "Request failed";
}

export function Chat() {
  const { getToken } = useAuth();
  const [messages, setMessages] = useState<Message[] | null>(null);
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

  async function send(content: string, attachments: Attachment[]) {
    setBusy(true);
    setSendError(null);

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
  );
}
