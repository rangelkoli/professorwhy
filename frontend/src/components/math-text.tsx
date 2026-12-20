"use client";

import { Fragment, Suspense, use, useMemo } from "react";

import { splitMath, type MathSegment } from "@/lib/math";

let katexModule: Promise<typeof import("katex")> | undefined;
const loadKatex = () => (katexModule ??= import("katex"));

export default function MathText({ children }: { children: string }) {
  const segments = useMemo(() => splitMath(children), [children]);
  if (segments.every((segment) => segment.type === "text")) return <>{children}</>;
  return (
    <Suspense fallback={children}>
      <RenderedMath segments={segments} />
    </Suspense>
  );
}

function RenderedMath({ segments }: { segments: MathSegment[] }) {
  const katex = use(loadKatex()).default;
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
