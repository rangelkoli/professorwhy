"use client";

import { useAuth } from "@clerk/nextjs";
import { BookOpen, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";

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

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";

type KnowledgeEntry = {
  id: number;
  kind: "fact" | "concept" | "note" | "topic";
  text: string;
  summary: string;
  source_type: string;
  source_id: string;
  source_label: string;
  created_at: string;
};

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : "Request failed";
}

export function KnowledgeSheet() {
  const { getToken } = useAuth();
  const [open, setOpen] = useState(false);
  const [entries, setEntries] = useState<KnowledgeEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<Set<number>>(new Set());
  const [reload, setReload] = useState(0);

  const request = useCallback(
    async (path: string, init: RequestInit = {}) => {
      const token = await getToken();
      if (!token) throw new Error("Sign in to view knowledge");
      return fetch(`${API_URL}${path}`, {
        ...init,
        cache: "no-store",
        headers: { ...init.headers, Authorization: `Bearer ${token}` },
      });
    },
    [getToken],
  );

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await request("/api/knowledge");
        if (!res.ok) throw new Error(`Could not load knowledge (${res.status})`);
        const data: { entries: KnowledgeEntry[] } = await res.json();
        if (!cancelled) {
          setEntries(data.entries);
          setError(null);
        }
      } catch (err) {
        if (!cancelled) setError(errorMessage(err));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, reload, request]);

  async function remove(id: number) {
    if (!window.confirm("Delete this entry?")) return;
    setDeleting((current) => new Set(current).add(id));
    setError(null);
    try {
      const res = await request(`/api/knowledge/${id}`, { method: "DELETE" });
      if (!res.ok && res.status !== 404) {
        throw new Error(`Could not delete entry (${res.status})`);
      }
      setEntries((current) => (current ?? []).filter((entry) => entry.id !== id));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setDeleting((current) => {
        const next = new Set(current);
        next.delete(id);
        return next;
      });
    }
  }

  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) {
          setEntries(null);
          setError(null);
        }
      }}
    >
      <SheetTrigger asChild>
        <Button type="button" variant="outline" size="sm">
          <BookOpen />
          Knowledge
        </Button>
      </SheetTrigger>
      <SheetContent side="right" className="w-full sm:max-w-sm">
        <SheetHeader>
          <SheetTitle>Knowledge</SheetTitle>
          <SheetDescription>
            Facts, concepts, notes and topics learned on the site. The assistant reads this on
            every turn. Delete any you want gone.
          </SheetDescription>
        </SheetHeader>
        <div className="flex-1 overflow-y-auto px-4 pb-4">
          {error && (
            <Alert variant="destructive" className="mb-3">
              <AlertTitle>{error}</AlertTitle>
              <AlertAction>
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  onClick={() => {
                    setError(null);
                    setReload((value) => value + 1);
                  }}
                >
                  Retry
                </Button>
              </AlertAction>
            </Alert>
          )}
          {entries === null && !error && (
            <p className="text-sm text-muted-foreground">Loading knowledge…</p>
          )}
          {entries?.length === 0 && (
            <p className="text-sm text-muted-foreground">
              No knowledge yet. It builds up as you chat and learn.
            </p>
          )}
          <ul className="space-y-2">
            {entries?.map((entry) => (
              <li
                key={entry.id}
                className="flex items-start gap-2 rounded-lg border border-border bg-card px-3 py-2 text-sm"
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <span className="inline-block rounded-md bg-muted px-1.5 py-0.5 text-[10px] font-medium tracking-wide text-muted-foreground uppercase">
                    {entry.kind}
                  </span>
                  <p className="wrap-anywhere">{entry.text}</p>
                  {entry.summary && (
                    <p className="wrap-anywhere text-xs text-muted-foreground">{entry.summary}</p>
                  )}
                  {entry.source_label && (
                    <p className="text-[11px] text-muted-foreground">
                      From {entry.source_label}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => void remove(entry.id)}
                  disabled={deleting.has(entry.id)}
                  aria-label={`Delete knowledge: ${entry.text}`}
                  title="Delete knowledge"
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
  );
}
