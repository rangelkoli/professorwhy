import type { Block } from "@blocknote/core";

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";

const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

const noteUrl = (projectId: string) => `${API_URL}/api/projects/${projectId}/note`;

async function blocksFrom(res: Response, action: string): Promise<Block[]> {
  if (!res.ok) throw new Error(`Could not ${action} notes (${res.status})`);
  const data: unknown = await res.json();
  const blocks = (data as { blocks?: unknown } | null)?.blocks;
  if (!Array.isArray(blocks)) throw new Error("The notes response had no blocks");
  return blocks as Block[];
}

const pendingSaves = new Map<string, Promise<unknown>>();

export async function loadProjectNote(token: string, projectId: string): Promise<Block[]> {
  await pendingSaves.get(projectId);
  return blocksFrom(await fetch(noteUrl(projectId), { headers: auth(token) }), "load");
}

export async function generateProjectNote(
  token: string,
  projectId: string,
  topicId: string,
): Promise<Block[]> {
  await pendingSaves.get(projectId);
  const res = await fetch(`${noteUrl(projectId)}/auto`, {
    method: "POST",
    headers: { ...auth(token), "Content-Type": "application/json" },
    body: JSON.stringify({ topic_id: topicId }),
  });
  return blocksFrom(res, "generate");
}

export function saveProjectNote(
  token: string,
  projectId: string,
  blocks: Block[],
): Promise<Block[]> {
  const run = Promise.resolve(pendingSaves.get(projectId)).then(() =>
    putProjectNote(token, projectId, blocks),
  );
  const settled = run.catch(() => undefined);
  pendingSaves.set(projectId, settled);
  void settled.then(() => {
    if (pendingSaves.get(projectId) === settled) pendingSaves.delete(projectId);
  });
  return run;
}

async function putProjectNote(token: string, projectId: string, blocks: Block[]): Promise<Block[]> {
  const body = JSON.stringify({ blocks });
  const res = await fetch(noteUrl(projectId), {
    method: "PUT",
    headers: { ...auth(token), "Content-Type": "application/json" },
    body,
    // ponytail: browsers reject keepalive bodies over 64KB, so long notes save without it
    keepalive: new Blob([body]).size < 60_000,
  });
  return blocksFrom(res, "save");
}

export const SUGGEST_PREFIX_MAX = 2000;
export const SUGGEST_CONTEXT_MAX = 1500;

export type NoteContext = { prefix: string; before: string; after: string };

type NoteBlock = { id: string; content?: unknown };

export function blockText(block: NoteBlock): string {
  const content: unknown = (block as { content?: unknown }).content;
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .map((item: { type?: string; text?: string; content?: unknown }) => {
      if (item?.type === "text") return item.text ?? "";
      if (item?.type === "link" && Array.isArray(item.content)) {
        return item.content
          .map((inner: { text?: string }) => (typeof inner?.text === "string" ? inner.text : ""))
          .join("");
      }
      return "";
    })
    .join("");
}

const tail = (text: string, max: number) => (text.length > max ? text.slice(text.length - max) : text);
const head = (text: string, max: number) => (text.length > max ? text.slice(0, max) : text);

export function extractNoteContext(
  blocks: NoteBlock[],
  blockId: string,
  cursorOffset: number,
): NoteContext | null {
  const index = blocks.findIndex((block) => block.id === blockId);
  if (index < 0) return null;
  const text = blockText(blocks[index]);
  const offset = Math.max(0, Math.min(cursorOffset, text.length));
  return {
    prefix: tail(text.slice(0, offset), SUGGEST_PREFIX_MAX),
    before: tail(
      blocks
        .slice(0, index)
        .map(blockText)
        .filter(Boolean)
        .join("\n"),
      SUGGEST_CONTEXT_MAX,
    ),
    after: head(
      blocks
        .slice(index + 1)
        .map(blockText)
        .filter(Boolean)
        .join("\n"),
      SUGGEST_CONTEXT_MAX,
    ),
  };
}

export function normalizeSuggestion(raw: unknown, prefix: string): string {
  if (typeof raw !== "string") return "";
  let text = raw.split(/\r?\n/, 1)[0].trimEnd();
  if (prefix && text.startsWith(prefix)) text = text.slice(prefix.length);
  return text.trimEnd();
}

export async function suggestNote(
  token: string,
  projectId: string,
  body: NoteContext,
  signal?: AbortSignal,
): Promise<string> {
  try {
    const res = await fetch(`${noteUrl(projectId)}/suggest`, {
      method: "POST",
      headers: { ...auth(token), "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal,
    });
    if (!res.ok) return "";
    const data: unknown = await res.json();
    const suggestion = (data as { suggestion?: unknown } | null)?.suggestion;
    return typeof suggestion === "string" ? suggestion : "";
  } catch {
    return "";
  }
}
