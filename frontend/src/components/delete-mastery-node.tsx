"use client";

import { useAuth } from "@clerk/nextjs";
import { Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";

export function DeleteMasteryNode({ nodeId, title }: { nodeId: string; title: string }) {
  const { getToken } = useAuth();
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  async function remove() {
    if (
      !window.confirm(`Remove "${title}" from your mastery map? Links from topics that build on it are removed too.`)
    )
      return;
    setBusy(true);
    try {
      const token = await getToken();
      if (!token) throw new Error("Sign in to update your mastery map");
      const res = await fetch(`${API_URL}/api/mastery/nodes/${nodeId}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok && res.status !== 404) {
        throw new Error(`Could not remove topic (${res.status})`);
      }
      router.refresh();
    } catch (err) {
      window.alert(err instanceof Error ? err.message : "Could not remove topic");
      setBusy(false);
    }
  }

  return (
    <button
      type="button"
      onClick={() => void remove()}
      disabled={busy}
      aria-label={`Remove ${title} from mastery map`}
      title="Remove from mastery map"
      className="absolute top-1 right-1 inline-flex size-7 items-center justify-center rounded-md text-muted-foreground opacity-0 transition hover:bg-destructive/10 hover:text-destructive focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none group-hover:opacity-100 disabled:opacity-50 [@media(hover:none)]:opacity-100"
    >
      <Trash2 className="size-3.5" />
    </button>
  );
}
