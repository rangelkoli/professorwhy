"use client";

import ReactMarkdown, { type Components } from "react-markdown";
import rehypeKatex from "rehype-katex";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";

import { normalizeMathDelimiters } from "@/lib/math";

function markdownComponents(inline: boolean): Components {
  return {
    p: ({ children }) => (inline ? <span className="lesson-md-p">{children}</span> : <p>{children}</p>),
    ul: ({ children }) => <ul>{children}</ul>,
    ol: ({ children }) => <ol>{children}</ol>,
    li: ({ children }) => <li>{children}</li>,
    strong: ({ children }) => <strong>{children}</strong>,
    em: ({ children }) => <em>{children}</em>,
    // Model output can carry injected text; a remote <img> would leak data with no click.
    img: ({ alt }) => (alt ? <span>{alt}</span> : null),
    a: ({ href, children }) => (
      <a href={href} target="_blank" rel="noopener noreferrer">
        {children}
      </a>
    ),
    code: ({ children }) => <code className="lesson-md-code">{children}</code>,
    pre: ({ children }) => <pre className="lesson-md-pre">{children}</pre>,
    h1: ({ children }) => <h1>{children}</h1>,
    h2: ({ children }) => <h2>{children}</h2>,
    h3: ({ children }) => <h3>{children}</h3>,
    blockquote: ({ children }) => <blockquote>{children}</blockquote>,
    hr: () => <hr />,
    table: ({ children }) => (
      <div className="lesson-md-table">
        <table>{children}</table>
      </div>
    ),
    th: ({ children }) => <th>{children}</th>,
    td: ({ children }) => <td>{children}</td>,
  };
}

export default function LessonMarkdown({
  children,
  inline = false,
}: {
  children: string;
  inline?: boolean;
}) {
  const content = (
    <ReactMarkdown
      remarkPlugins={[remarkGfm, remarkMath]}
      rehypePlugins={[[rehypeKatex, { throwOnError: false, trust: false }]]}
      components={markdownComponents(inline)}
    >
      {normalizeMathDelimiters(children)}
    </ReactMarkdown>
  );
  return inline ? (
    <span className="lesson-md lesson-md-inline">{content}</span>
  ) : (
    <div className="lesson-md">{content}</div>
  );
}
