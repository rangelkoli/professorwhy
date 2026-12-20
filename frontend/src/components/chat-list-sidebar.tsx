"use client";

import { useAuth } from "@clerk/nextjs";
import { PanelLeftClose, PanelLeftOpen, Pencil, Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, useSyncExternalStore } from "react";

import { Alert, AlertAction, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  CHATS_CHANGED_EVENT,
  deleteChat,
  listChats,
  renameChat,
  type ChatThread,
} from "@/lib/chats";

const COOKIE = "chat_sidebar_state";

function readCollapsed() {
  const match = document.cookie
    .split("; ")
    .find((part) => part.startsWith(`${COOKIE}=`));
  return match?.slice(COOKIE.length + 1) === "false";
}

const collapsedListeners = new Set<() => void>();

function subscribeCollapsed(listener: () => void) {
  collapsedListeners.add(listener);
  return () => {
    collapsedListeners.delete(listener);
  };
}

function writeCollapsed(collapsed: boolean) {
  document.cookie = `${COOKIE}=${collapsed ? "false" : "true"}; path=/; max-age=${60 * 60 * 24 * 7}; SameSite=Lax`;
  for (const listener of collapsedListeners) listener();
}

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : "Request failed";
}

const iconButton =
  "flex size-7 shrink-0 items-center justify-center rounded-md text-sidebar-foreground/70 transition-colors hover:bg-sidebar-accent hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring focus-visible:outline-none";

export function ChatListSidebar({ onNavigate }: { onNavigate?: () => void }) {
  const { getToken } = useAuth();
  const pathname = usePathname();
  const router = useRouter();
  const collapsed = useSyncExternalStore(subscribeCollapsed, readCollapsed, () => false);
  const [chats, setChats] = useState<ChatThread[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    const controller = new AbortController();

    async function load() {
      try {
        const token = await getToken();
        if (!token) throw new Error("Sign in to view chats");
        const items = await listChats(token, controller.signal);
        if (!controller.signal.aborted) {
          setChats(items);
          setError(null);
        }
      } catch (err) {
        if (!controller.signal.aborted) setError(errorMessage(err));
      }
    }

    void load();
    const onChanged = () => setReload((value) => value + 1);
    window.addEventListener(CHATS_CHANGED_EVENT, onChanged);
    return () => {
      controller.abort();
      window.removeEventListener(CHATS_CHANGED_EVENT, onChanged);
    };
  }, [getToken, pathname, reload]);

  function toggle() {
    writeCollapsed(!collapsed);
  }

  function retry() {
    setError(null);
    setChats(null);
    setReload((value) => value + 1);
  }

  async function handleRename(chat: ChatThread) {
    const value = window.prompt("Rename chat", chat.title);
    if (value === null) return;
    const title = value.trim().slice(0, 120);
    if (!title) return;
    try {
      const token = await getToken();
      if (!token) throw new Error("Sign in to view chats");
      const updated = await renameChat(token, chat.id, title);
      setChats((current) =>
        (current ?? []).map((item) => (item.id === chat.id ? { ...item, ...updated } : item)),
      );
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  async function handleDelete(chat: ChatThread) {
    if (!window.confirm("Delete this chat?")) return;
    try {
      const token = await getToken();
      if (!token) throw new Error("Sign in to view chats");
      await deleteChat(token, chat.id);
      setChats((current) => (current ?? []).filter((item) => item.id !== chat.id));
      if (pathname === `/dashboard/chat/${chat.id}`) router.push("/dashboard/chat");
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  if (!onNavigate && collapsed) {
    return (
      <aside className="sticky top-0 flex h-svh w-12 shrink-0 flex-col items-center gap-1 border-r border-border bg-sidebar py-2">
        <button
          type="button"
          onClick={toggle}
          aria-label="Expand chats sidebar"
          title="Expand chats"
          className={iconButton}
        >
          <PanelLeftOpen className="size-4" />
        </button>
        <Link
          href="/dashboard/chat"
          aria-label="New chat"
          title="New chat"
          onClick={onNavigate}
          className={iconButton}
        >
          <Plus className="size-4" />
        </Link>
      </aside>
    );
  }

  return (
    <aside className="sticky top-0 flex h-svh w-[260px] shrink-0 flex-col border-r border-border bg-sidebar">
      <div className={`flex h-12 shrink-0 items-center gap-1 border-b border-sidebar-border px-2 ${onNavigate ? "pr-10" : ""}`}>
        <span className="min-w-0 flex-1 truncate px-1 text-xs font-medium text-sidebar-foreground/70">
          Chats
        </span>
        <Link
          href="/dashboard/chat"
          aria-label="New chat"
          title="New chat"
          onClick={onNavigate}
          className={iconButton}
        >
          <Plus className="size-4" />
        </Link>
        {!onNavigate && (
          <button
            type="button"
            onClick={toggle}
            aria-label="Collapse chats sidebar"
            title="Collapse chats"
            className={iconButton}
          >
            <PanelLeftClose className="size-4" />
          </button>
        )}
      </div>

      <nav aria-label="Chats" className="flex-1 overflow-y-auto p-2">
        {error && (
          <Alert variant="destructive" className="mb-2">
            <AlertTitle>{error}</AlertTitle>
            <AlertAction>
              <Button type="button" size="xs" variant="outline" onClick={retry}>
                Retry
              </Button>
            </AlertAction>
          </Alert>
        )}
        {chats === null && !error && (
          <p className="px-2 py-1.5 text-xs text-sidebar-foreground/70">Loading chats…</p>
        )}
        {chats?.length === 0 && !error && (
          <p className="px-2 py-1.5 text-xs text-sidebar-foreground/70">No chats yet</p>
        )}
        <ul className="space-y-0.5">
          {chats?.map((chat) => {
            const active = pathname === `/dashboard/chat/${chat.id}`;
            return (
              <li key={chat.id} className="group/chat flex items-center">
                <Link
                  href={`/dashboard/chat/${chat.id}`}
                  title={chat.title}
                  aria-current={active ? "page" : undefined}
                  onClick={onNavigate}
                  className={`flex h-8 min-w-0 flex-1 items-center rounded-md px-2 text-sm transition-colors focus-visible:ring-2 focus-visible:ring-sidebar-ring focus-visible:outline-none ${
                    active
                      ? "bg-sidebar-foreground/[0.08] font-medium text-sidebar-accent-foreground"
                      : "text-sidebar-foreground/80 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
                  }`}
                >
                  <span className="truncate">{chat.title}</span>
                </Link>
                <div className="flex shrink-0 items-center gap-0.5 pr-1 opacity-100 transition-opacity md:pointer-events-none md:opacity-0 md:group-focus-within/chat:pointer-events-auto md:group-focus-within/chat:opacity-100 md:group-hover/chat:pointer-events-auto md:group-hover/chat:opacity-100 md:focus-within:pointer-events-auto md:focus-within:opacity-100">
                  <button
                    type="button"
                    onClick={() => void handleRename(chat)}
                    aria-label={`Rename ${chat.title}`}
                    title="Rename chat"
                    className={iconButton}
                  >
                    <Pencil className="size-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDelete(chat)}
                    aria-label={`Delete ${chat.title}`}
                    title="Delete chat"
                    className={`${iconButton} hover:bg-destructive/10 hover:text-destructive`}
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      </nav>
    </aside>
  );
}
