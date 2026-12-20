import React from "react";
import { useCurrentFrame } from "remotion";
import { Arrow, Canvas, Label, ink, progress } from "../kit";
import type { SceneProps } from "../timing";
import { BRACKET_OFFSET, Bracket, Cell, LAST, LIST_RIGHT, Look, MID, ROW_Y, TARGET, TargetCard, cellMid, mix, values } from "./shared";

export const Scene3: React.FC<SceneProps> = ({ scene }) => {
  const frame = useCurrentFrame();
  const [small, right, drop] = scene.sentences.map((s) => s.startFrame);

  const verdictAt = small + 36;
  const judged = frame >= verdictAt;
  const middleGone = drop + 66;
  const gone = (i: number) =>
    i < MID ? progress(frame, drop + 14 + i * 4, 24) : i === MID ? progress(frame, middleGone, 22) : 0;
  const shrink = progress(frame, drop + 80, 22);

  const blue = progress(frame, right + 8, 26);
  const hintOut = 1 - progress(frame, drop + 70, 12);

  return (
    <Canvas>
      {values.map((v, i) => (
        <Cell key={v} i={i} y={ROW_Y} gone={gone(i)}
          hit={i > MID ? progress(frame, right + 64 + (i - MID) * 4, 14) : 0} />
      ))}
      <TargetCard value={TARGET} />
      <Look frame={frame} i={MID} at={-100} copyAt={-100} signAt={judged ? verdictAt : -100} sign={judged ? "<" : "?"}
        verdict={judged ? "too small" : "middle"} markOut={middleGone} />
      {blue > 0 ? <Arrow x1={cellMid(MID + 1)} y1={ROW_Y - 70} x2={LIST_RIGHT} y2={ROW_Y - 70} color={ink.blue} width={5} draw={blue} /> : null}
      <Label x={LIST_RIGHT} y={ROW_Y - 118} text="sorted: bigger this way" color={ink.blue} anchor="end"
        draw={progress(frame, right + 12, 26)} />
      <Bracket lo={mix(0, MID + 1, shrink)} hi={LAST} y={ROW_Y + BRACKET_OFFSET} label="search area"
        labelDraw={progress(frame, 0, 12)} />
      <g opacity={hintOut}>
        <Label x={cellMid(11)} y={ROW_Y + BRACKET_OFFSET + 100} text="target is in here" color={ink.green}
          draw={progress(frame, right + 72, 22)} />
      </g>
    </Canvas>
  );
};
