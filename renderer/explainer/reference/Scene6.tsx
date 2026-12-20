import React from "react";
import { useCurrentFrame } from "remotion";
import { Arrow, Box, Canvas, Label, Line, ink, progress } from "../kit";
import type { SceneProps } from "../timing";
import { LIST_LEFT, LIST_RIGHT, mix } from "./shared";

const MILLION = 1000000;
const BAR_X = LIST_LEFT;
const BAR_W = LIST_RIGHT - LIST_LEFT;
const LOOKS = 20;
const SMALL = 27;
const SMALL_PITCH = 30;
const SMALL_W = 24;
const SCAN_Y = 1150;

const withCommas = (n: number) => String(n).replace(/\B(?=(\d{3})+$)/g, ",");

export const Scene6: React.FC<SceneProps> = ({ scene }) => {
  const frame = useCurrentFrame();
  const [halves, twenty, scan] = scene.sentences.map((s) => s.startFrame);

  const lookAt = (n: number) => (n <= 7 ? halves + (n - 1) * 16 : twenty + 4 + (n - 8) * 5);
  let looks = 0;
  for (let n = 1; n <= LOOKS; n++) if (frame >= lookAt(n)) looks = n;

  const step = Math.max(1, looks);
  const items = Math.floor(MILLION / 2 ** (step - 1));
  const widthAt = (n: number) => Math.max(6, BAR_W / 2 ** (n - 1));
  const barW = step === 1 ? BAR_W : mix(widthAt(step - 1), widthAt(step), progress(frame, lookAt(step), step <= 7 ? 12 : 5));

  const down = mix(165, 0, progress(frame, scan - 18, 20));
  const pop = 1 + 0.2 * Math.sin(Math.PI * progress(frame, lookAt(LOOKS), 20));

  const pointer = Math.max(0, Math.min(SMALL - 1, (frame - scan - 12) / 5));
  const at = Math.floor(pointer);
  const pointerX = BAR_X + pointer * SMALL_PITCH + SMALL_W / 2;

  return (
    <Canvas>
      <g transform={`translate(0 ${down})`}>
        <Label x={BAR_X} y={530} text="binary search" size={40} color={ink.blue} weight={700} anchor="start"
          draw={progress(frame, 0, 14)} />
        <Label x={BAR_X} y={600} text={`${withCommas(items)} ${items === 1 ? "item" : "items"}`} anchor="start"
          draw={progress(frame, 2, 12)} />
        <Box x={BAR_X} y={652} w={BAR_W} h={62} color={ink.faint} draw={progress(frame, 0, 16)} seed={61} />
        <g opacity={progress(frame, 4, 12)}>
          <rect x={BAR_X} y={652} width={barW} height={62} fill={ink.blue} fillOpacity={0.25} />
          <Box x={BAR_X} y={652} w={barW} h={62} color={ink.blue} width={4} seed={62} />
        </g>
        {Array.from({ length: looks }, (_, i) => {
          const group = Math.floor(i / 5);
          const x = BAR_X + 10 + i * 22 + group * 22;
          return (
            <Line key={i} x1={x} y1={772} x2={x + 2} y2={824} color={ink.blue} width={5}
              draw={progress(frame, lookAt(i + 1) - 1, 6)} seed={i + 120} />
          );
        })}
        <g transform={`translate(768 798) scale(${pop})`}>
          <Label x={0} y={0} text={`${looks} ${looks === 1 ? "look" : "looks"}`} size={46} color={ink.blue} weight={700}
            draw={looks > 0 ? 1 : 0} />
        </g>
      </g>

      <Label x={BAR_X} y={SCAN_Y - 64} text="plain scan" size={40} weight={700} anchor="start" draw={progress(frame, scan - 2, 14)} />
      {Array.from({ length: SMALL }, (_, i) => {
        const draw = progress(frame, scan - 4 + i * 0.6, 10);
        const x = BAR_X + i * SMALL_PITCH;
        return draw > 0 ? (
          <g key={i}>
            {i <= at && frame >= scan + 12 ? <rect x={x} y={SCAN_Y} width={SMALL_W} height={44} fill={ink.faint} /> : null}
            <Box x={x} y={SCAN_Y} w={SMALL_W} h={44} draw={draw} seed={i + 150} />
          </g>
        ) : null;
      })}
      {[0, 1, 2].map((i) => (
        <circle key={i} cx={BAR_X + SMALL * SMALL_PITCH + 12 + i * 22} cy={SCAN_Y + 22} r={5} fill={ink.black} opacity={progress(frame, scan + 12 + i * 3, 8)} />
      ))}
      {frame >= scan + 4 ? (
        <g transform={`translate(${pointerX} 0)`}>
          <Arrow x1={0} y1={SCAN_Y + 112} x2={0} y2={SCAN_Y + 61} width={4} draw={progress(frame, scan + 3, 9)} seed={180} />
        </g>
      ) : null}
      <Label x={BAR_X} y={SCAN_Y + 194} text="up to 1,000,000 looks" size={46} weight={700} anchor="start"
        draw={progress(frame, scan + 62, 26)} />
    </Canvas>
  );
};
