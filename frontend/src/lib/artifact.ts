import { BOARD_H, BOARD_W } from "./board.ts";
import { compilePattern, validatePatternScene } from "./patterns.ts";
import { ICON_NAMES, PATTERN_NAMES, isBeatSimulation, type Beat, type BoardAction, type PatternScene, type Point, type Scene } from "./scene.ts";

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

export function detectArtifact(language: string, code: string): ArtifactKind | null {
  const explicit = artifactKind(language);
  if (explicit) return explicit;
  return parseSceneCode(code) ? "scene" : null;
}

const isNum = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);
const inBoard = (p: Point) => p[0] >= 0 && p[0] <= BOARD_W && p[1] >= 0 && p[1] <= BOARD_H;
const isPoint = (p: unknown): p is Point =>
  Array.isArray(p) && p.length === 2 && p.every(isNum) && inBoard([p[0], p[1]]);

const isOptionalString = (value: unknown) =>
  value === undefined || (typeof value === "string" && value.trim().length > 0 && value.length <= 200);
const isOptionalNote = (value: unknown) =>
  value === undefined || (typeof value === "string" && value.trim().length > 0 && value.length <= 40);

const stripNulls = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(stripNulls);
  if (!value || typeof value !== "object") return value;
  const out: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    if (item === null) continue;
    out[key] = stripNulls(item);
  }
  return out;
};
const isTone = (value: unknown) =>
  value === "muted" || value === 1 || value === 2 || value === 3 || value === 4 || value === 5;
const isIcon = (value: unknown) => typeof value === "string" && ICON_NAMES.includes(value as never);
const isShortId = (value: unknown): value is string =>
  typeof value === "string" && /^[A-Za-z0-9_-]{1,32}$/.test(value);
const isCue = (value: unknown) =>
  value === undefined || (typeof value === "string" && value.trim().length > 0 && value.length <= 80);

const clipLabel = (value: unknown) =>
  typeof value === "string" ? [...value.trim()].slice(0, 24).join("") : value;
const clipNote = (value: unknown) =>
  typeof value === "string" ? [...value.trim()].slice(0, 40).join("") : value;
const coerceNum = (value: unknown) => {
  if (typeof value !== "string" || value.trim() === "") return value;
  const num = Number(value);
  return Number.isFinite(num) ? num : value;
};
const coercePoint = (value: unknown) =>
  Array.isArray(value) ? value.map(coerceNum) : value;
const clipTo = (value: unknown, max: number) =>
  typeof value === "string" && value.length > max ? value.slice(0, max) : value;
const normalizeAction = (action: unknown): unknown => {
  if (!action || typeof action !== "object" || Array.isArray(action)) return action;
  const a = { ...(action as Record<string, unknown>) };
  for (const key of ["at", "from", "to", "labelAt"]) {
    if (key in a) a[key] = coercePoint(a[key]);
  }
  if (Array.isArray(a.points)) a.points = a.points.map(coercePoint);
  for (const key of ["w", "h", "r", "size", "bend", "tone"]) {
    if (key in a) a[key] = coerceNum(a[key]);
  }
  if ("label" in a) a.label = clipTo(a.label, 200);
  if ("note" in a) a.note = clipTo(a.note, 40);
  return a;
};
const extractJson = (code: string): string | null => {
  const trimmed = code.trim();
  const candidates = [trimmed];
  const fence = trimmed.match(/```[A-Za-z0-9_-]*\s*\n?([\s\S]*?)```/);
  if (fence) candidates.push(fence[1].trim());
  const start = trimmed.indexOf("{");
  const end = trimmed.lastIndexOf("}");
  if (start !== -1 && end > start) candidates.push(trimmed.slice(start, end + 1));
  for (const candidate of candidates) {
    try {
      JSON.parse(candidate);
      return candidate;
    } catch {
      continue;
    }
  }
  return null;
};
const cleanPatternData = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(cleanPatternData);
  if (!value || typeof value !== "object") return value;
  const out: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    if (key === "label" || key === "title" || key === "pointerLabel" || key === "yLabel" || key === "thresholdLabel" || key === "xLabel") {
      out[key] = clipLabel(item);
    } else if (key === "note") {
      out[key] = clipNote(item);
    } else if (key === "quadrants" && Array.isArray(item)) {
      out[key] = item.map(clipLabel);
    } else if (key === "x" || key === "y" || key === "value" || key === "threshold" || key === "tone") {
      out[key] = coerceNum(item);
    } else {
      out[key] = cleanPatternData(item);
    }
  }
  return out;
};

const stripAudio = (scene: Record<string, unknown>) => {
  if (!Array.isArray(scene.beats)) return scene;
  return {
    ...scene,
    beats: scene.beats.map((beat) => {
      if (!beat || typeof beat !== "object" || !("audio" in beat)) return beat;
      const copy = { ...(beat as Record<string, unknown>) };
      delete copy.audio;
      return copy;
    }),
  };
};

function isAction(action: unknown): boolean {
  if (!action || typeof action !== "object") return false;
  const a = action as Record<string, unknown>;
  if (!isCue(a.cue)) return false;
  if (a.tone !== undefined && !isTone(a.tone)) return false;
  if (a.id !== undefined && !isShortId(a.id)) return false;
  switch (a.op) {
    case "text":
      return (
        typeof a.text === "string" &&
        a.text.trim().length > 0 &&
        a.text.length <= 200 &&
        isPoint(a.at)
      );
    case "stroke":
      return (
        Array.isArray(a.points) &&
        a.points.length >= 2 &&
        a.points.length <= 24 &&
        a.points.every(isPoint) &&
        isOptionalString(a.label)
      );
    case "arrow":
      return (
        isPoint(a.from) &&
        isPoint(a.to) &&
        isOptionalString(a.label) &&
        (a.labelAt === undefined || isPoint(a.labelAt)) &&
        (a.bend === undefined || (isNum(a.bend) && Math.abs(a.bend) <= 64))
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
        isOptionalNote(a.note) &&
        (a.icon === undefined || isIcon(a.icon))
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
      if (!isIcon(a.name) || !isPoint(a.at)) return false;
      if (a.size !== undefined && (!isNum(a.size) || a.size < 12 || a.size > 64)) return false;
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
      return isShortId(a.target) && isPoint(a.to);
    case "clear":
      return true;
    default:
      return false;
  }
}

function isBeat(beat: unknown): beat is Beat {
  if (!beat || typeof beat !== "object") return false;
  const b = beat as { say?: unknown; write?: unknown; hold?: unknown; focus?: unknown; audio?: unknown; simulation?: unknown };
  return (
    typeof b.say === "string" &&
    b.say.trim().length > 0 &&
    b.say.length <= 500 &&
    Array.isArray(b.write) &&
    b.write.length >= 1 &&
    b.write.length <= 8 &&
    b.write.every(isAction) &&
    (b.audio === undefined || typeof b.audio === "string") &&
    (b.simulation === undefined || isBeatSimulation(b.simulation)) &&
    (b.hold === undefined || (isNum(b.hold) && b.hold >= 0 && b.hold <= 5)) &&
    (b.focus === undefined ||
      (Array.isArray(b.focus) &&
        b.focus.length <= 8 &&
        b.focus.every((id) => isShortId(id))))
  );
}

export function parseSceneCode(code: string): Scene | null {
  try {
    const json = extractJson(code);
    if (json === null) return null;
    const parsed: unknown = JSON.parse(json);
    if (!parsed || typeof parsed !== "object") return null;
    const normalized = stripNulls(parsed) as Record<string, unknown>;
    if (Array.isArray(normalized.beats)) {
      normalized.beats = normalized.beats.map((beat) =>
        beat && typeof beat === "object" && "hold" in beat
          ? { ...(beat as Record<string, unknown>), hold: coerceNum((beat as Record<string, unknown>).hold) }
          : beat,
      );
    }
    const scene = normalized as {
      root?: unknown;
      edges?: unknown;
      beats?: unknown;
      pattern?: unknown;
      data?: unknown;
      variant?: unknown;
    };
    if (typeof scene.pattern === "string" && PATTERN_NAMES.includes(scene.pattern as never)) {
      if (scene.root !== undefined || scene.edges !== undefined) return null;
      if (!scene.data || typeof scene.data !== "object") return null;
      if (!Array.isArray(scene.beats) || scene.beats.length === 0) return null;
      const valid = scene.beats.every((beat) => {
        if (!beat || typeof beat !== "object") return false;
        const b = beat as { say?: unknown };
        return typeof b.say === "string" && b.say.trim().length > 0;
      });
      const stripped = stripAudio(normalized);
      const cleaned = {
        ...stripped,
        data: cleanPatternData(stripped.data),
        beats: Array.isArray(stripped.beats)
          ? stripped.beats.map((beat) =>
              beat && typeof beat === "object" && "hold" in beat
                ? { ...(beat as Record<string, unknown>), hold: coerceNum((beat as Record<string, unknown>).hold) }
                : beat,
            )
          : stripped.beats,
      };
      if (!valid || validatePatternScene(cleaned) !== null) return null;
      try {
        compilePattern(cleaned as unknown as PatternScene);
      } catch {
        return null;
      }
      return cleaned as unknown as Scene;
    }
    if (typeof scene.pattern === "string") return null;
    if (scene.data !== undefined || scene.variant !== undefined) return null;
    if (Array.isArray(scene.beats)) {
      if (scene.beats.length === 0 || scene.beats.length > 8) return null;
      if (scene.edges !== undefined) return null;
      normalized.beats = scene.beats.map((beat) => {
        if (!beat || typeof beat !== "object" || Array.isArray(beat)) return beat;
        const b = { ...(beat as Record<string, unknown>) };
        if ("hold" in b) b.hold = coerceNum(b.hold);
        if (Array.isArray(b.write)) b.write = b.write.map(normalizeAction);
        return b;
      });
      if (!(normalized.beats as unknown[]).every(isBeat)) return null;
      const beats = normalized.beats as Beat[];
      if (beats.reduce((sum, beat) => sum + beat.write.length, 0) > 24) return null;
      const ids = new Set<string>();
      const live = new Map<string, BoardAction>();
      for (const beat of beats) {
        for (const action of beat.write) {
          if (action.op === "clear") {
            live.clear();
            continue;
          }
          if (action.op === "move") {
            const target = live.get(action.target);
            if (!target || !["box", "circle", "icon", "text"].includes(target.op)) return null;
            const [x, y] = action.to;
            let ok = 0 <= x && x <= BOARD_W && 0 <= y && y <= BOARD_H;
            if (target.op === "box") {
              ok = x - target.w / 2 >= 0 && x + target.w / 2 <= BOARD_W && y - target.h / 2 >= 0 && y + target.h / 2 <= BOARD_H;
            } else if (target.op === "circle") {
              ok = x - target.r >= 0 && x + target.r <= BOARD_W && y - target.r >= 0 && y + target.r <= BOARD_H;
            } else if (target.op === "icon") {
              const half = (target.size ?? 28) / 2;
              ok = x - half >= 0 && x + half <= BOARD_W && y - half >= 0 && y + half <= BOARD_H;
            } else if (target.op === "text") {
              const width = target.text.length * 16 * 0.58;
              ok = x >= 0 && x + width <= BOARD_W && y >= 0 && y + 16 <= BOARD_H;
            }
            if (!ok) return null;
            continue;
          }
          if (!action.id) continue;
          if (ids.has(action.id)) return null;
          ids.add(action.id);
          live.set(action.id, action);
        }
        if ((beat.focus ?? []).some((id) => !ids.has(id))) return null;
      }
      return stripAudio(normalized) as unknown as Scene;
    }
    if (!scene.root || typeof scene.root !== "object") return null;
    const root = scene.root as { t?: unknown; kids?: unknown };
    if (typeof root.t !== "string" || !CONTAINERS.has(root.t)) return null;
    if ("kids" in root && !Array.isArray(root.kids)) return null;
    if (scene.edges !== undefined && !Array.isArray(scene.edges)) return null;
    return normalized as unknown as Scene;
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
