import type { Block } from "@blocknote/core";

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";

const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

const noteUrl = (projectId: string, topicId: string) =>
  `${API_URL}/api/projects/${projectId}/notes/${encodeURIComponent(topicId)}`;

async function blocksFrom(res: Response, action: string): Promise<Block[]> {
  if (!res.ok) throw new Error(`Could not ${action} notes (${res.status})`);
  const data: unknown = await res.json();
  const blocks = (data as { blocks?: unknown } | null)?.blocks;
  if (!Array.isArray(blocks)) throw new Error("The notes response had no blocks");
  return blocks as Block[];
}

export async function loadNote(token: string, projectId: string, topicId: string): Promise<Block[]> {
  return blocksFrom(await fetch(noteUrl(projectId, topicId), { headers: auth(token) }), "load");
}

export async function saveNote(
  token: string,
  projectId: string,
  topicId: string,
  blocks: Block[],
): Promise<Block[]> {
  const res = await fetch(noteUrl(projectId, topicId), {
    method: "PUT",
    headers: { ...auth(token), "Content-Type": "application/json" },
    body: JSON.stringify({ blocks }),
  });
  return blocksFrom(res, "save");
}
