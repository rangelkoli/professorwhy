# Preserve sentence timing

[Overview](overview.md)

Port the source Series composition and timing types into renderer/explainer/Root.tsx and timing.ts. Give each scene its own frame origin. Schedule each audio clip once at its sentence offset. Keep 30 fps scoped to this composition.

## Data

SceneTiming holds an id, duration in frames and ordered sentences. Each sentence carries text, a local audio file, start frame and frame count.

## Verification

Run the applicable [static checks](testing.md) before continuing. Replay the reference timing with the same clips. Check the first and last cue of every scene within one frame. Reject missing scenes, overlapping clips and truncated audio.
