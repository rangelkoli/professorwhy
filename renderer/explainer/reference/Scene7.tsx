import React from "react";
import { useCurrentFrame } from "remotion";
import { Arrow, Box, Canvas, Label, Line, Oval, Path, ink, progress } from "../kit";
import type { SceneProps } from "../timing";
import {
  BRACKET_OFFSET, Bracket, Cell, Check, LAST, LIST_LEFT, LIST_RIGHT, Look, MID, PITCH, ROW_Y, Ring, TARGET, TargetCard, cellMid, mix, values,
} from "./shared";

const jumbled = [6, 11, 2, 14, 9, 0, 4, 12, 7, 1, 13, 5, 10, 3, 8];
const RECAP_ROW_Y = 580;
const NODE_X = 480;
const MIDDLE_Y = 900;
const DROP_Y = 1134;
const FOUND_Y = 1380;

export const Scene7: React.FC<SceneProps> = ({ scene }) => {
  const frame = useCurrentFrame();
  const [works, half, recap] = scene.sentences.map((s) => s.startFrame);

  const settle = (i: number) => progress(frame, works + 16 + i * 1.5, 30);
  const blue = progress(frame, works + 58, 24);

  const firstDrop = half + 80;
  const drop2 = recap + 68;
  const drop3 = recap + 118;
  const gone = (i: number) => {
    if (i <= MID) return progress(frame, firstDrop + i * 2, 24);
    if (i >= 11) return progress(frame, drop2 + (i - 11) * 3, 20);
    if (i <= 9) return progress(frame, drop3 + (i - 8) * 3, 14);
    return 0;
  };
  const lo = mix(mix(0, 8, progress(frame, firstDrop + 16, 20)), 10, progress(frame, drop3 + 4, 12));
  const hi = mix(LAST, 10, progress(frame, drop2 + 10, 18));

  const up = mix(0, RECAP_ROW_Y - ROW_Y, progress(frame, recap - 4, 22));
  const clear = 1 - progress(frame, recap - 8, 10);

  const node1 = progress(frame, recap + 18, 18);
  const node2 = progress(frame, recap + 62, 18);
  const loop = progress(frame, recap + 100, 24);
  const loopHead = progress(frame, recap + 120, 8);
  const found = progress(frame, recap + 138, 18);

  return (
    <Canvas>
      <g transform={`translate(0 ${up})`}>
        {values.map((v, i) => {
          const p = settle(i);
          return (
            <Cell key={v} i={i} y={ROW_Y} draw={progress(frame, i * 0.6, 8)} gone={gone(i)}
              dx={(jumbled[i] - i) * PITCH * (1 - p)} dy={Math.sin(Math.PI * p) * (i % 2 ? 60 : -60)}
              hit={i === 10 ? progress(frame, recap + 146, 14) : 0} />
          );
        })}
        <Bracket lo={lo} hi={hi} y={ROW_Y + BRACKET_OFFSET} draw={progress(frame, half - 4, 20)} />
        <Ring i={11} y={ROW_Y} draw={progress(frame, recap + 28, 16)} opacity={1 - progress(frame, drop2 + 4, 10)} />
        <Ring i={9} y={ROW_Y} draw={progress(frame, recap + 102, 12)} opacity={1 - progress(frame, drop3 + 4, 8)} />
        <Ring i={10} y={ROW_Y} draw={progress(frame, recap + 132, 12)} opacity={1 - progress(frame, recap + 146, 10)} />
      </g>
      <Check x={cellMid(10)} y={RECAP_ROW_Y - 66} draw={progress(frame, recap + 152, 14)} />

      {clear > 0 ? (
        <g opacity={clear}>
          {blue > 0 ? <Arrow x1={LIST_LEFT} y1={ROW_Y - 70} x2={LIST_RIGHT} y2={ROW_Y - 70} color={ink.blue} width={5} draw={blue} /> : null}
          <Label x={LIST_LEFT} y={ROW_Y - 118} text="sorted" size={42} color={ink.blue} weight={700} anchor="start"
            draw={progress(frame, works + 62, 16)} />
          <TargetCard value={TARGET} draw={progress(frame, half + 4, 16)} />
          <Look frame={frame} i={MID} at={half + 14} copyAt={half + 34} signAt={half + 52} sign="<" verdict="too small"
            markOut={firstDrop + 16} />
        </g>
      ) : null}

      {node1 > 0 ? (
        <>
          <Oval cx={NODE_X} cy={MIDDLE_Y} w={330} h={116} color={ink.red} width={4} draw={node1} />
          <Label x={NODE_X} y={MIDDLE_Y + 2} text="check middle" color={ink.red} draw={node1} />
        </>
      ) : null}
      {node2 > 0 ? (
        <>
          <Arrow x1={NODE_X} y1={MIDDLE_Y + 72} x2={NODE_X} y2={DROP_Y - 68} width={4} draw={progress(frame, recap + 60, 12)} />
          <Box x={NODE_X - 115} y={DROP_Y - 50} w={230} h={100} width={4} draw={node2} />
          <Label x={NODE_X} y={DROP_Y + 2} text="drop half" draw={node2} />
        </>
      ) : null}
      {loop > 0 ? (
        <>
          <Path d={`M ${NODE_X + 134} ${DROP_Y} C 832 ${DROP_Y}, 832 ${MIDDLE_Y}, ${NODE_X + 184} ${MIDDLE_Y}`} width={4} draw={loop} seed={201} />
          {loopHead > 0 ? (
            <>
              <Line x1={NODE_X + 184} y1={MIDDLE_Y} x2={NODE_X + 201} y2={MIDDLE_Y - 9} width={4} draw={loopHead} seed={202} />
              <Line x1={NODE_X + 184} y1={MIDDLE_Y} x2={NODE_X + 201} y2={MIDDLE_Y + 9} width={4} draw={loopHead} seed={203} />
            </>
          ) : null}
          <Label x={875} y={(MIDDLE_Y + DROP_Y) / 2} text="repeat" draw={loop} />
        </>
      ) : null}
      {found > 0 ? (
        <>
          <Arrow x1={NODE_X} y1={DROP_Y + 68} x2={NODE_X} y2={FOUND_Y - 68} color={ink.green} width={4} draw={progress(frame, recap + 136, 12)} />
          <Box x={NODE_X - 150} y={FOUND_Y - 50} w={300} h={100} color={ink.green} width={4} draw={found} />
          <Label x={NODE_X} y={FOUND_Y + 2} text="target found" color={ink.green} weight={700} draw={found} />
        </>
      ) : null}
    </Canvas>
  );
};
