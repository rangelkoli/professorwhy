import { BOARD_H, BOARD_W } from "./board.ts";
import { compilePattern, validatePatternScene } from "./patterns.ts";
import { PATTERN_NAMES, type Beat, type PatternScene, type Point, type Scene } from "./scene.ts";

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

const isNum = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);
const inBoard = (p: Point) => p[0] >= 0 && p[0] <= BOARD_W && p[1] >= 0 && p[1] <= BOARD_H;
const isPoint = (p: unknown): p is Point =>
  Array.isArray(p) && p.length === 2 && p.every(isNum) && inBoard([p[0], p[1]]);

const isOptionalString = (value: unknown) => value === undefined || typeof value === "string";

function isAction(action: unknown): boolean {
  if (!action || typeof action !== "object") return false;
  const a = action as Record<string, unknown>;
  switch (a.op) {
    case "text":
      return typeof a.text === "string" && isPoint(a.at) && isOptionalString(a.label);
    case "stroke":
      return (
        Array.isArray(a.points) &&
        a.points.length >= 2 &&
        a.points.every(isPoint) &&
        isOptionalString(a.label)
      );
    case "arrow":
      return (
        isPoint(a.from) &&
        isPoint(a.to) &&
        isOptionalString(a.label) &&
        (a.labelAt === undefined || isPoint(a.labelAt)) &&
        (a.bend === undefined || isNum(a.bend))
      );
    case "box":
      return (
        isPoint(a.at) &&
        isNum(a.w) &&
        a.w > 0 &&
        isNum(a.h) &&
        a.h > 0 &&
        (a.at as Point)[0] + a.w <= BOARD_W &&
        (a.at as Point)[1] + a.h <= BOARD_H &&
        isOptionalString(a.label) &&
        isOptionalString(a.note) &&
        isOptionalString(a.icon)
      );
    case "circle":
      return (
        isPoint(a.at) &&
        isNum(a.r) &&
        a.r > 0 &&
        (a.at as Point)[0] - a.r >= 0 &&
        (a.at as Point)[0] + a.r <= BOARD_W &&
        (a.at as Point)[1] - a.r >= 0 &&
        (a.at as Point)[1] + a.r <= BOARD_H &&
        isOptionalString(a.label)
      );
    case "icon": {
      if (typeof a.name !== "string" || !isPoint(a.at)) return false;
      if (a.size !== undefined && (!isNum(a.size) || a.size <= 0 || a.size > 64)) return false;
      const half = ((a.size as number | undefined) ?? 28) / 2;
      const at = a.at as Point;
      return (
        at[0] - half >= 0 &&
        at[0] + half <= BOARD_W &&
        at[1] - half >= 0 &&
        at[1] + half <= BOARD_H &&
        isOptionalString(a.label) &&
        isOptionalString(a.note)
      );
    }
    case "move":
      return typeof a.target === "string" && isPoint(a.to);
    case "clear":
      return true;
    default:
      return false;
  }
}

function isBeat(beat: unknown): beat is Beat {
  if (!beat || typeof beat !== "object") return false;
  const b = beat as { say?: unknown; write?: unknown; hold?: unknown; focus?: unknown };
  return (
    typeof b.say === "string" &&
    b.say.trim().length > 0 &&
    b.say.length <= 500 &&
    Array.isArray(b.write) &&
    b.write.length >= 1 &&
    b.write.length <= 8 &&
    b.write.every(isAction) &&
    (b.hold === undefined || isNum(b.hold)) &&
    (b.focus === undefined || (Array.isArray(b.focus) && b.focus.every((id) => typeof id === "string")))
  );
}

export function parseSceneCode(code: string): Scene | null {
  try {
    const parsed: unknown = JSON.parse(code);
    if (!parsed || typeof parsed !== "object") return null;
    const scene = parsed as { root?: unknown; edges?: unknown; beats?: unknown; pattern?: unknown; data?: unknown };
    if (typeof scene.pattern === "string" && PATTERN_NAMES.includes(scene.pattern as never)) {
      if (scene.root !== undefined || scene.edges !== undefined) return null;
      if (!scene.data || typeof scene.data !== "object") return null;
      if (!Array.isArray(scene.beats) || scene.beats.length === 0) return null;
      const valid = scene.beats.every((beat) => {
        if (!beat || typeof beat !== "object") return false;
        const b = beat as { say?: unknown };
        return typeof b.say === "string" && b.say.trim().length > 0;
      });
      if (!valid || validatePatternScene(parsed) !== null) return null;
      try {
        compilePattern(parsed as PatternScene);
      } catch {
        return null;
      }
      return parsed as Scene;
    }
    if (Array.isArray(scene.beats)) {
      if (scene.beats.length === 0 || scene.beats.length > 8 || !scene.beats.every(isBeat)) return null;
      if (scene.edges !== undefined) return null;
      const beats = scene.beats as Beat[];
      if (beats.reduce((sum, beat) => sum + beat.write.length, 0) > 24) return null;
      const ids = new Set<string>();
      for (const beat of beats) {
        for (const action of beat.write) {
          if (action.op === "clear" || action.op === "move" || !action.id) continue;
          if (ids.has(action.id)) return null;
          ids.add(action.id);
        }
      }
      for (const beat of beats) {
        for (const action of beat.write) {
          if (action.op === "move" && !ids.has(action.target)) return null;
        }
        if ((beat.focus ?? []).some((id) => !ids.has(id))) return null;
      }
      return parsed as Scene;
    }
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
