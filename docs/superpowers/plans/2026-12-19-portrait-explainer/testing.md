# Verification and acceptance

[Overview](overview.md)

Run applicable checks at each phase. Stop at the first failed check.

- From backend, run `.venv/bin/python -m pytest tests/test_reel.py tests/test_reel_video.py`. Add coverage for the explainer engine, timing, cache and worker contract. Run the full backend suite before switching defaults.
- From renderer, run `npm ci`. Add a focused TypeScript configuration and fixture test command for the explainer. Run type checks, fixture tests and the repository lint checks where configured. The current renderer package only defines a start script.
- From the repository root, run `docker build -t professorwhy-reels renderer`. Exercise the authenticated worker locally with the same payload as the local renderer. Use `ffprobe -v error -show_streams -show_format video.mp4` on each output.
- Use the CLI and browser control skills where installed. This session lacks control-cli and control-ui. Use the terminal and browser playback checks directly when unavailable.

## Release criteria

Keep a comparison sheet for all seven scenes and record audio offsets, duration, frame rate, resolution, peak memory and elapsed time. The original video stream lasts 74.5667 seconds. With the same clips, allow one frame of drift. New lessons follow their own narration. Check a fresh lesson through the actual Reel player at phone size. Confirm the selected engine produced the file and captions remain readable. Do not switch defaults if the worker times out, the font falls back, or any reveal is obscured.
