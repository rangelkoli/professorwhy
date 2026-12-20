import type { BeatSimulation, ChangeSimulationTrack, MotionSimulationTrack } from "./scene.ts";

export const clampSimulationProgress = (progress: number): number =>
  Number.isFinite(progress) ? Math.min(1, Math.max(0, progress)) : 0;

export const motionReading = (
  track: MotionSimulationTrack,
  seconds: number,
  progress: number,
) => {
  const elapsed = seconds * clampSimulationProgress(progress);
  return {
    elapsed,
    distance: track.speed * elapsed + 0.5 * track.acceleration * elapsed * elapsed,
    speed: track.speed + track.acceleration * elapsed,
  };
};

export const motionMaximumDistance = (simulation: Extract<BeatSimulation, { kind: "motion" }>) =>
  Math.max(
    0,
    ...simulation.tracks.map(
      (track) => track.speed * simulation.seconds + 0.5 * track.acceleration * simulation.seconds * simulation.seconds,
    ),
  );

export const changeReading = (track: ChangeSimulationTrack, progress: number) => {
  const t = clampSimulationProgress(progress);
  return track.start + (track.end - track.start) * t;
};

export const changeMaximum = (simulation: Extract<BeatSimulation, { kind: "change" }>) =>
  Math.max(0, ...simulation.tracks.flatMap((track) => [track.start, track.end]));

export const transferPosition = (progress: number, stopCount: number) => {
  const t = clampSimulationProgress(progress);
  const segmentCount = Math.max(1, Math.floor(stopCount) - 1);
  const position = t * segmentCount;
  const segment = Math.min(segmentCount - 1, Math.floor(position));
  return { segment, progress: t === 1 ? 1 : position - segment };
};
