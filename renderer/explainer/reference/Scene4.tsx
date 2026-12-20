import React from "react";
import { useCurrentFrame } from "remotion";
import { Canvas, Label, progress } from "../kit";
import type { SceneProps } from "../timing";
import { BRACKET_OFFSET, Bracket, Cell, LAST, Look, MID, ROW_Y, TargetCard, cellMid, mix, values } from "./shared";

const TOP_Y = 530;
const LOW_Y = 1180;
const LOW_COMPARE_Y = 890;

export const Scene4: React.FC<SceneProps> = ({ scene }) => {
  const frame = useCurrentFrame();
  const [big, either] = scene.sentences.map((s) => s.startFrame);

  const slide = mix(ROW_Y - TOP_Y, 0, progress(frame, 0, 20));
  const gone = (i: number) => (i >= MID ? progress(frame, big + 66 + (i - MID) * 4, 24) : 0);
  const shrink = progress(frame, big + 100, 22);

  return (
    <Canvas>
      <g transform={`translate(0 ${slide})`}>
        {values.map((v, i) => (
          <Cell key={v} i={i} y={TOP_Y} gone={i <= MID ? 1 : 0} />
        ))}
        <Bracket lo={MID + 1} hi={LAST} y={TOP_Y + BRACKET_OFFSET} />
      </g>

      {values.map((v, i) => (
        <Cell key={v} i={i} y={LOW_Y} draw={progress(frame, 10 + i, 14)} gone={gone(i)} />
      ))}
      <Bracket lo={0} hi={mix(LAST, MID - 1, shrink)} y={LOW_Y + BRACKET_OFFSET} draw={progress(frame, 18, 18)} />
      <TargetCard y={LOW_COMPARE_Y} value={17} draw={progress(frame, 14, 14)} />
      <Look frame={frame} i={MID} y={LOW_Y} compareY={LOW_COMPARE_Y} at={big + 8} copyAt={big + 22} signAt={big + 38}
        sign=">" verdict="too big" markOut={big + 68} />

      <Label x={cellMid(3)} y={TOP_Y + BRACKET_OFFSET + 54} text="half gone" size={40} weight={700}
        draw={progress(frame, either + 20, 16)} />
      <Label x={cellMid(11)} y={LOW_Y + BRACKET_OFFSET + 54} text="half gone" size={40} weight={700}
        draw={progress(frame, either + 40, 16)} />
    </Canvas>
  );
};
