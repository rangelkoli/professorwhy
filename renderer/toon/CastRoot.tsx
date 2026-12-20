import React from "react";
import { Composition, registerRoot, useCurrentFrame } from "remotion";
import { CharacterProps, Expression, FLOOR_Y, Look, Pose, Stage, pal } from "./kit";
import { Owl, Pip } from "./cast";

const CAST = { owl: Owl, pip: Pip };
type Who = keyof typeof CAST;

const POSES: Pose[] = ["idle", "explain", "point", "present", "think", "shocked", "celebrate", "armsCrossed"];
const EXPRESSIONS: Expression[] = ["neutral", "happy", "excited", "skeptical", "confused", "surprised"];
const POSE_ACTING: Record<Pose, [Expression, Look]> = {
  idle: ["neutral", "viewer"],
  explain: ["happy", "viewer"],
  point: ["excited", "right"],
  present: ["excited", "right"],
  think: ["confused", "up"],
  shocked: ["surprised", "viewer"],
  celebrate: ["excited", "viewer"],
  armsCrossed: ["skeptical", "left"],
};

const Floor: React.FC = () => <rect x={0} y={FLOOR_Y} width={1080} height={1920 - FLOOR_Y} fill={pal.navy} />;

const Single: React.FC<{ who: Who } & CharacterProps> = ({ who, ...props }) => {
  const C = CAST[who];
  return (
    <Stage>
      <Floor />
      <C {...props} />
    </Stage>
  );
};

const Duo: React.FC = () => (
  <Stage>
    <Floor />
    <Owl x={330} y={FLOOR_Y} pose="present" expression="excited" talking facing="right" />
    <Pip x={800} y={FLOOR_Y} pose="armsCrossed" expression="skeptical" look="left" facing="left" />
  </Stage>
);

const TalkTest: React.FC = () => {
  const f = useCurrentFrame();
  return (
    <Stage>
      <Floor />
      <Owl x={330} y={FLOOR_Y} pose="explain" expression="happy" talking={f < 75} look="right" />
      <Pip x={800} y={FLOOR_Y} pose="armsCrossed" expression="skeptical" talking={f >= 75} look="left" facing="left" />
    </Stage>
  );
};

const still = { width: 1080, height: 1920, fps: 30, durationInFrames: 1 };

const singles = (Object.keys(CAST) as Who[]).flatMap((who) => [
  ...POSES.map((pose) => ({ id: `${who}-${pose}`, who, pose, expression: POSE_ACTING[pose][0], look: POSE_ACTING[pose][1] })),
  ...EXPRESSIONS.map((expression) => ({ id: `${who}-${expression}`, who, pose: "idle" as Pose, expression, look: "viewer" as Look })),
]);

export const CastRoot: React.FC = () => (
  <>
    {singles.map(({ id, ...props }) => (
      <Composition
        key={id}
        id={id}
        component={Single}
        defaultProps={{ ...props, x: 540, y: FLOOR_Y, talking: false }}
        {...still}
      />
    ))}
    <Composition id="duo" component={Duo} {...still} />
    <Composition id="talk-test" component={TalkTest} width={1080} height={1920} fps={30} durationInFrames={150} />
  </>
);

registerRoot(CastRoot);
