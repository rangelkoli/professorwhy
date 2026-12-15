"use client";

import { useAuth } from "@clerk/nextjs";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { ChatComposer, type Attachment } from "@/components/chat-composer";
import { Alert, AlertTitle } from "@/components/ui/alert";

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";

export function ProjectChat({
  onAsk,
  askingAbout,
}: {
  onAsk?: (question: string) => void;
  askingAbout?: string | null;
} = {}) {
  const { getToken } = useAuth();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send(content: string, attachments: Attachment[]) {
    // With a part picked the question is about the lesson, so it stays on the board instead of the chat.
    // ponytail: attachments go only to the chat; the ask endpoint takes words.
    if (onAsk && askingAbout) {
      onAsk(content);
      return true;
    }

    setBusy(true);
    setError(null);

    try {
      const token = await getToken();
      if (!token) {
        setError("Sign in to chat");
        return false;
      }
      const res = await fetch(`${API_URL}/api/chat`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ content, attachments }),
      });
      if (res.ok || res.status === 502) {
        router.push("/dashboard");
        return true;
      }
      setError(`Could not send message (${res.status}).`);
      return false;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Request failed");
      return false;
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      data-slot="board-dock"
      className="pointer-events-none absolute inset-x-0 bottom-0 z-20 flex justify-center px-4 pb-4 md:pb-6"
    >
      <div className="pointer-events-auto flex w-full max-w-2xl flex-col gap-2">
        {error && (
          <Alert variant="destructive">
            <AlertTitle>{error}</AlertTitle>
          </Alert>
        )}
        <p role="status" className={busy ? "px-3 font-marker text-sm text-muted-foreground" : "sr-only"}>
          {busy ? "Thinking…" : ""}
        </p>
        <div className="flex flex-col [&:has([data-slot=composer-bar]:not(:empty))_form]:rounded-t-none [&:has([data-slot=composer-bar]:not(:empty))_form]:border-t-0">
          <div data-slot="composer-bar" className="flex w-full" />
          <ChatComposer
            onSubmit={send}
            busy={busy}
            placeholder={askingAbout ? "Ask about this part…" : "Ask about any topic"}
          />
        </div>
      </div>
    </div>
  );
}
