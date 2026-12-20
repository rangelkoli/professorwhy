import React from "react";
import { Sequence, Series, staticFile } from "remotion";
import { Audio } from "@remotion/media";
import { Board } from "./kit";
import type { SceneTiming } from "./timing";

type Props = {
  scenes: SceneTiming[];
  children: (scene: SceneTiming, index: number) => React.ReactNode;
};

export function Timeline({ scenes, children }: Props) {
  return (
    <Board>
      <Series>
        {scenes.map((scene, index) => (
          <Series.Sequence key={scene.id} durationInFrames={scene.frames}>
            {children(scene, index)}
            {scene.sentences.map((line) => (
              <Sequence key={line.file} from={line.startFrame} durationInFrames={line.frames} layout="none">
                <Audio src={staticFile(line.file)} />
              </Sequence>
            ))}
          </Series.Sequence>
        ))}
      </Series>
    </Board>
  );
}
