# Port the drawing kit

[Overview](overview.md)

Add matching versions of @remotion/fonts, @remotion/media and @remotion/paths to renderer/package.json and its lockfile. Match the installed Remotion release across packages. Add roughjs. Bundle Shantell Sans with its license after checking redistribution terms. Port the original kit into renderer/explainer/kit.tsx. Keep the legacy kit separate because progress takes an end frame there and a duration here.

## Data

Board, Canvas, Label and drawing helpers share the source palette, font and easing.

## Verification

Run the applicable [static checks](testing.md) before continuing. Bundle offline and render a still and a draw-on sequence. Compare the paper, lettering, strokes and motion with the reference. Fail on a missing font or external fetch.
