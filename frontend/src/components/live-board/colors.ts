import { useSyncExternalStore } from "react";

import type { BoardColor } from "@/lib/live";

type Swatch = { stroke: string; fill: string; text: string };

const NAMES: BoardColor[] = [
  "black",
  "grey",
  "light-violet",
  "violet",
  "blue",
  "light-blue",
  "yellow",
  "orange",
  "green",
  "light-green",
  "red",
  "light-red",
  "white",
];

/**
 * CSS values for each board color. They read `--board-<name>` from board.css, which switches with the
 * `.dark` class on <html>, so use them in `style` (not SVG presentation attributes).
 */
export const COLORS = Object.fromEntries(
  NAMES.map((name) => [
    name,
    {
      stroke: `var(--board-${name})`,
      fill: `color-mix(in oklch, var(--board-${name}) 16%, transparent)`,
      text: `color-mix(in oklch, var(--board-${name}) 70%, var(--board-ink))`,
    },
  ]),
) as Record<BoardColor, Swatch>;

/** Readable label color on a solid fill of `color`. */
export const onSolid = (color: BoardColor) =>
  ["black", "violet", "blue", "orange", "green", "red"].includes(color) ? "var(--board-on-dark)" : "var(--board-on-light)";

function subscribeTheme(onChange: () => void) {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
  return () => observer.disconnect();
}
const isDark = () => document.documentElement.classList.contains("dark");

/** The app's theme lives on <html class="dark">. */
export const useDark = () => useSyncExternalStore(subscribeTheme, isDark, () => false);
