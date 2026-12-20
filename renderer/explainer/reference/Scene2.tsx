import React from "react";
import { useCurrentFrame } from "remotion";
import { Canvas, progress } from "../kit";
import type { SceneProps } from "../timing";
import { BRACKET_OFFSET, Bracket, Cell, LAST, Look, MID, ROW_Y, TARGET, TargetCard, values } from "./shared";

export const Scene2: React.FC<SceneProps> = ({ scene }) => {
  const frame = useCurrentFrame();
  const [whole, look] = scene.sentences.map((s) => s.startFrame);

  const hop = (i: number) => -14 * Math.sin(Math.PI * progress(frame, whole + 2 + i * 2, 16));
  const pulse = 1 + 0.18 * Math.sin(Math.PI * progress(frame, look + 72, 22));

  return (
    <Canvas>
      {values.map((v, i) => (
        <Cell key={v} i={i} y={ROW_Y} dy={hop(i)} />
      ))}
      <TargetCard value={TARGET} scale={pulse} />
      <Bracket lo={0} hi={LAST} y={ROW_Y + BRACKET_OFFSET} draw={progress(frame, whole, 34)} label="whole list"
        labelDraw={progress(frame, whole + 22, 16)} />
      <Look frame={frame} i={MID} at={look + 6} copyAt={look + 44} signAt={look + 66} sign="?" verdict="middle"
        verdictAt={look + 22} />
    </Canvas>
  );
};
