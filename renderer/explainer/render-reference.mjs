import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { bundle } from "@remotion/bundler";
import { renderFrames, renderMedia, selectComposition } from "@remotion/renderer";

const here = path.dirname(fileURLToPath(import.meta.url));
const [source, destination, mode] = process.argv.slice(2);
if (!source || !destination) throw new Error("Expected reference work directory and output directory");
const timing = JSON.parse(fs.readFileSync(path.join(source, "timing.json"), "utf8"));
const publicDir = path.resolve(source, "public");
assert.equal(timing.fps, 30);
assert.equal(timing.frames, 2237);
assert.equal(timing.scenes.length, 7);
assert.ok(fs.readFileSync(path.join(publicDir, "ShantellSans.woff2")).equals(
  fs.readFileSync(path.join(here, "ShantellSans.woff2"))));
const frames = [];
let offset = 0;
for (const scene of timing.scenes) {
  let end = 0;
  for (const line of scene.sentences) {
    assert.ok(line.startFrame >= end && line.frames > 0);
    end = line.startFrame + line.frames;
    assert.ok(end <= scene.frames);
    fs.accessSync(path.join(publicDir, line.file));
  }
  for (const fraction of [0.2, 0.55, 0.94]) frames.push(offset + Math.floor(fraction * scene.frames));
  offset += scene.frames;
}
assert.equal(offset, timing.frames);
fs.mkdirSync(destination, { recursive: true });
const serveUrl = await bundle({ entryPoint: path.join(here, "ReferenceRoot.tsx"), publicDir });
try {
  const inputProps = { timing };
  const composition = await selectComposition({ serveUrl, inputProps, id: "Explainer" });
  const options = { serveUrl, inputProps, composition, concurrency: Number(process.env.REEL_RENDER_CONCURRENCY || 4) };
  await renderFrames({
    ...options, frames, outputDir: null, imageFormat: "jpeg", scale: 1 / 3,
    onStart() {}, onFrameUpdate() {},
    onFrameBuffer(buffer, frame) {
      fs.writeFileSync(path.join(destination, `sample-${frames.indexOf(frame)}.jpg`), buffer);
    },
  });
  execFileSync("ffmpeg", ["-loglevel", "error", "-y", "-i", path.join(destination, "sample-%d.jpg"),
    "-vf", "scale=216:384,tile=3x7", "-frames:v", "1", path.join(destination, "sheet.jpg")]);
  if (mode !== "--stills") {
    const outputLocation = path.resolve(destination, "binary-search.mp4");
    let last = -1;
    await renderMedia({
      ...options, outputLocation, codec: "h264", audioCodec: "aac", crf: 18, x264Preset: "veryfast",
      onProgress({ progress }) {
        const percent = Math.floor(progress * 20) * 5;
        if (percent > last) console.log(`${last = percent}%`);
      },
    });
    const { streams } = JSON.parse(execFileSync("ffprobe", ["-v", "error", "-show_streams", "-of", "json", outputLocation]));
    const video = streams.find(s => s.codec_type === "video");
    assert.deepEqual([video.codec_name, video.width, video.height, video.r_frame_rate, Number(video.nb_frames)],
      ["h264", 1080, 1920, "30/1", timing.frames]);
    const audio = streams.find(s => s.codec_type === "audio");
    assert.equal(audio.codec_name, "aac");
    assert.ok(Math.abs(Number(audio.duration) - Number(video.duration)) <= 1 / timing.fps);
  }
} finally {
  fs.rmSync(serveUrl, { recursive: true, force: true });
}
