import React from "react";
import { useCurrentFrame } from "remotion";
import { Box, Canvas, Label, Line, progress } from "../kit";
import type { SceneProps } from "../timing";
import { BRACKET_OFFSET, Bracket, Cell, Check, COMPARE_Y, LAST, Look, ROW_Y, TARGET, TargetCard, mix, values } from "./shared";

const EMPTY_X = 310;
const EMPTY_Y = 1310;

export const Scene5: React.FC<SceneProps> = ({ scene }) => {
  const frame = useCurrentFrame();
  const [left, again, stop] = scene.sentences.map((s) => s.startFrame);

  const slide = mix(-145, 0, progress(frame, 0, 20));
  const hop = (i: number) => (i >= 8 ? -16 * Math.sin(Math.PI * progress(frame, left + 28 + (i - 8) * 3, 16)) : 0);

  const drop1 = again + 58;
  const drop2 = stop;
  const gone = (i: number) => {
    if (i <= 7) return 1;
    if (i >= 11) return progress(frame, drop1 + (i - 11) * 3, 18);
    if (i <= 9) return progress(frame, drop2 + (i - 8) * 3, 14);
    return 0;
  };
  const lo = mix(8, 10, progress(frame, drop2 + 5, 12));
  const hi = mix(LAST, 10, progress(frame, drop1 + 10, 16));

  const or = stop + 70;
  const emptied = (i: number) => progress(frame, or + 20 + i * 8, 20);

  return (
    <Canvas>
      <g transform={`translate(0 ${slide})`}>
        {values.map((v, i) => (
          <Cell key={v} i={i} y={ROW_Y} gone={gone(i)} dy={hop(i)} hit={i === 10 ? progress(frame, stop + 38, 14) : 0} />
        ))}
        <Bracket lo={lo} hi={hi} y={ROW_Y + BRACKET_OFFSET} label="what is left" labelDraw={progress(frame, left + 26, 18)} />
      </g>
      <TargetCard value={TARGET} draw={progress(frame, left + 10, 16)} />

      <Look frame={frame} i={11} at={again + 4} copyAt={again + 24} signAt={again + 40} sign=">" verdict="too big"
        markOut={drop1 + 4} outAt={drop1 + 20} />
      <Look frame={frame} i={9} at={again + 78} copyAt={again + 88} signAt={again + 100} sign="<" verdict="too small"
        markOut={drop2 + 4} outAt={drop2 + 8} />
      <Look frame={frame} i={10} at={stop + 12} copyAt={stop + 20} signAt={stop + 34} sign="=" verdict="found" />
      <Check x={877} y={COMPARE_Y} draw={progress(frame, stop + 42, 14)} />

      <Label x={EMPTY_X - 40} y={EMPTY_Y + 37} text="or" size={40} anchor="end" draw={progress(frame, or, 8)} />
      {[0, 1, 2].map((i) => {
        const draw = progress(frame, or + i * 3, 12);
        const g = emptied(i);
        const x = EMPTY_X + i * 76;
        return draw > 0 ? (
          <g key={i} opacity={1 - Math.max(0, (g - 0.5) * 2)}>
            <Box x={x} y={EMPTY_Y} w={70} h={70} draw={draw} seed={i + 90} />
            {g > 0 ? (
              <Line x1={x + 8} y1={EMPTY_Y + 64} x2={x + 62} y2={EMPTY_Y + 6} width={4} draw={Math.min(1, g * 2)} seed={i + 95} />
            ) : null}
          </g>
        ) : null;
      })}
      {frame > or ? (
        <Line x1={EMPTY_X} y1={EMPTY_Y + 86} x2={EMPTY_X + 222} y2={EMPTY_Y + 86} width={4}
          draw={progress(frame, or, 14)} seed={99} />
      ) : null}
      <Label x={EMPTY_X + 250} y={EMPTY_Y + 37} text="nothing left" size={40} anchor="start"
        draw={progress(frame, or + 34, 16)} />
    </Canvas>
  );
};
