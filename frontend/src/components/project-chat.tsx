"use client";

import { useAuth } from "@clerk/nextjs";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { ChatComposer, type Attachment } from "@/components/chat-composer";
import { Alert, AlertTitle } from "@/components/ui/alert";

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";

export function ProjectChat() {
  const { getToken } = useAuth();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send(content: string, attachments: Attachment[]) {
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
        <ChatComposer onSubmit={send} busy={busy} placeholder="Ask about any topic" />
      </div>
    </div>
  );
}
