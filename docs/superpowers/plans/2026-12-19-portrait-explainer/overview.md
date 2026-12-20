# Learn Anything explainers for Professor Why Reels

Use the Remotion renderer that produced the [binary-search video](file:///Volumes/RANGEL/learn-anything/frontend/video-proto.local/runs/run1/work/out/rerender.mp4) in [Design Topic Explainer Videos](t3-thread://v2/d30181c7-e345-4769-a157-6b71fb6b8b85/dd2941b2-0726-4f6a-9e87-dde17ae455a3). Preserve the drawing style, reveal order, narration sync and 30 fps motion. Recompose each scene for a full-frame 1080×1920 Reel.

## Source and scope

The adjacent Learn Anything app uses a different Canvas renderer in frontend/video/board.js. Its fixed diagram types would change the reference animation. The thread’s Remotion source is local, so capture its provenance first. A dimension swap alone would clip the hardcoded landscape coordinates.

Keep Professor Why’s lesson generation, voice providers, authentication, queue, MP4 delivery, captions and player. Change only what those systems need to supply and play the portrait composition. Leave Learn Anything untouched. Exclude a new player, live preview service, provider migration, deployment and redesign of unrelated Reel formats.

## Delivery order

1. [Capture the reference](phase-1-reference.md)
2. [Port the drawing kit](phase-2-kit.md)
3. [Preserve sentence timing](phase-3-timing.md)
4. [Recompose for phones](phase-4-portrait.md)
5. [Generate scenes for any lesson](phase-5-generation.md)
6. [Connect local rendering](phase-6-local.md)
7. [Match the remote worker](phase-7-worker.md)
8. [Switch the Reel path](phase-8-rollout.md)

[Verification and acceptance](testing.md)

## Implementation guidance

Use Poteto Mode and How before changing unfamiliar subsystems. Apply Remotion Best Practices to composition work. Use Nexus Auto for delegated work. Use Interrogate for disputed designs, Show Me Your Work for the comparison record, Unslop for prose and Deslop before commit. Use the Babysit workflow if a PR is opened.

Foundational Thinking puts timing before scene generation. Experience First requires a phone-size review of the densest diagrams. Sequence Work into Verifiable Units keeps the reference replay separate from integration. Prove It Works requires playback of the final MP4 through both render paths.
