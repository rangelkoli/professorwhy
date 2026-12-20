"use client";

import {
  createExtension,
  type Block,
  type ExtensionOptions,
} from "@blocknote/core";
import { useAuth } from "@clerk/nextjs";
import { BlockNoteView } from "@blocknote/mantine";
import "@blocknote/mantine/style.css";
import { useCreateBlockNote } from "@blocknote/react";
import { Plugin, PluginKey, TextSelection } from "prosemirror-state";
import { Decoration, DecorationSet, type EditorView } from "prosemirror-view";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import {
  blockText,
  extractNoteContext,
  normalizeSuggestion,
  saveProjectNote,
  suggestNote,
} from "@/lib/notes";

const SUGGEST_DELAY_MS = 600;
const SUGGEST_BLOCK_TYPES = new Set([
  "paragraph",
  "heading",
  "bulletListItem",
  "numberedListItem",
  "checkListItem",
]);

type Ghost = { text: string; pos: number; prefix: string };
const EMPTY_GHOST: Ghost = { text: "", pos: 0, prefix: "" };
const GHOST_KEY = "noteSuggest:ghost";
const ghostPluginKey = new PluginKey<Ghost>(GHOST_KEY);

function createNoteSuggestExtension(
  projectId: string,
  getToken: () => Promise<string | null>,
) {
  return createExtension(({ editor }: ExtensionOptions<undefined>) => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    let inflight: AbortController | null = null;
    let activeView: EditorView | null = null;

    const cancel = () => {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      if (inflight) {
        inflight.abort();
        inflight = null;
      }
    };

    const request = async (view: EditorView) => {
      if (view.isDestroyed || view.composing) return;
      const sel = view.state.selection;
      if (!(sel instanceof TextSelection) || !sel.empty) return;
      const { $from } = sel;
      if (!$from.parent.isTextblock) return;
      let blockId: string | undefined;
      for (let depth = $from.depth; depth > 0; depth--) {
        const id = $from.node(depth).attrs.id;
        if (typeof id === "string" && id) {
          blockId = id;
          break;
        }
      }
      if (!blockId) return;
      const block = editor.getBlock(blockId);
      if (!block || !SUGGEST_BLOCK_TYPES.has(block.type)) return;
      if (document.getElementById("bn-suggestion-menu")) return;
      if (blockText(block).startsWith("/")) return;
      const context = extractNoteContext(editor.document, blockId, $from.parentOffset);
      if (!context || !context.prefix) return;

      const pos = $from.pos;
      const token = await getToken();
      if (!token) return;
      if (view.isDestroyed) return;
      const still = view.state.selection;
      if (!(still instanceof TextSelection) || !still.empty || still.$from.pos !== pos) return;

      const controller = new AbortController();
      inflight = controller;
      const raw = await suggestNote(token, projectId, context, controller.signal);
      if (inflight !== controller) return;
      inflight = null;
      if (view.isDestroyed) return;
      const current = view.state.selection;
      if (!(current instanceof TextSelection) || !current.empty || current.$from.pos !== pos) {
        return;
      }
      const nowContext = extractNoteContext(editor.document, blockId, current.$from.parentOffset);
      if (!nowContext || nowContext.prefix !== context.prefix) return;
      const text = normalizeSuggestion(raw, context.prefix);
      if (!text) return;
      view.dispatch(
        view.state.tr.setMeta(ghostPluginKey, { text, pos, prefix: context.prefix } satisfies Ghost),
      );
    };

    const schedule = (view: EditorView) => {
      cancel();
      timer = setTimeout(() => {
        timer = null;
        void request(view);
      }, SUGGEST_DELAY_MS);
    };

    const plugin = new Plugin<Ghost>({
      key: ghostPluginKey,
      state: {
        init: () => EMPTY_GHOST,
        apply(tr, prev) {
          const meta = tr.getMeta(ghostPluginKey) as Ghost | undefined;
          if (meta) return meta;
          if (tr.docChanged || tr.selectionSet) return EMPTY_GHOST;
          return prev;
        },
      },
      props: {
        decorations(state) {
          const ghost = ghostPluginKey.getState(state);
          if (!ghost?.text) return null;
          const widget = Decoration.widget(
            ghost.pos,
            () => {
              const span = document.createElement("span");
              span.textContent = ghost.text;
              span.setAttribute("aria-hidden", "true");
              span.dataset.noteGhost = "true";
              span.style.opacity = "0.45";
              span.style.pointerEvents = "none";
              span.style.userSelect = "none";
              span.style.whiteSpace = "pre";
              return span;
            },
            { side: 1, ignoreSelection: true, key: `${ghost.pos}:${ghost.text}` },
          );
          return DecorationSet.create(state.doc, [widget]);
        },
      },
      view(view) {
        activeView = view;
        return {
          update(next, prev) {
            if (next.state.doc.eq(prev.doc) && next.state.selection.eq(prev.selection)) return;
            schedule(next);
          },
          destroy() {
            cancel();
            activeView = null;
          },
        };
      },
    });

    return {
      key: "noteSuggest",
      prosemirrorPlugins: [plugin],
      mount({ dom }: { dom: HTMLElement }) {
        const onKeyDown = (event: KeyboardEvent) => {
          const view = activeView;
          if (!view || view.isDestroyed) return;
          const ghost = ghostPluginKey.getState(view.state);
          if (!ghost?.text) return;
          const composing = event.isComposing || event.keyCode === 229;
          if (
            event.key === "Tab" &&
            !composing &&
            !event.shiftKey &&
            !event.ctrlKey &&
            !event.metaKey &&
            !event.altKey
          ) {
            const sel = view.state.selection;
            if (!(sel instanceof TextSelection) || !sel.empty || sel.$from.pos !== ghost.pos) return;
            event.preventDefault();
            event.stopPropagation();
            const tr = view.state.tr.insertText(ghost.text, ghost.pos);
            tr.setSelection(TextSelection.create(tr.doc, ghost.pos + ghost.text.length));
            view.dispatch(tr.scrollIntoView());
          } else if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            event.stopImmediatePropagation();
            view.dispatch(view.state.tr.setMeta(ghostPluginKey, EMPTY_GHOST));
          }
        };
        dom.addEventListener("keydown", onKeyDown, true);
        return () => dom.removeEventListener("keydown", onKeyDown, true);
      },
    };
  })();
}

function useDarkTheme() {
  const [dark, setDark] = useState(false);
  useEffect(() => {
    const root = document.documentElement;
    const sync = () => setDark(root.classList.contains("dark"));
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(root, { attributes: true, attributeFilter: ["class"] });
    return () => observer.disconnect();
  }, []);
  return dark;
}

export type SaveStatus = "saved" | "saving" | "error";

export default function ProjectNoteEditor({
  projectId,
  blocks,
  revision = 0,
  retry,
  editable = true,
  onStatus,
  onRegisterFlush,
}: {
  projectId: string;
  blocks: Block[];
  revision?: number;
  retry: number;
  editable?: boolean;
  onStatus: (status: SaveStatus) => void;
  onRegisterFlush?: (flush: (() => Promise<boolean>) | null) => void;
}) {
  const { getToken } = useAuth();
  const tokenFor = useRef(getToken);
  const extensions = useMemo(
    () => [createNoteSuggestExtension(projectId, getToken)],
    [projectId, getToken],
  );
  const editor = useCreateBlockNote({
    initialContent: blocks.length ? blocks : undefined,
    extensions,
  });
  const latest = useRef(blocks);
  const dirty = useRef(false);
  const saving = useRef<Promise<boolean> | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const alive = useRef(true);
  const status = useRef(onStatus);
  const seenRevision = useRef(revision);

  useEffect(() => {
    status.current = onStatus;
    tokenFor.current = getToken;
  }, [onStatus, getToken]);

  const flush = useCallback(() => {
    if (timer.current) {
      clearTimeout(timer.current);
      timer.current = null;
    }
    if (saving.current) return saving.current;
    if (!dirty.current) return Promise.resolve(true);
    const run = (async () => {
      try {
        while (dirty.current) {
          dirty.current = false;
          const savingRevision = seenRevision.current;
          status.current("saving");
          try {
            const token = await tokenFor.current();
            if (!token) throw new Error("Signed out");
            await saveProjectNote(token, projectId, latest.current);
          } catch {
            if (seenRevision.current !== savingRevision) continue;
            dirty.current = true;
            if (alive.current) status.current("error");
            return false;
          }
        }
        if (alive.current) status.current("saved");
        return true;
      } finally {
        saving.current = null;
      }
    })();
    saving.current = run;
    return run;
  }, [projectId]);

  useEffect(() => {
    onRegisterFlush?.(flush);
    return () => onRegisterFlush?.(null);
  }, [flush, onRegisterFlush]);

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

  useEffect(() => {
    if (seenRevision.current === revision) return;
    seenRevision.current = revision;
    if (timer.current) {
      clearTimeout(timer.current);
      timer.current = null;
    }
    editor.replaceBlocks(editor.document, blocks);
    latest.current = editor.document;
    dirty.current = false;
  }, [editor, blocks, revision]);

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

  const dark = useDarkTheme();
  return (
    <BlockNoteView
      editor={editor}
      editable={editable}
      theme={dark ? "dark" : "light"}
      onChange={changed}
    />
  );
}
