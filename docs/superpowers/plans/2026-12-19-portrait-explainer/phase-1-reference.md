# Capture the reference

[Overview](overview.md)

Use Learn Anything’s frontend/video-proto.local/runs/run1/work as the source. Compare src/kit.tsx and src/Root.tsx with the reusable template. Record the exact dependency versions and checksums in renderer/explainer/reference.md. Keep the seven binary-search scenes, timing.json and voice clips as a local test fixture. Keep generated media and node_modules out of Git.

## Data

Timing contains fps, total frames and ordered scenes with sentence offsets.

## Verification

Run the applicable [static checks](testing.md) before continuing. Probe out/rerender.mp4 and reconcile all seven scene boundaries with timing.json. Save frames at each reveal and hold. Expect 1280×720, 30 fps, 2,237 video frames and AAC narration.
