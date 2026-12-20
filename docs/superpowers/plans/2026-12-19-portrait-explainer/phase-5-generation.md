# Generate scenes for any lesson

[Overview](overview.md)

Adapt the reference scene-authoring instructions to the existing agent in agent/src/agent. Use Professor Why lesson content and voice selection. Generate narration first, measure the clips, then author scene motion against the measured cues. Give generated scenes only the trusted portrait kit and timing props. Keep the trusted root, imports and audio paths under application control.

## Data

An ordered scene script maps each scene id to spoken sentences and one visual component. The binary-search example is test data only.

## Verification

Run the applicable [static checks](testing.md) before continuing. Exercise a fresh non-math topic and a lesson with long labels. Verify every sentence has a visual cue. Test rejection of invalid imports, missing components and out-of-bounds labels. Keep existing code guards and isolation.
