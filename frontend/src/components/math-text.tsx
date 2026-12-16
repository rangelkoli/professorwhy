"use client";

import katex from "katex";
import { Fragment, useMemo } from "react";

import { splitMath } from "@/lib/math";

export default function MathText({ children }: { children: string }) {
  const segments = useMemo(() => splitMath(children), [children]);
  if (segments.every((segment) => segment.type === "text")) return <>{children}</>;
  return (
    <>
      {segments.map((segment, index) =>
        segment.type === "math" ? (
          <span
            key={index}
            className={segment.display ? "my-1 block overflow-x-auto" : undefined}
            dangerouslySetInnerHTML={{
              __html: katex.renderToString(segment.value, {
                displayMode: segment.display,
                throwOnError: false,
                trust: false,
              }),
            }}
          />
        ) : (
          <Fragment key={index}>{segment.value}</Fragment>
        ),
      )}
    </>
  );
}
