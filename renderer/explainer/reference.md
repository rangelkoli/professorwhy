# Portrait reference

The source is Learn Anything's local Remotion run in `frontend/video-proto.local/runs/run1/work`. It used Remotion 4.0.549 at 1280×720. The port uses Professor Why's 4.0.550 packages and a 1080×1920 drawing area. The font is Shantell Sans under the [SIL Open Font License](OFL.txt).

Run this from the renderer directory. Supply the original work directory with its timing file and public voice clips.

```sh
npm run reference -- /path/to/run1/work ../recordings/portrait-explainer
```

Append `--stills` to produce only the 21 samples and contact sheet. The full run also verifies the H.264 and AAC streams, 2,237 video frames, frame rate, dimensions and duration. The fixture never runs for user lessons.

## Original SHA-256 checksums

```
dc4be372abd8a299ef57fa3874e80a9252bfbe4086d814941c2d74bef24ac767  src/kit.tsx
1f37ccaebeb61b939c90686549cf0f584899d6d1af2d73c3e333cfde52e5a1c4  src/Root.tsx
353388169ee4e0827bdce45a63d36dde2fa74fda008024a45653f5111375cb95  timing.json
f15631aba9746668ad895821c72db5825759fe0bddaa4da1e7ea33d0dc2d5477  public/ShantellSans.woff2
522fff753268a6fc42c04ce27f6c9a653afcbe97dd55202c2d6d72180569f2d7  out/rerender.mp4
```
