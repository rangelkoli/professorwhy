import React from "react";
import { Composition, getInputProps, registerRoot } from "remotion";
import { W, H } from "./kit";
import { scenes } from "./reference";
import { Timeline } from "./Timeline";
import type { Timing } from "./timing";

function Reference({ timing }: { timing: Timing }) {
  return (
    <Timeline scenes={timing.scenes}>
      {(scene, i) => {
        const Scene = scenes[i];
        return <Scene scene={scene} />;
      }}
    </Timeline>
  );
}

function Root() {
  const props = getInputProps<{ timing: Timing }>();
  if (props.timing.scenes.length !== scenes.length) throw new Error("Reference scene count changed");
  return (
    <Composition id="Explainer" component={Reference} width={W} height={H}
      fps={props.timing.fps} durationInFrames={props.timing.frames} defaultProps={props} />
  );
}
registerRoot(Root);
