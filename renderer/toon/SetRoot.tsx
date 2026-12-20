import React from "react";
import { Composition, registerRoot } from "remotion";
import { Stage, SetName, pal } from "./kit";
import { Set } from "./sets";

const SETS: SetName[] = ["kitchen", "lab", "street", "space", "nature", "void"];

const SetStill: React.FC<{ name: SetName }> = ({ name }) => (
  <Stage>
    <Set name={name} />
  </Stage>
);

const KitchenStaged: React.FC = () => (
  <Stage>
    <Set name="kitchen" />
    <ellipse cx={300} cy={1120} rx={210} ry={280} fill={pal.violet} />
    <ellipse cx={820} cy={1190} rx={150} ry={210} fill={pal.orange} />
  </Stage>
);

export const SetRoot: React.FC = () => (
  <>
    {SETS.map((name) => (
      <Composition
        key={name}
        id={name}
        component={SetStill}
        defaultProps={{ name }}
        width={1080}
        height={1920}
        fps={30}
        durationInFrames={1}
      />
    ))}
    <Composition
      id="kitchen-staged"
      component={KitchenStaged}
      width={1080}
      height={1920}
      fps={30}
      durationInFrames={1}
    />
  </>
);

registerRoot(SetRoot);
