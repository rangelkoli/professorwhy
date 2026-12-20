import React from "react";
import { useLabelCheck } from "./useLabelCheck";
import {
  AbsoluteFill,
  Audio,
  Composition,
  Sequence,
  getInputProps,
  registerRoot,
  staticFile,
} from "remotion";
import { Story } from "./Story";
import type { Storyboard } from "./types";

type Props = { story: Storyboard; preview?: boolean };

const Film = ({ story, preview }: Props) => {
  const host = useLabelCheck(story, preview);
  return (
    <AbsoluteFill ref={host}>
      <Story story={story} />
      {!preview &&
        story.beats.map(
          (beat, i) =>
            beat.audio && (
              <Sequence
                key={i}
                from={beat.from}
                durationInFrames={
                  (story.beats[i + 1]?.from ?? story.durationInFrames) -
                  beat.from
                }
              >
                <Audio src={staticFile(beat.audio)} />
              </Sequence>
            ),
        )}
    </AbsoluteFill>
  );
};

const Root = () => {
  const props = getInputProps<Props>();
  return (
    <Composition
      id="Reel"
      component={Film}
      width={1080}
      height={1920}
      fps={24}
      durationInFrames={props.story.durationInFrames}
      defaultProps={props}
    />
  );
};
registerRoot(Root);
