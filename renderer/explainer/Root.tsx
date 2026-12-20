import React from "react";
import { AbsoluteFill, Composition, getInputProps, registerRoot } from "remotion";
import type { Storyboard } from "../story/types";
import { useLabelCheck } from "../story/useLabelCheck";
import { W, H } from "./kit";
import { Scene } from "./Scene";
import { Timeline } from "./Timeline";

type Props = { story: Storyboard; preview?: boolean };

function Film({ story, preview }: Props) {
  const host = useLabelCheck(story, preview);
  const scenes = story.beats.map((beat, i) => {
    const frames = (story.beats[i + 1]?.from ?? story.durationInFrames) - beat.from;
    return {
      id: String(i),
      frames,
      sentences: !preview && beat.audio
        ? [{ text: beat.say, file: beat.audio, startFrame: 0, frames }]
        : [],
    };
  });
  return (
    <AbsoluteFill ref={host}>
      <Timeline scenes={scenes}>
        {(scene, i) => <Scene beat={story.beats[i]} duration={scene.frames} />}
      </Timeline>
    </AbsoluteFill>
  );
}

function Root() {
  const props = getInputProps<Props>();
  return (
    <Composition id="Reel" component={Film} width={W} height={H} fps={30}
      durationInFrames={props.story.durationInFrames} defaultProps={props} />
  );
}
registerRoot(Root);
