"use client";

import type { Block } from "@blocknote/core";
import { useAuth } from "@clerk/nextjs";
import { BlockNoteView } from "@blocknote/mantine";
import "@blocknote/mantine/style.css";
import { useCreateBlockNote } from "@blocknote/react";
import { useCallback, useEffect, useRef } from "react";

import { saveProjectNote } from "@/lib/notes";

export type SaveStatus = "saved" | "saving" | "error";

export default function ProjectNoteEditor({
  projectId,
  blocks,
  retry,
  onStatus,
}: {
  projectId: string;
  blocks: Block[];
  retry: number;
  onStatus: (status: SaveStatus) => void;
}) {
  const editor = useCreateBlockNote({ initialContent: blocks.length ? blocks : undefined });
  const latest = useRef(blocks);
  const dirty = useRef(false);
  const saving = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const alive = useRef(true);
  const status = useRef(onStatus);
  const { getToken } = useAuth();
  const tokenFor = useRef(getToken);

  useEffect(() => {
    status.current = onStatus;
    tokenFor.current = getToken;
  }, [onStatus, getToken]);

  const flush = useCallback(async () => {
    if (timer.current) {
      clearTimeout(timer.current);
      timer.current = null;
    }
    if (saving.current || !dirty.current) return;
    saving.current = true;
    try {
      while (dirty.current) {
        dirty.current = false;
        status.current("saving");
        try {
          const token = await tokenFor.current();
          if (!token) throw new Error("Signed out");
          await saveProjectNote(token, projectId, latest.current);
        } catch {
          dirty.current = true;
          if (alive.current) status.current("error");
          return;
        }
      }
      if (alive.current) status.current("saved");
    } finally {
      saving.current = false;
    }
  }, [projectId]);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      void flush();
    };
  }, [flush]);

  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === "hidden") void flush();
    };
    window.addEventListener("pagehide", onHide);
    document.addEventListener("visibilitychange", onHide);
    return () => {
      window.removeEventListener("pagehide", onHide);
      document.removeEventListener("visibilitychange", onHide);
    };
  }, [flush]);

  const retried = useRef(retry);
  useEffect(() => {
    if (retried.current === retry) return;
    retried.current = retry;
    void flush();
  }, [retry, flush]);

  function changed() {
    latest.current = editor.document;
    dirty.current = true;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void flush(), 700);
  }

  return <BlockNoteView editor={editor} theme="light" onChange={changed} />;
}
