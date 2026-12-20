# Match the remote worker

[Overview](overview.md)

Extend renderer/server.mjs and the backend worker request together. Explicitly accept the explainer engine. Use the same composition and timing as local rendering. Preserve authentication and the existing length-prefixed response. Keep generated code subject to validation on both paths. Check the Docker image includes font assets.

## Data

The existing engine, video and audio envelope carries the explainer job. Return meta and captions followed by MP4 bytes.

## Verification

Run the applicable [static checks](testing.md) before continuing. Send the identical fixture through the container. Compare dimensions, frame counts, captions and sampled frames with local output. Check invalid input rejection, peak memory and elapsed time under the Fly limits.
