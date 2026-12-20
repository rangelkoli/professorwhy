
export type Line = { text: string; file: string; startFrame: number; frames: number };
export type SceneTiming = { id: string; frames: number; sentences: Line[] };
export type Timing = { fps: number; frames: number; scenes: SceneTiming[] };
export type SceneProps = { scene: SceneTiming };

