import type { Message } from "@/components/chat";

export type ChatThread = {
  id: number;
  title: string;
  created_at: string;
  updated_at: string;
};

export type ChatDetail = ChatThread & { messages: Message[] };

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";

export const CHATS_CHANGED_EVENT = "chats-changed";

export function notifyChatsChanged() {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(CHATS_CHANGED_EVENT));
  }
}

export function fallbackChatTitle(text: string): string {
  return text.replace(/\s+/g, " ").trim().slice(0, 60).trim() || "New chat";
}

export class ChatRequestError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const authHeaders = (token: string) => ({ Authorization: `Bearer ${token}` });

export async function listChats(token: string, signal?: AbortSignal): Promise<ChatThread[]> {
  const res = await fetch(`${API_URL}/api/chats`, {
    headers: authHeaders(token),
    cache: "no-store",
    signal,
  });
  if (!res.ok) throw new ChatRequestError(res.status, `Could not load chats (${res.status})`);
  const data = (await res.json()) as { chats: ChatThread[] };
  return data.chats;
}

export async function createChat(token: string): Promise<ChatThread> {
  const res = await fetch(`${API_URL}/api/chats`, {
    method: "POST",
    headers: { ...authHeaders(token), "Content-Type": "application/json" },
    body: "{}",
    cache: "no-store",
  });
  if (!res.ok) throw new ChatRequestError(res.status, `Could not create chat (${res.status})`);
  return (await res.json()) as ChatThread;
}

export async function getChat(
  token: string,
  id: number,
  signal?: AbortSignal,
): Promise<ChatDetail> {
  const res = await fetch(`${API_URL}/api/chats/${id}`, {
    headers: authHeaders(token),
    cache: "no-store",
    signal,
  });
  if (!res.ok) throw new ChatRequestError(res.status, `Could not load chat (${res.status})`);
  return (await res.json()) as ChatDetail;
}

export async function renameChat(token: string, id: number, title: string): Promise<ChatThread> {
  const res = await fetch(`${API_URL}/api/chats/${id}`, {
    method: "PATCH",
    headers: { ...authHeaders(token), "Content-Type": "application/json" },
    body: JSON.stringify({ title }),
    cache: "no-store",
  });
  if (!res.ok) throw new ChatRequestError(res.status, `Could not rename chat (${res.status})`);
  return (await res.json()) as ChatThread;
}

export async function deleteChat(token: string, id: number): Promise<void> {
  const res = await fetch(`${API_URL}/api/chats/${id}`, {
    method: "DELETE",
    headers: authHeaders(token),
    cache: "no-store",
  });
  if (!res.ok) throw new ChatRequestError(res.status, `Could not delete chat (${res.status})`);
}
