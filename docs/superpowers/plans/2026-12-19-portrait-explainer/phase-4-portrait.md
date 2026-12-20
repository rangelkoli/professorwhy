# Recompose for phones

[Overview](overview.md)

Set the explainer board and SVG view box to 1080×1920. Adapt the reference shared.tsx geometry and scene coordinates in the test fixture. Start with the widest number row and the densest comparison. Stack comparisons vertically and keep sorted values in reading order. Move arrows, brackets and highlights with their targets. Reserve space for player controls and captions.

## Data

One portrait drawing area defines content bounds. Each scene derives its positions from those bounds.

## Verification

Run the applicable [static checks](testing.md) before continuing. Render all seven scenes with unchanged audio. Review reveal, midpoint and hold frames at phone size with controls visible. Reject clipped ink, collisions, unreadable labels, stretching or letterboxing. Compare the timing and emphasis against the landscape frames.
