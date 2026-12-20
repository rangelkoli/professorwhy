export type StoryObject = {
  asset: string;
  label: string;
  state?: string;
  paths?: { d: string; fill: string }[];
};

export type StoryBeat = {
  from: number;
  say: string;
  caption: string;
  heading: string;
  format: string;
  action: string;
  objects: StoryObject[];
  audio?: string;
};

export type Storyboard = {
  title: string;
  beats: StoryBeat[];
  durationInFrames: number;
};
