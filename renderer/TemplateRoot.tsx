import React from "react";
import { Composition, registerRoot } from "remotion";
import { TemplateReel, type ReelProps } from "./TemplateReel";

const fallback: ReelProps = {
  template: "flow",
  title: "Template reel",
  concept: "Idea",
  nodes: [],
  links: [],
  beats: [],
  durationInFrames: 900,
  fps: 24,
};

const Root: React.FC = () => (
  <Composition
    id="Reel"
    component={TemplateReel}
    defaultProps={fallback}
    calculateMetadata={({ props }) => ({
      durationInFrames: props.durationInFrames,
      fps: props.fps ?? 24,
      width: 1080,
      height: 1920,
    })}
  />
);

registerRoot(Root);
