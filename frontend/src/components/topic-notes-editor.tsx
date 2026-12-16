"use client";

import type { Block } from "@blocknote/core";
import { BlockNoteView } from "@blocknote/mantine";
import "@blocknote/mantine/style.css";
import { useCreateBlockNote } from "@blocknote/react";
import { useCallback, useEffect, useRef } from "react";

import { saveNote } from "@/lib/notes";

export type SaveStatus = "saved" | "saving" | "error";

export default function TopicNotesEditor({
  token,
  projectId,
  topicId,
  blocks,
  retry,
  onStatus,
}: {
  token: string;
  projectId: string;
  topicId: string;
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

  useEffect(() => {
    status.current = onStatus;
  }, [onStatus]);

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
          await saveNote(token, projectId, topicId, latest.current);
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
  }, [token, projectId, topicId]);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      void flush();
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
