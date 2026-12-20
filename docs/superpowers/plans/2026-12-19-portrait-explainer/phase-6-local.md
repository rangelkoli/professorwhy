# Connect local rendering

[Overview](overview.md)

In backend/app/reel_video.py and renderer/render.mjs, stage trusted assets and validated scenes per job. Use measured sentence times for both the composition and WebVTT. Apply the existing Reel duration policy in seconds. Select full scale for final explainer exports. Preserve the existing preview scale for other paths.

## Data

The render job carries the timed scenes, their audio and a renderer version. Output remains an MP4, metadata and captions.

## Verification

Run the applicable [static checks](testing.md) before continuing. Render through the local backend with real speech. Probe 1080×1920 H.264, 30 fps and AAC. Check caption timestamps against the spoken words. Verify a failed job publishes no partial output.
