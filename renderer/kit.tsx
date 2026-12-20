import React from "react";
import { spring, useVideoConfig } from "remotion";

export const COLORS = {
  paper: "#FAFAF7",
  ink: "#1f1f23",
  violet: "#6d4bd8",
  blue: "#2f7fb8",
  green: "#2f8f5b",
  amber: "#c98a2e",
  red: "#c0392b",
};
export const FONTS = { head: "system-ui", mark: "'Comic Sans MS', 'Chalkboard SE', cursive" };
export const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
export const progress = (frame: number, start: number, end: number) =>
  clamp01((frame - start) / Math.max(1, end - start));
export const usePop = (start: number) => {
  const frame = useVideoConfig().fps;
  return (f: number) => spring({ frame: f - start, fps: frame, config: { damping: 14, stiffness: 140 } });
};
export const fadeIn = (frame: number, start: number, dur = 12) => clamp01((frame - start) / dur);
export const drawOn = (frame: number, start: number, dur = 18) => clamp01((frame - start) / dur);
