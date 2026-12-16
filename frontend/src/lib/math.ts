export type MathSegment =
  | { type: "text"; value: string }
  | { type: "math"; value: string; display: boolean };

function isEscaped(text: string, index: number): boolean {
  let count = 0;
  for (let i = index - 1; i >= 0 && text[i] === "\\"; i--) count++;
  return count % 2 === 1;
}

function findInlineDollar(text: string, start: number): number {
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (ch === "\n") return -1;
    if (ch === "\\") {
      i++;
      continue;
    }
    if (ch === "$") {
      if (i === start) return -1;
      if (/\s/.test(text[i - 1])) continue;
      if (/[0-9]/.test(text[i + 1] ?? "")) continue;
      return i;
    }
  }
  return -1;
}

export function splitMath(text: string): MathSegment[] {
  const segments: MathSegment[] = [];
  let plain = "";
  let i = 0;

  const flush = () => {
    if (plain) segments.push({ type: "text", value: plain });
    plain = "";
  };
  const pushMath = (value: string, display: boolean) => {
    flush();
    segments.push({ type: "math", value, display });
  };

  while (i < text.length) {
    const ch = text[i];
    if (ch === "\\" && !isEscaped(text, i) && (text[i + 1] === "(" || text[i + 1] === "[")) {
      const close = text[i + 1] === "(" ? "\\)" : "\\]";
      const end = text.indexOf(close, i + 2);
      if (end !== -1) {
        const value = text.slice(i + 2, end).trim();
        if (value) {
          pushMath(value, text[i + 1] === "[");
          i = end + 2;
          continue;
        }
      }
    }
    if (ch === "$" && text[i + 1] === "$" && !isEscaped(text, i)) {
      const end = text.indexOf("$$", i + 2);
      if (end !== -1) {
        const value = text.slice(i + 2, end).trim();
        if (value) {
          pushMath(value, true);
          i = end + 2;
          continue;
        }
      }
    }
    if (
      ch === "$" &&
      !isEscaped(text, i) &&
      !/\s/.test(text[i + 1] ?? "")
    ) {
      const end = findInlineDollar(text, i + 1);
      if (end !== -1) {
        const value = text.slice(i + 1, end).trim();
        if (value) {
          pushMath(value, false);
          i = end + 1;
          continue;
        }
      }
    }
    plain += ch;
    i++;
  }
  flush();
  return segments;
}

function normalizeInline(line: string): string {
  const block = /^(\s*)\\\[([\s\S]+)\\\](\s*)$/.exec(line);
  if (block) return `${block[1]}$$\n${block[2].trim()}\n$$${block[3]}`;

  let out = "";
  let i = 0;
  while (i < line.length) {
    if (line[i] === "`") {
      let run = 1;
      while (line[i + run] === "`") run++;
      const ticks = "`".repeat(run);
      const end = line.indexOf(ticks, i + run);
      if (end !== -1) {
        out += line.slice(i, end + run);
        i = end + run;
        continue;
      }
      out += ticks;
      i += run;
      continue;
    }
    if (line[i] === "\\" && !isEscaped(line, i) && (line[i + 1] === "(" || line[i + 1] === "[")) {
      out += line[i + 1] === "(" ? "$" : "$$";
      i += 2;
      continue;
    }
    if (line[i] === "\\" && !isEscaped(line, i) && (line[i + 1] === ")" || line[i + 1] === "]")) {
      out += line[i + 1] === ")" ? "$" : "$$";
      i += 2;
      continue;
    }
    out += line[i];
    i++;
  }
  return out;
}

export function normalizeMathDelimiters(source: string): string {
  let fence: string | null = null;
  return source
    .split("\n")
    .map((line) => {
      const match = /^\s{0,3}(`{3,}|~{3,})/.exec(line);
      if (fence) {
        if (match && match[1][0] === fence[0] && match[1].length >= fence.length) fence = null;
        return line;
      }
      if (match) {
        fence = match[1];
        return line;
      }
      return normalizeInline(line);
    })
    .join("\n");
}
