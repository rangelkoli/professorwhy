import React from "react";
import { AbsoluteFill, staticFile } from "remotion";
import { loadFont } from "@remotion/fonts";

loadFont({ family: "Figtree", url: staticFile("Figtree.ttf"), weight: "300 900" });

export const W = 1080;
export const H = 1920;
export const FLOOR_Y = 1400;
export const font = "Figtree, sans-serif";

export const pal = {
  night: "#0F1535",
  navy: "#25306B",
  violet: "#6E4FD1",
  violetDeep: "#5238A8",
  teal: "#19A79B",
  ice: "#AEEFF5",
  cream: "#FFF4DE",
  orange: "#FF7A3C",
  orangeDeep: "#D95822",
  gold: "#FFC247",
} as const;

export type Pose = "idle" | "explain" | "point" | "present" | "think" | "shocked" | "celebrate" | "armsCrossed";
export type Expression = "neutral" | "happy" | "excited" | "skeptical" | "confused" | "surprised";
export type Look = "viewer" | "left" | "right" | "up" | "down";

export type CharacterProps = {
  x: number;
  y: number;
  scale?: number;
  facing?: "left" | "right";
  pose: Pose;
  expression: Expression;
  look?: Look;
  talking?: boolean;
};

export type Speaker = "owl" | "pip";
export type Sentence = { text: string; speaker: Speaker; startFrame: number; frames: number };
export type SceneTiming = { id: string; frames: number; sentences: Sentence[] };
export type SceneProps = { scene: SceneTiming };

export type SetName ="kitchen" | "lab" | "street" | "space" | "nature" | "void";

export const Stage: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <AbsoluteFill style={{ background: pal.night, fontFamily: font }}>
    <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} style={{ position: "absolute", inset: 0 }}>
      {children}
    </svg>
  </AbsoluteFill>
);
