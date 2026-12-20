import React from "react";
import { useCurrentFrame } from "remotion";
import { Arrow, Canvas, Label, ink, progress } from "../kit";
import type { SceneProps } from "../timing";
import { BRACKET_OFFSET, Bracket, Cell, LAST, LIST_LEFT, LIST_RIGHT, ROW_Y, TARGET, TargetCard, mix, values } from "./shared";

export const Scene1: React.FC<SceneProps> = ({ scene }) => {
  const frame = useCurrentFrame();
  const [ask, sorted] = scene.sentences.map((s) => s.startFrame);

  const cut1 = progress(frame, sorted + 72, 18);
  const cut2 = progress(frame, sorted + 100, 16);
  const cut3 = progress(frame, sorted + 124, 14);
  const lo = mix(mix(0, 8, cut1), 10, cut3);
  const hi = mix(LAST, 10, cut2);
  const gone = (i: number) => (i <= 7 ? cut1 : i >= 11 ? cut2 : i <= 9 ? cut3 : 0);

  const blue = progress(frame, sorted + 14, 30);

  return (
    <Canvas>
      {values.map((v, i) => (
        <Cell key={v} i={i} y={ROW_Y} draw={progress(frame, i * 2, 16)} gone={gone(i)}
          hit={i === 10 ? progress(frame, sorted + 136, 14) : 0} />
      ))}
      <TargetCard value={TARGET} draw={progress(frame, ask + 42, 18)} />
      {blue > 0 ? <Arrow x1={LIST_LEFT} y1={ROW_Y - 70} x2={LIST_RIGHT} y2={ROW_Y - 70} color={ink.blue} width={5} draw={blue} /> : null}
      <Label x={LIST_LEFT} y={ROW_Y - 118} text="sorted" size={42} color={ink.blue} weight={700} anchor="start"
        draw={progress(frame, sorted + 22, 16)} />
      <Bracket lo={lo} hi={hi} y={ROW_Y + BRACKET_OFFSET} draw={progress(frame, sorted + 48, 20)} label="search area"
        labelDraw={progress(frame, sorted + 54, 16)} />
    </Canvas>
  );
};
