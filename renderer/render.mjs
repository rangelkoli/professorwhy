import { bundle } from "@remotion/bundler";
import {
  openBrowser,
  renderMedia,
  renderFrames,
  renderStill,
  selectComposition,
} from "@remotion/renderer";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import { execFileSync, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { validateAuthoredCode } from "./authored-guard.mjs";
import {
  authoredInputProps,
  authoredPreviewProps,
  authoredSampleFrames,
  parseAuthoredInput,
} from "./explainer/authored-timing.mjs";

const [entry, output, ...options] = process.argv.slice(2);
if (!entry || !output) {
  console.error(
    "usage: node render.mjs <entry.tsx|story.json|explainer.json|authored.json> <output.mp4> [chrome-path]",
  );
  process.exit(2);
}

const started = Date.now();
const resolvedEntry = fs.realpathSync(path.resolve(entry));
const jobDir = fs.realpathSync(path.dirname(resolvedEntry));
const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const parallelism = os.availableParallelism();
const timedEntries = new Map([
  ["story.json", { kind: "story", root: "story/Root.tsx", concurrency: parallelism }],
  ["explainer.json", {
    kind: "explainer",
    root: "explainer/Root.tsx",
    font: "explainer/ShantellSans.woff2",
    concurrency: Math.min(parallelism, 4),
    scale: 1,
  }],
  ["authored.json", {
    kind: "authored",
    root: "explainer/AuthoredRoot.tsx",
    font: "explainer/ShantellSans.woff2",
    concurrency: Math.min(parallelism, 4),
    scale: 1,
  }],
]);
const timedEntry = timedEntries.get(path.basename(resolvedEntry));
const source = timedEntry ? JSON.parse(fs.readFileSync(resolvedEntry, "utf8")) : null;
const authored = timedEntry?.kind === "authored" ? parseAuthoredInput(source) : null;
const story = timedEntry && timedEntry.kind !== "authored" ? source : null;
const inputProps = authored ? authoredInputProps(authored) : story ? { story } : {};
const previewProps = authored ? authoredPreviewProps(authored) : story ? { story, preview: true } : null;
const previewOnly = Boolean(timedEntry) && options.includes("--preview-only");
const browser = options.find((option) => option !== "--preview-only") || null;
const concurrency = Number(process.env.REEL_RENDER_CONCURRENCY || timedEntry?.concurrency || 1);
const publicDir = path.join(jobDir, "public");
if (timedEntry?.font) {
  fs.mkdirSync(publicDir, { recursive: true });
  fs.copyFileSync(path.join(scriptDir, timedEntry.font), path.join(publicDir, path.basename(timedEntry.font)));
}
const guardLoader = path.join(scriptDir, "guard-loader.cjs");
const rendererNodeModules = path.join(scriptDir, "node_modules");
const explainerDir = path.join(scriptDir, "explainer");
const generatedPath = authored ? path.join(jobDir, "Generated.tsx") : null;
if (authored) {
  validateAuthoredCode(authored.code, authored.timing.scenes.length);
  fs.writeFileSync(generatedPath, authored.code, "utf8");
}

function legacyWebpackOverride(config) {
  return {
    ...config,
    module: {
      ...config.module,
      rules: [
        ...(config.module?.rules ?? []),
        {
          test: /\.[cm]?[jt]sx?$/,
          include: jobDir,
          enforce: "pre",
          use: [{ loader: guardLoader }],
          parser: {
            requireContext: false,
            importMetaContext: false,
            commonjs: false,
            amd: false,
            system: false,
            url: false,
            worker: false,
          },
        },
      ],
    },
  };
}

function aliasEntries(alias) {
  if (!alias) return [];
  if (Array.isArray(alias)) return alias;
  return Object.entries(alias).map(([name, target]) => {
    const exact = name.endsWith("$");
    return {
      name: exact ? name.slice(0, -1) : name,
      alias: target,
      onlyModule: exact,
    };
  });
}

function authoredWebpackOverride(config) {
  const resolve = config.resolve ?? {};
  const authoredAliases = [
    { name: path.join(explainerDir, "Generated"), alias: generatedPath, onlyModule: true },
    { name: "./kit", alias: path.join(explainerDir, "kit.tsx"), onlyModule: true },
  ];
  return {
    ...config,
    resolve: {
      ...resolve,
      alias: [...authoredAliases, ...aliasEntries(resolve.alias)],
      modules: [rendererNodeModules, ...(resolve.modules ?? ["node_modules"])],
    },
    module: {
      ...config.module,
      rules: [
        ...(config.module?.rules ?? []),
        {
          test: /\.[cm]?[jt]sx?$/,
          include: generatedPath,
          parser: {
            requireContext: false,
            importMetaContext: false,
            commonjs: false,
            amd: false,
            system: false,
            url: false,
            worker: false,
            import: false,
            importMeta: false,
          },
        },
      ],
    },
  };
}

const serveUrl = await bundle({
  entryPoint: timedEntry ? path.join(scriptDir, timedEntry.root) : resolvedEntry,
  publicDir,
  enableCaching: true,
  symlinkPublicDir: true,
  webpackOverride: (config) =>
    authored
      ? authoredWebpackOverride(config)
      : timedEntry
        ? config
        : legacyWebpackOverride(config),
});
const bundled = Date.now();
const browserExecutable = browser || null;
const renderPort = await new Promise((resolve, reject) => {
  const server = net.createServer();
  server.once("error", reject);
  server.listen(0, "127.0.0.1", () => {
    const address = server.address();
    server.close((err) => (err ? reject(err) : resolve(address.port)));
  });
});
const chromiumOptions = {
  gl: process.env.REEL_RENDER_GL || "angle",
  flags: {
    "no-proxy-server": false,
    "proxy-server": "127.0.0.1:9",
    "proxy-bypass-list": `<-loopback>;localhost:${renderPort};127.0.0.1:${renderPort};[::1]:${renderPort}`,
    "force-webrtc-ip-handling-policy": "disable_non_proxied_udp",
  },
};
const browserInstance = await openBrowser("chrome", {
  browserExecutable,
  chromiumOptions,
});
async function render() {
  let composition;
  let rendered;
  composition = await selectComposition({
    serveUrl,
    id: "Reel",
    inputProps,
    port: renderPort,
    puppeteerInstance: browserInstance,
  });
  const frames = composition.durationInFrames;
  const authoredSamples = authored ? authoredSampleFrames(authored.timing) : null;
  const smokeFrames = authored
    ? authoredSamples.smoke
    : story
      ? story.beats.map((beat, i) =>
          Math.floor(
            beat.from + 0.65 * ((story.beats[i + 1]?.from ?? frames) - beat.from),
          ),
        )
      : [Math.floor(frames * 0.2), Math.floor(frames / 2), frames - 1];
  const stills = smokeFrames.map((frame) =>
    path.join(jobDir, `smoke-${frame}.jpeg`),
  );
  let reviewEntry = resolvedEntry;
  if (!previewOnly && authored && process.env.REEL_VISION_MODEL) {
    reviewEntry = path.join(jobDir, "authored-review.json");
    fs.writeFileSync(reviewEntry, JSON.stringify({ title: authored.title, beats: source.beats }), "utf8");
  }
  try {
    if (authored) {
      await renderFrames({
        composition: { ...composition, props: previewProps },
        serveUrl,
        frames: authoredSamples.preview,
        inputProps: previewProps,
        outputDir: null,
        port: renderPort,
        scale: 1 / 3,
        concurrency,
        imageFormat: "jpeg",
        jpegQuality: 84,
        puppeteerInstance: browserInstance,
        onStart: () => {},
        onFrameUpdate: () => {},
        onFrameBuffer: (buffer, frame) => {
          const i = smokeFrames.indexOf(frame);
          if (i !== -1) fs.writeFileSync(stills[i], buffer);
        },
      });
    } else if (story) {
      const samples = story.beats.flatMap((beat, i) => [
        Math.floor(
          beat.from + 0.28 * ((story.beats[i + 1]?.from ?? frames) - beat.from),
        ),
        smokeFrames[i],
      ]);
      await renderFrames({
        composition: { ...composition, props: previewProps },
        serveUrl,
        frames: samples,
        inputProps: previewProps,
        outputDir: null,
        port: renderPort,
        scale: 1 / 3,
        concurrency,
        imageFormat: "jpeg",
        jpegQuality: 84,
        puppeteerInstance: browserInstance,
        onStart: () => {},
        onFrameUpdate: () => {},
        onFrameBuffer: (buffer, frame) => {
          const i = smokeFrames.indexOf(frame);
          if (i !== -1) fs.writeFileSync(stills[i], buffer);
        },
      });
    } else {
      for (const [i, frame] of smokeFrames.entries()) {
        await renderStill({
          composition,
          serveUrl,
          frame,
          output: stills[i],
          port: renderPort,
          imageFormat: "jpeg",
          jpegQuality: 70,
          puppeteerInstance: browserInstance,
        });
      }
    }
    if (!previewOnly && (story || authored) && process.env.REEL_VISION_MODEL) {
      try {
        execFileSync(
          process.env.REEL_PYTHON || "python3",
          ["-m", "app.story_vision", reviewEntry, ...stills],
          {
            cwd: path.resolve(scriptDir, "../backend"),
            timeout: 90000,
            stdio: "pipe",
          },
        );
      } catch (error) {
        if (error.status === 2)
          throw new Error(
            "Visual review: " + error.stderr.toString().trim().slice(-500),
          );
        throw new Error("Vision reviewer unavailable");
      }
    }
  } finally {
    if (!previewOnly) {
      for (const file of stills) fs.rmSync(file, { force: true });
      if (authored) fs.rmSync(path.join(jobDir, "authored-review.json"), { force: true });
    }
  }
  if (previewOnly) return;
  if (authored) await auditMotion(composition, frames);
  const smoke = Date.now();
  const scale = timedEntry?.scale ?? Number(process.env.REEL_RENDER_SCALE || 0.5);
  let lastPrint = 0;
  await renderMedia({
    composition,
    serveUrl,
    codec: "h264",
    inputProps,
    outputLocation: path.resolve(output),
    port: renderPort,
    scale,
    concurrency,
    puppeteerInstance: browserInstance,
    imageFormat: "jpeg",
    jpegQuality: story || authored ? 94 : 80,
    crf: story || authored ? 18 : 26,
    x264Preset: "veryfast",
    timeoutInMilliseconds: 120000,
    onProgress: ({ progress }) => {
      const now = Date.now();
      if (now - lastPrint > 250) {
        lastPrint = now;
        console.log(`PROGRESS ${progress.toFixed(3)}`);
      }
    },
  });
  rendered = Date.now();
  console.log(
    JSON.stringify({
      output,
      width: Math.round(composition.width * scale),
      height: Math.round(composition.height * scale),
      frames,
      bundleMs: bundled - started,
      smokeMs: smoke - bundled,
      renderMs: rendered - smoke,
      totalMs: rendered - started,
    }),
  );
}
// Same sampling as the backend audit (6 fps, 270x480, centre crop), so a still scene fails before the full encode.
async function auditMotion(composition, frames) {
  const draftDir = fs.mkdtempSync(path.join(jobDir, "draft-"));
  try {
    const sampled = Array.from({ length: Math.ceil(frames / 5) }, (_, i) => i * 5);
    await renderFrames({
      composition,
      serveUrl,
      frames: sampled,
      inputProps,
      outputDir: null,
      port: renderPort,
      scale: 1 / 4,
      concurrency,
      imageFormat: "jpeg",
      jpegQuality: 90,
      puppeteerInstance: browserInstance,
      onStart: () => {},
      onFrameUpdate: () => {},
      onFrameBuffer: (buffer, frame) => {
        fs.writeFileSync(path.join(draftDir, `${String(frame / 5).padStart(5, "0")}.jpeg`), buffer);
      },
    });
    const { stderr } = spawnSync("ffmpeg", [
      "-nostdin", "-hide_banner", "-framerate", "6", "-i", path.join(draftDir, "%05d.jpeg"),
      "-vf", "crop=220:270:25:105,freezedetect=n=-47dB:d=3", "-f", "null", "-",
    ], { encoding: "utf8" });
    const starts = [...stderr.matchAll(/freeze_start: ([0-9.]+)/g)].map((m) => Number(m[1]));
    if (!starts.length) return;
    const ends = [...stderr.matchAll(/freeze_end: ([0-9.]+)/g)].map((m) => Number(m[1]));
    const offsets = authored.timing.scenes.map((_, i) =>
      authored.timing.scenes.slice(0, i).reduce((sum, scene) => sum + scene.frames, 0));
    const spans = starts.map((start, i) => {
      const from = Math.round(start * 30);
      const to = Math.round((ends[i] ?? frames / 30) * 30);
      const scene = offsets.findLastIndex((offset) => offset <= from);
      return `Scene${scene + 1} local frames ${from - offsets[scene]} to ${to - offsets[scene]}`;
    });
    throw new Error(
      "Visual review: Beat motion: the middle of the frame, y 420 to 1500, holds still in " +
        spans.join("; ") +
        ". Keep timing unchanged and add continuous visible motion there, such as flowing particles or a moving arrow.",
    );
  } finally {
    fs.rmSync(draftDir, { recursive: true, force: true });
  }
}

try {
  await render();
} finally {
  await browserInstance.close({ silent: true }).catch(() => {});
  fs.rmSync(serveUrl, { recursive: true, force: true });
}
