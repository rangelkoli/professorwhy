import { bundle } from "@remotion/bundler";
import { renderMedia, selectComposition } from "@remotion/renderer";
import fs from "node:fs";
import path from "node:path";

const [propsPath, output, browser] = process.argv.slice(2);
if (!propsPath || !output) {
  console.error("usage: node render-template.mjs <props.json> <output.mp4> [chrome-path]");
  process.exit(2);
}

const started = Date.now();
const inputProps = JSON.parse(fs.readFileSync(propsPath, "utf-8"));
const entry = path.join(path.dirname(new URL(import.meta.url).pathname), "TemplateRoot.tsx");
const serveUrl = await bundle({
  entryPoint: entry,
  publicDir: path.join(path.dirname(path.resolve(propsPath)), "public"),
  webpackOverride: (config) => config,
});
const bundled = Date.now();
const browserExecutable = browser || null;
const composition = await selectComposition({
  serveUrl,
  id: "Reel",
  inputProps,
  browserExecutable,
});
const scale = Number(process.env.REEL_RENDER_SCALE || 0.5);
const concurrency = Number(process.env.REEL_RENDER_CONCURRENCY || 1);
await renderMedia({
  composition,
  serveUrl,
  inputProps,
  codec: "h264",
  outputLocation: path.resolve(output),
  browserExecutable,
  scale,
  concurrency,
  chromiumOptions: { gl: process.env.REEL_RENDER_GL || "angle" },
  imageFormat: "jpeg",
  jpegQuality: 80,
  crf: 26,
  x264Preset: "veryfast",
  timeoutInMilliseconds: 120000,
});
const rendered = Date.now();
console.log(
  JSON.stringify({
    output,
    width: Math.round(composition.width * scale),
    height: Math.round(composition.height * scale),
    frames: composition.durationInFrames,
    bundleMs: bundled - started,
    renderMs: rendered - bundled,
    totalMs: rendered - started,
  })
);
