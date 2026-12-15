"use client";

import { useAuth } from "@clerk/nextjs";
import { FileText } from "lucide-react";
import {
  isValidElement,
  memo,
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";

import { ArtifactBlock, ChatStreamingContext } from "@/components/chat-artifact";
import { ChatComposer, type Attachment } from "@/components/chat-composer";
import { Alert, AlertAction, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { artifactKind } from "@/lib/artifact";

export type Message = {
  role: "user" | "assistant";
  content: string;
  attachments?: Attachment[];
};
type ChatHistory = { messages: Message[] };

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";

const DEFAULT_SUGGESTIONS = [
  "Why is the sky blue?",
  "How does DNS resolve a domain?",
  "Quiz me on what I've learned",
];

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : "Request failed";
}

function textOf(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textOf).join("");
  if (isValidElement(node)) {
    return textOf((node.props as { children?: ReactNode }).children);
  }
  return "";
}

function fencedBlock(children: ReactNode): { language: string; code: string } | null {
  if (!isValidElement(children)) return null;
  const props = children.props as { className?: string; children?: ReactNode };
  const match = /language-([\w-]+)/.exec(props.className ?? "");
  if (!match) return null;
  return { language: match[1].toLowerCase(), code: textOf(props.children).replace(/\n$/, "") };
}

const markdownComponents: Components = {
  p: ({ children }) => <p className="my-2 first:mt-0 last:mb-0">{children}</p>,
  ul: ({ children }) => (
    <ul className="my-2 list-disc space-y-1 pl-5 first:mt-0 last:mb-0">{children}</ul>
  ),
  ol: ({ children }) => (
    <ol className="my-2 list-decimal space-y-1 pl-5 first:mt-0 last:mb-0">{children}</ol>
  ),
  li: ({ children }) => <li className="pl-0.5">{children}</li>,
  strong: ({ children }) => <strong className="font-semibold">{children}</strong>,
  em: ({ children }) => <em className="italic">{children}</em>,
  a: ({ href, children }) => (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="underline underline-offset-2 hover:text-[#5B3FD0]"
    >
      {children}
    </a>
  ),
  code: ({ children }) => (
    <code className="rounded bg-background/70 px-1 py-0.5 font-mono text-[0.85em]">
      {children}
    </code>
  ),
  pre: ({ children }) => {
    const block = fencedBlock(children);
    const kind = block ? artifactKind(block.language) : null;
    if (block && kind) return <ArtifactBlock kind={kind} code={block.code} />;
    return (
      <pre className="my-2 overflow-x-auto rounded-lg border border-border/70 bg-background/70 p-3 font-mono text-xs leading-5 whitespace-pre first:mt-0 last:mb-0 [&_code]:bg-transparent [&_code]:p-0">
        {children}
      </pre>
    );
  },
  h1: ({ children }) => <h1 className="mt-3 mb-1 text-base font-semibold first:mt-0">{children}</h1>,
  h2: ({ children }) => <h2 className="mt-3 mb-1 text-[15px] font-semibold first:mt-0">{children}</h2>,
  h3: ({ children }) => <h3 className="mt-3 mb-1 text-sm font-semibold first:mt-0">{children}</h3>,
  blockquote: ({ children }) => (
    <blockquote className="my-2 border-l-2 border-border pl-3 text-muted-foreground">
      {children}
    </blockquote>
  ),
  hr: () => <hr className="my-3 border-border" />,
  table: ({ children }) => (
    <div className="my-2 overflow-x-auto">
      <table className="w-full border-collapse text-left text-xs">{children}</table>
    </div>
  ),
  th: ({ children }) => <th className="border border-border px-2 py-1 font-semibold">{children}</th>,
  td: ({ children }) => <td className="border border-border px-2 py-1">{children}</td>,
};

export const MessageList = memo(function MessageList({
  messages,
  streaming = false,
}: {
  messages: Message[];
  streaming?: boolean;
}) {
  return (
    <>
      {messages.map((m, i) => (
        <div
          key={i}
          className={
            m.role === "user"
              ? "ml-auto w-fit max-w-[85%] rounded-2xl bg-primary px-4 py-2.5 font-marker text-sm wrap-anywhere whitespace-pre-wrap text-primary-foreground"
              : "max-w-[85%] rounded-2xl border border-border/70 bg-muted/35 px-4 py-2.5 font-marker text-sm wrap-anywhere"
          }
        >
          <span className="sr-only">
            {m.role === "user" ? "You said: " : "professorwhy said: "}
          </span>
          {m.attachments && m.attachments.length > 0 && (
            <ul
              className={`${m.content ? "mb-1.5" : ""} flex flex-wrap gap-1.5 whitespace-normal`}
            >
              {m.attachments.map((file) => (
                <li
                  key={file.name}
                  className="flex max-w-52 items-center gap-1 rounded-md bg-primary-foreground/15 px-1.5 py-0.5 text-xs"
                >
                  <FileText className="size-3 shrink-0" />
                  <span className="truncate">{file.name}</span>
                </li>
              ))}
            </ul>
          )}
          {m.role === "assistant" ? (
            <ChatStreamingContext.Provider value={streaming && i === messages.length - 1}>
              <ReactMarkdown remarkPlugins={[remarkGfm]} components={markdownComponents}>
                {m.content}
              </ReactMarkdown>
            </ChatStreamingContext.Provider>
          ) : (
            m.content
          )}
        </div>
      ))}
    </>
  );
});

export function Chat({
  header,
  suggestions = DEFAULT_SUGGESTIONS,
}: {
  header?: ReactNode;
  suggestions?: string[];
}) {
  const { getToken } = useAuth();
  const [messages, setMessages] = useState<Message[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [sendError, setSendError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const endRef = useRef<HTMLDivElement>(null);
  const didSendRef = useRef(false);

  const request = useCallback(
    async (init: RequestInit = {}) => {
      const token = await getToken();
      if (!token) throw new Error("Sign in to chat");
      return fetch(`${API_URL}/api/chat`, {
        ...init,
        cache: "no-store",
        headers: { ...init.headers, Authorization: `Bearer ${token}` },
      });
    },
    [getToken],
  );

  useEffect(() => {
    const controller = new AbortController();

    async function load() {
      try {
        const res = await request({ signal: controller.signal });
        if (!res.ok) throw new Error(`Could not load saved chat (${res.status})`);
        const data: ChatHistory = await res.json();
        if (!controller.signal.aborted) setMessages(data.messages);
      } catch (err) {
        if (!controller.signal.aborted) setHistoryError(errorMessage(err));
      }
    }

    void load();
    return () => controller.abort();
  }, [request, reload]);

  useEffect(() => {
    if (!didSendRef.current) return;
    didSendRef.current = false;
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, busy]);

  function reloadHistory() {
    setHistoryError(null);
    setMessages(null);
    setReload((value) => value + 1);
  }

  async function send(content: string, attachments: Attachment[]) {
    setBusy(true);
    setSendError(null);
    didSendRef.current = true;
    setMessages((current) => [...(current ?? []), { role: "user", content, attachments }]);

    try {
      const res = await request({
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content, attachments }),
      });
      if (res.status === 502) {
        setSendError("Your message was saved, but no reply was generated.");
        reloadHistory();
        return true;
      }
      if (!res.ok) {
        setSendError(
          `Could not complete chat (${res.status}). Check your history before resending.`,
        );
        reloadHistory();
        return false;
      }
      const data: ChatHistory = await res.json();
      setMessages(data.messages);
      return true;
    } catch (err) {
      setSendError(errorMessage(err));
      reloadHistory();
      return false;
    } finally {
      setBusy(false);
    }
  }

  const hasMessages = (messages?.length ?? 0) > 0;

  return (
    <div
      data-dashboard-shell
      className="flex flex-1 flex-col px-4 sm:px-6"
    >
      <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col pt-6 md:pt-8">
        {header}

        <section
          aria-labelledby="ask-heading"
          className={header ? "mt-7 flex flex-1 flex-col" : "flex flex-1 flex-col"}
        >
          <div className="mb-3 flex items-baseline justify-between gap-2">
            <h2 id="ask-heading" className="text-sm font-semibold">
              Ask professorwhy
            </h2>
            {hasMessages && (
              <span className="text-xs text-muted-foreground">
                Saved conversation
              </span>
            )}
          </div>

          <div className="flex flex-1 flex-col">
            {messages === null && !historyError && (
              <p className="text-sm text-muted-foreground">Loading saved chat…</p>
            )}

            {messages?.length === 0 && !busy && suggestions.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {suggestions.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    disabled={busy}
                    onClick={() => void send(prompt, [])}
                    className="rounded-full border border-border bg-card px-3.5 py-1.5 text-xs text-foreground/85 shadow-[0_1px_2px_rgba(0,0,0,0.03)] transition-colors hover:border-[#7251FA]/40 hover:bg-[#7251FA]/[0.04] hover:text-foreground disabled:opacity-50"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            )}

            <div
              role="log"
              aria-label="Conversation"
              className={hasMessages ? "space-y-4 pb-4" : undefined}
            >
              {messages && <MessageList messages={messages} />}
            </div>

            <p
              role="status"
              className={busy ? "py-2 font-marker text-sm text-muted-foreground" : "sr-only"}
            >
              {busy ? "Thinking…" : ""}
            </p>
            <div ref={endRef} />

            <div
              className={`sticky bottom-0 ${
                hasMessages ? "mt-auto" : "mt-4"
              } bg-gradient-to-t from-background via-background/95 to-transparent pt-3 pb-4 md:pb-6`}
            >
              <div className="flex flex-col gap-2">
                {sendError && (
                  <Alert variant="destructive">
                    <AlertTitle>{sendError}</AlertTitle>
                  </Alert>
                )}
                {historyError && (
                  <Alert variant="destructive">
                    <AlertTitle>{historyError}</AlertTitle>
                    <AlertAction>
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        onClick={reloadHistory}
                      >
                        Retry
                      </Button>
                    </AlertAction>
                  </Alert>
                )}
                <ChatComposer
                  onSubmit={send}
                  busy={busy}
                  disabled={messages === null}
                  placeholder='Ask anything — start with a "why"…'
                />
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
