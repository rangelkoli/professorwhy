import type { Scene } from "./scene";

export type ArtifactKind = "scene" | "html" | "svg";

export const ARTIFACT_HEIGHT_TYPE = "professorwhy-artifact-height";

const CONTAINERS = new Set(["row", "column", "overlay", "grid", "ring", "free", "tree"]);

const ARTIFACT_CSP =
  "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; connect-src 'none'";

const BASE_STYLE = `*{box-sizing:border-box}html,body{margin:0}body{font-family:ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif;color:#171717;background:#fff;padding:12px;font-size:14px;line-height:1.5}button,input,select{font:inherit}`;

const RESIZE_SCRIPT = `<script>(function(){var send=function(){var h=Math.ceil(document.documentElement.getBoundingClientRect().height);parent.postMessage({type:"${ARTIFACT_HEIGHT_TYPE}",height:h},"*")};if(window.ResizeObserver){new ResizeObserver(send).observe(document.documentElement)}window.addEventListener("load",send);setTimeout(send,50);setTimeout(send,400);send()})();</script>`;

export function artifactKind(language: string): ArtifactKind | null {
  const lang = language.toLowerCase();
  return lang === "scene" || lang === "html" || lang === "svg" ? lang : null;
}

export function parseSceneCode(code: string): Scene | null {
  try {
    const parsed: unknown = JSON.parse(code);
    if (!parsed || typeof parsed !== "object") return null;
    const scene = parsed as { root?: unknown; edges?: unknown };
    if (!scene.root || typeof scene.root !== "object") return null;
    const root = scene.root as { t?: unknown; kids?: unknown };
    if (typeof root.t !== "string" || !CONTAINERS.has(root.t)) return null;
    if ("kids" in root && !Array.isArray(root.kids)) return null;
    if (scene.edges !== undefined && !Array.isArray(scene.edges)) return null;
    return parsed as Scene;
  } catch {
    return null;
  }
}

export function svgDataUri(code: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(code)}`;
}

export function clampArtifactHeight(height: number): number {
  if (!Number.isFinite(height)) return 280;
  return Math.min(900, Math.max(120, Math.ceil(height)));
}

export function buildHtmlDocument(code: string): string {
  const head = `<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${ARTIFACT_CSP}"><meta name="viewport" content="width=device-width, initial-scale=1"><style>${BASE_STYLE}</style>`;
  if (/<html[\s>]/i.test(code)) {
    let doc = code;
    if (/<head[\s>]/i.test(doc)) {
      doc = doc.replace(/<head([^>]*)>/i, `<head$1>${head}`);
    } else {
      doc = doc.replace(/<html([^>]*)>/i, `<html$1><head>${head}</head>`);
    }
    if (/<\/body>/i.test(doc)) doc = doc.replace(/<\/body>/i, `${RESIZE_SCRIPT}</body>`);
    else doc += RESIZE_SCRIPT;
    return doc;
  }
  return `<!doctype html><html><head>${head}</head><body>${code}${RESIZE_SCRIPT}</body></html>`;
}
