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

export async function loadProjectNote(token: string, projectId: string): Promise<Block[]> {
  return blocksFrom(await fetch(noteUrl(projectId), { headers: auth(token) }), "load");
}

export async function saveProjectNote(
  token: string,
  projectId: string,
  blocks: Block[],
): Promise<Block[]> {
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
