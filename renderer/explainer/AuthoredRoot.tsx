import React, { useMemo } from "react";
import { AbsoluteFill, Composition, getInputProps, registerRoot } from "remotion";
import type { Storyboard } from "../story/types";
import { useLabelCheck } from "../story/useLabelCheck";
import { W, H } from "./kit";
import { Timeline } from "./Timeline";
import type { SceneProps, Timing } from "./timing";
// @ts-ignore -- Generated.tsx is staged in the job directory at bundle time and absent from the repository.
import { scenes } from "./Generated";

type Props = { timing: Timing; title?: string; preview?: boolean };
type SceneComponent = React.ComponentType<SceneProps>;

const generatedScenes: unknown = scenes;

function isSceneComponent(value: unknown): value is SceneComponent {
  return (
    typeof value === "function" ||
    (typeof value === "object" && value !== null && "$$typeof" in value)
  );
}

function labelStory(timing: Timing, title: string): Storyboard {
  const beats: Storyboard["beats"] = [];
  let offset = 0;
  for (const scene of timing.scenes) {
    for (const sentence of scene.sentences) {
      beats.push({
        from: offset + sentence.startFrame,
        say: sentence.text,
        caption: "",
        heading: "",
        format: "",
        action: "",
        objects: [],
      });
    }
    offset += scene.frames;
  }
  return { title, beats, durationInFrames: timing.frames };
}

function Film({ timing, title = "", preview }: Props) {
  const story = useMemo(() => labelStory(timing, title), [timing, title]);
  const host = useLabelCheck(story, preview);
  const components = Array.isArray(generatedScenes) ? generatedScenes : null;
  if (!components || components.length !== timing.scenes.length) {
    throw new Error(`Authored scenes must contain ${timing.scenes.length} components`);
  }
  return (
    <AbsoluteFill ref={host}>
      <Timeline scenes={timing.scenes}>
        {(scene, index) => {
          const candidate: unknown = components[index];
          if (!isSceneComponent(candidate)) {
            throw new Error(`Authored scene ${index} is not a React component`);
          }
          const Scene = candidate;
          return <Scene scene={scene} />;
        }}
      </Timeline>
    </AbsoluteFill>
  );
}

function Root() {
  const props = getInputProps<Props>();
  return (
    <Composition
      id="Reel"
      component={Film}
      width={W}
      height={H}
      fps={30}
      durationInFrames={props.timing.frames}
      defaultProps={props}
    />
  );
}

registerRoot(Root);
