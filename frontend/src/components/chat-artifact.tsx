"use client";

import { Code2, Eye, Maximize2, X } from "lucide-react";
import dynamic from "next/dynamic";
import {
  Component,
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { hasBeats } from "@/lib/scene";
import {
  ARTIFACT_HEIGHT_TYPE,
  buildHtmlDocument,
  clampArtifactHeight,
  parseSceneCode,
  svgDataUri,
  type ArtifactKind,
} from "@/lib/artifact";

const BoardPlayer = dynamic(() => import("@/components/board").then((m) => m.BoardPlayer));
const SceneView = dynamic(() => import("@/components/scene").then((m) => m.SceneView));

export const ChatStreamingContext = createContext(false);

class PreviewBoundary extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

function PlainCode({ code, label }: { code: string; label?: string }) {
  return (
    <div className="my-2 overflow-hidden rounded-lg border border-border/70 bg-background/70 first:mt-0 last:mb-0">
      {label && (
        <div className="border-b border-border/60 px-3 py-1 text-[11px] text-muted-foreground">
          {label}
        </div>
      )}
      <pre className="overflow-x-auto p-3 font-mono text-xs leading-5 whitespace-pre">{code}</pre>
    </div>
  );
}

function HtmlFrame({ code }: { code: string }) {
  const frameRef = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState(280);
  const doc = useMemo(() => buildHtmlDocument(code), [code]);

  useEffect(() => {
    function onMessage(event: MessageEvent) {
      if (event.source !== frameRef.current?.contentWindow) return;
      const data = event.data as { type?: string; height?: number };
      if (data?.type === ARTIFACT_HEIGHT_TYPE && typeof data.height === "number") {
        setHeight(clampArtifactHeight(data.height));
      }
    }
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  return (
    <iframe
      ref={frameRef}
      title="Interactive component preview"
      sandbox="allow-scripts"
      referrerPolicy="no-referrer"
      srcDoc={doc}
      style={{ height }}
      className="block w-full rounded-lg border-0 bg-white"
    />
  );
}

function Preview({ kind, code }: { kind: ArtifactKind; code: string }) {
  const scene = useMemo(
    () => (kind === "scene" ? parseSceneCode(code) : null),
    [kind, code],
  );

  if (kind === "scene") {
    if (!scene) return <PlainCode code={code} label="Diagram source" />;
    return (
      <PreviewBoundary fallback={<PlainCode code={code} label="Diagram source" />}>
        <div className="flex justify-center overflow-x-auto py-1">
          {hasBeats(scene) ? (
            <BoardPlayer scene={scene} />
          ) : (
            <SceneView scene={scene} className="block max-w-full" />
          )}
        </div>
      </PreviewBoundary>
    );
  }
  if (kind === "html") return <HtmlFrame code={code} />;
  return (
    <div className="flex justify-center overflow-x-auto py-1">
      <img
        src={svgDataUri(code)}
        alt="Animated SVG diagram"
        className="max-h-[70vh] max-w-full"
      />
    </div>
  );
}

export function ArtifactBlock({ kind, code }: { kind: ArtifactKind; code: string }) {
  const streaming = useContext(ChatStreamingContext);
  const scene = useMemo(() => (kind === "scene" ? parseSceneCode(code) : null), [kind, code]);
  const [view, setView] = useState<"preview" | "code">("preview");
  const [expanded, setExpanded] = useState(false);
  const expandRef = useRef<HTMLButtonElement>(null);
  const label =
    kind === "scene" ? "Animated diagram" : kind === "html" ? "Interactive component" : "Animated SVG";

  function collapse() {
    setExpanded(false);
    expandRef.current?.focus();
  }

  useEffect(() => {
    if (!expanded) return;
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") collapse();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [expanded]);

  if (streaming && !(kind === "scene" && scene)) {
    return <PlainCode code={code} label={`${label} · preview when the reply finishes`} />;
  }

  if (kind === "scene" && !scene) {
    return <PlainCode code={code} label="Diagram source" />;
  }

  return (
    <figure className="my-3 overflow-hidden rounded-xl border border-border/70 bg-background/60">
      <div className="flex items-center justify-between gap-2 border-b border-border/60 px-3 py-1.5">
        <span className="text-[11px] font-medium text-muted-foreground">{label}</span>
        <div className="flex items-center gap-0.5">
          <button
            type="button"
            onClick={() => setView((current) => (current === "preview" ? "code" : "preview"))}
            aria-label={view === "preview" ? `Show ${label} code` : `Show ${label} preview`}
            className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          >
            {view === "preview" ? <Code2 className="size-3" /> : <Eye className="size-3" />}
            {view === "preview" ? "Code" : "Preview"}
          </button>
          <button
            ref={expandRef}
            type="button"
            onClick={() => setExpanded(true)}
            aria-label={`Expand ${label}`}
            title="Expand"
            className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          >
            <Maximize2 className="size-3.5" />
          </button>
        </div>
      </div>
      <div className="p-3">
        {view === "preview" ? <Preview kind={kind} code={code} /> : <PlainCode code={code} />}
      </div>

      {expanded && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`${label} full screen`}
          className="fixed inset-0 z-50 flex flex-col bg-background/95 p-4 backdrop-blur-sm md:p-8"
        >
          <div className="mx-auto flex h-full w-full max-w-5xl flex-col overflow-hidden rounded-xl border border-border bg-background shadow-xl">
            <div className="flex items-center justify-between border-b border-border px-4 py-2">
              <span className="text-sm font-medium">{label}</span>
              <button
                type="button"
                autoFocus
                onClick={collapse}
                aria-label="Close full screen preview"
                title="Close"
                className="inline-flex size-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              >
                <X className="size-4" />
              </button>
            </div>
            <div className="flex-1 overflow-auto p-4">
              <Preview kind={kind} code={code} />
            </div>
          </div>
        </div>
      )}
    </figure>
  );
}
