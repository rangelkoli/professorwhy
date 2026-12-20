"use client";

import { isValidElement, type ReactNode } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import rehypeKatex from "rehype-katex";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";

import { ArtifactBlock, ChatStreamingContext } from "@/components/chat-artifact";
import { detectArtifact } from "@/lib/artifact";
import { normalizeMathDelimiters } from "@/lib/math";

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
  return { language: match ? match[1].toLowerCase() : "", code: textOf(props.children).replace(/\n$/, "") };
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
  // Model output can carry injected text; a remote <img> would leak data with no click.
  img: ({ alt }) => (alt ? <span>{alt}</span> : null),
  a: ({ href, children }) => (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="underline underline-offset-2 hover:text-brand"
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
    const kind = block ? detectArtifact(block.language, block.code) : null;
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

export default function ChatMarkdown({ content, streaming }: { content: string; streaming: boolean }) {
  return (
    <ChatStreamingContext.Provider value={streaming}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkMath]}
        rehypePlugins={[[rehypeKatex, { throwOnError: false, trust: false }]]}
        components={markdownComponents}
      >
        {normalizeMathDelimiters(content)}
      </ReactMarkdown>
    </ChatStreamingContext.Provider>
  );
}
