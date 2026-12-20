# Reel render worker

Renders reel videos for the FastAPI backend. `POST /render` takes `{engine, video, audio}` and returns `application/x-reel-bundle`: a 4-byte big-endian length, that many bytes of JSON `{meta, captions}`, then the MP4. `GET /health` returns `{"ok":true}`.

## Portrait explainers

The backend defaults to `REEL_GENERATOR=authored`. The first model pass writes a script with a visual plan for each scene. The backend synthesizes each sentence and measures its duration. The second pass writes a TSX module for this lesson. Scene components share the [drawing kit](explainer/kit.tsx) and receive sentence offsets relative to their own start.

The host owns the timeline, narration, captions and video settings. Both render paths use 1080×1920 at 30 fps. The worker checks timing against the uploaded audio. The renderer validates generated source and samples preview frames before encoding. Failed checks go back to the author with the same narration. A failed authored job never publishes a preset video.

Update the worker before enabling the new backend in a remote environment. Set `REEL_GENERATOR=explainer` to use preset diagrams, `storyboard` for the older storyboard renderer or `legacy` for the original Reel component. Changing the selected engine invalidates cached videos. Inspect the engine in the job metadata to confirm which one rendered the file.

Run `npm run typecheck` and `npm test` here. The [reference replay](explainer/reference.md) renders the seven binary search scenes from the original local fixture. Generated lessons do not depend on that checkout.

## Deploy to Fly.io

```sh
cd renderer
fly launch --no-deploy --copy-config --name professorwhy-reels
fly secrets set RENDER_TOKEN=<long-random-secret>
fly deploy
```

Then point the backend at it:

```sh
REEL_WORKER_URL=https://professorwhy-reels.fly.dev
REEL_WORKER_TOKEN=<same secret>
```

The service is public, so `RENDER_TOKEN` is the only gate. Always set it in production.

`fly.toml` stops idle machines and starts them on the next request, with one request at a time per machine. Fly's free allowance is about $5 a month, and autostop keeps an idle worker from using it. 1GB of memory is tight for Chrome plus ffmpeg, so `fly.toml` asks for 2gb.

## Test locally

```sh
docker build -t professorwhy-reels renderer
docker run --rm -p 8080:8080 -e RENDER_TOKEN=dev professorwhy-reels
curl localhost:8080/health
```

Or without Docker: `cd renderer && npm ci && npm start` (needs `ffmpeg` on PATH).

## Environment

| Variable | Purpose |
| --- | --- |
| `PORT` | Listen port, default 8080. |
| `RENDER_TOKEN` | Required `x-render-token` header value. Unset allows all requests (local dev only). |
| `REMOTION_BROWSER` | Path to a Chrome executable. Default is the one baked into the image. |
| `REEL_RENDER_SCALE` | Storyboard and legacy output scale. Defaults to `0.5` for 540x960 storyboards. Set `1` for 1080x1920. |
| `REEL_RENDER_CONCURRENCY`, `REEL_RENDER_GL` | Parallelism (storyboards default to the CPU core count) and WebGL backend. |

## Notes

- Each request renders in a fresh temp dir on the machine's ephemeral disk and removes it afterwards. Nothing persists across restarts.
- The optional vision review is skipped here (`REEL_VISION_MODEL` is forced empty) because the worker has no backend Python.
- `renderer/kit.tsx` is the helper module legacy reels import as `./kit`. The local backend renderer reads the same file.
