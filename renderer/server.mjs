import { spawn, execFile } from "node:child_process";
import { timingSafeEqual } from "node:crypto";
import fs from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import readline from "node:readline";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const run = promisify(execFile);
const here = path.dirname(fileURLToPath(import.meta.url));
const FPS = 24;
const TIMED_ENGINES = new Map([
  ["authored", { entry: "authored.json", fps: 30 }],
  ["storyboard", { entry: "story.json", fps: FPS }],
  ["explainer", { entry: "explainer.json", fps: 30 }],
]);
const MAX_BODY = 64 * 1024 * 1024;
const BASE64 = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

async function durationSeconds(file, exactWav = false) {
  try {
    if (exactWav) {
      const { stdout } = await run(
        "ffprobe",
        ["-v", "error", "-f", "wav", "-select_streams", "a:0", "-show_entries",
          "stream=duration_ts,time_base", "-of", "json", file],
        { timeout: 10_000 },
      );
      const { duration_ts, time_base } = JSON.parse(stdout).streams[0];
      const [numerator, denominator] = time_base.split("/").map(Number);
      return (duration_ts * numerator) / denominator;
    }
    const { stdout } = await run(
      "ffprobe",
      ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file],
      { timeout: 10_000 },
    );
    const seconds = Number.parseFloat(stdout.trim());
    return Number.isFinite(seconds) ? seconds : 0;
  } catch {
    return 0;
  }
}

async function fitAudio(file, ext, target) {
  const duration = await durationSeconds(file);
  if (duration <= 0 || target <= 0 || duration <= target) return [file, ext];
  const tempo = Math.min(duration / (target * 0.94), 1.35);
  if (tempo <= 1.02) return [file, ext];
  const fixed = path.join(path.dirname(file), `${path.parse(file).name}-fit.mp3`);
  try {
    await run(
      "ffmpeg",
      ["-y", "-loglevel", "error", "-i", file, "-filter:a", `atempo=${tempo.toFixed(3)}`, fixed],
      { timeout: 20_000 },
    );
    await fs.stat(fixed);
    await fs.rm(file, { force: true });
    return [fixed, "mp3"];
  } catch {
    return [file, ext];
  }
}

async function timeStoryboard(video, publicDir, audioFiles, fps) {
  const beats = [];
  let frame = 0;
  for (const [index, beat] of video.beats.entries()) {
    const audio = audioFiles[index];
    const exactWav = fps === 30 && audio.endsWith(".wav");
    const seconds = await durationSeconds(path.join(publicDir, audio), exactWav);
    if (!(seconds > 0 && seconds <= 15)) {
      throw new HttpError(400, `Invalid narration duration for beat ${index + 1}`);
    }
    beats.push({ ...beat, from: frame, audio });
    frame += Math.max(2 * fps, Math.ceil((seconds + 0.35) * fps));
  }
  if (frame > 90 * fps) throw new HttpError(400, "Shorten the narration to fit 90 seconds");
  return { ...video, fps, beats, durationInFrames: frame + Math.ceil((10 * fps) / FPS) };
}

function vttTime(seconds) {
  const ms = Math.max(0, Math.round(seconds * 1000));
  const pad = (n, width) => String(n).padStart(width, "0");
  return (
    `${pad(Math.floor(ms / 3_600_000), 2)}:${pad(Math.floor(ms / 60_000) % 60, 2)}:` +
    `${pad(Math.floor(ms / 1000) % 60, 2)}.${pad(ms % 1000, 3)}`
  );
}

function buildCaptions(video, fps) {
  const { beats } = video;
  const lines = ["WEBVTT", ""];
  beats.forEach((beat, index) => {
    const end = index + 1 < beats.length ? beats[index + 1].from / fps : video.durationInFrames / fps;
    lines.push(String(index + 1), `${vttTime(beat.from / fps)} --> ${vttTime(end)}`, beat.say, "");
  });
  return lines.join("\n");
}

function rootTsx(video, audioFiles) {
  const lines = [
    'import * as React from "react";',
    'import { AbsoluteFill, Audio, Composition, registerRoot, Sequence, staticFile } from "remotion";',
    'import { Reel } from "./Reel";',
    "",
    "const Host: React.FC = () => (",
    "  <AbsoluteFill>",
    "    <Reel />",
  ];
  const { beats, durationInFrames } = video;
  beats.forEach((beat, index) => {
    const audio = audioFiles[index];
    if (!audio) return;
    const end = index + 1 < beats.length ? beats[index + 1].from : durationInFrames;
    lines.push(
      `    <Sequence from={${beat.from}} durationInFrames={${Math.max(1, end - beat.from)}}>` +
        `<Audio src={staticFile("${audio}")} /></Sequence>`,
    );
  });
  lines.push(
    "  </AbsoluteFill>",
    ");",
    "",
    "const Root: React.FC = () => (",
    `  <Composition id="Reel" component={Host} durationInFrames={${durationInFrames}} ` +
      `fps={${FPS}} width={1080} height={1920} />`,
    ");",
    "registerRoot(Root);",
    "",
  );
  return lines.join("\n");
}

function killGroup(child) {
  try {
    process.kill(-child.pid, "SIGKILL");
  } catch {
    child.kill("SIGKILL");
  }
}

function renderProcess(entry, output, dir, story) {
  const args = [path.join(here, "render.mjs"), entry, output];
  if (process.env.REMOTION_BROWSER) args.push(process.env.REMOTION_BROWSER);
  return new Promise((resolve, reject) => {
    // Worker has no backend Python, so the optional vision review is off.
    const child = spawn(process.execPath, args, {
      cwd: here,
      detached: true,
      env: { ...process.env, REEL_VISION_MODEL: "" },
      stdio: ["ignore", "pipe", "pipe"],
    });
    const stderr = [];
    let timedOut = false;
    const timer = setTimeout(
      () => {
        timedOut = true;
        killGroup(child);
      },
      (story ? 480 : 240) * 1000,
    );
    readline.createInterface({ input: child.stdout }).on("line", (line) => {
      if (line.startsWith("{")) console.log(`reel_render ${line}`);
    });
    readline.createInterface({ input: child.stderr }).on("line", (line) => {
      stderr.push(line);
      if (stderr.length > 200) stderr.shift();
    });
    child.on("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on("close", async (code) => {
      clearTimeout(timer);
      if (timedOut) return reject(new Error("Remotion render timed out"));
      const produced = await fs.stat(output).then(() => true, () => false);
      if (code === 0 && produced) return resolve();
      const text = stderr.join("\n");
      const detail = text.match(/(?:Beat [0-9]+: |Visual review: )[^\n]{1,600}/);
      const tail = (detail ? detail[0] : text.slice(-800)).replaceAll(dir, "<job>");
      reject(new Error(`Remotion render failed: ${tail}`));
    });
  });
}

async function checkStoryMotion(output, video) {
  let stderr;
  try {
    ({ stderr } = await run(
      "ffmpeg",
      [
        "-nostdin", "-hide_banner", "-i", output, "-an", "-vf",
        "fps=6,scale=270:480,crop=220:270:25:105,freezedetect=n=-48dB:d=3", "-f", "null", "-",
      ],
      { timeout: 45_000, maxBuffer: 64 * 1024 * 1024 },
    ));
  } catch (error) {
    if (error.code === "ENOENT") return console.warn("Motion audit skipped because ffmpeg is missing");
    throw new Error(`Motion audit failed: ${String(error.stderr ?? error.message).slice(-300)}`);
  }
  const match = stderr.match(/freeze_start: ([0-9.]+)/);
  if (match) {
    const frame = Number(match[1]) * video.fps;
    const beat = video.beats.filter((b) => b.from <= frame).length;
    throw new Error(`Beat ${beat} holds still for 3 seconds. Shorten it or use a visible action.`);
  }
}

function validate(body) {
  const bad = (message) => new HttpError(400, message);
  if (!body || typeof body !== "object" || Array.isArray(body)) throw bad("body must be an object");
  const { engine, video, audio } = body;
  if (!TIMED_ENGINES.has(engine) && engine !== "legacy") {
    throw bad("engine must be authored, storyboard, explainer, or legacy");
  }
  if (!video || typeof video !== "object" || Array.isArray(video)) throw bad("video must be an object");
  if (!Array.isArray(audio)) throw bad("audio must be an array");
  const { beats } = video;
  if (!Array.isArray(beats) || beats.length === 0) throw bad("video.beats must be a non-empty array");
  if (audio.length !== beats.length) throw bad("audio must have one entry per beat");
  beats.forEach((beat, index) => {
    if (!beat || typeof beat.say !== "string") throw bad(`beat ${index + 1} needs a say line`);
    if (engine === "legacy" && !Number.isInteger(beat.from)) throw bad(`beat ${index + 1} needs a from frame`);
  });
  if (engine === "authored") {
    if (typeof video.code !== "string" || !video.code.trim() || video.code.length > 60000) {
      throw bad("authored video needs scene code up to 60000 characters");
    }
    if (video.fps !== 30 || !Number.isInteger(video.durationInFrames) || beats.length > 45) {
      throw bad("invalid authored video timing");
    }
    let scene = -1;
    for (const [i, beat] of beats.entries()) {
      if (!Number.isInteger(beat.scene) || beat.scene < 0 || beat.scene < scene || beat.scene > scene + 1) {
        throw bad(`beat ${i + 1} needs a contiguous scene index`);
      }
      scene = beat.scene;
    }
  }
  if (engine === "legacy") {
    if (typeof video.code !== "string") throw bad("legacy video needs code");
    if (!Number.isInteger(video.durationInFrames)) throw bad("legacy video needs durationInFrames");
  }
  audio.forEach((entry, index) => {
    if (entry === null) {
      if (engine !== "legacy") throw bad(`Missing voice for beat ${index + 1}`);
      return;
    }
    const ok =
      entry && typeof entry.data === "string" && ["wav", "mp3"].includes(entry.ext) &&
      entry.data.length > 0 && BASE64.test(entry.data);
    if (!ok) throw bad(`Invalid audio for beat ${index + 1}`);
  });
  return { engine, video, audio };
}

async function writeAudio(publicDir, audio) {
  const files = [];
  for (const [index, entry] of audio.entries()) {
    if (entry === null) {
      files.push(null);
      continue;
    }
    const name = `voice-${index}.${entry.ext}`;
    await fs.writeFile(path.join(publicDir, name), Buffer.from(entry.data, "base64"));
    files.push(name);
  }
  return files;
}

async function renderJob({ engine, video, audio }) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "reel-"));
  try {
    const publicDir = path.join(dir, "public");
    await fs.mkdir(publicDir);
    const story = TIMED_ENGINES.get(engine);
    let audioFiles = await writeAudio(publicDir, audio);
    let timed = video;
    let entry;
    if (story) {
      timed = await timeStoryboard({ ...video, engine }, publicDir, audioFiles, story.fps);
      if (engine === "authored" && (timed.durationInFrames !== video.durationInFrames ||
          timed.beats.some((beat, i) => beat.from !== video.beats[i].from))) {
        throw new HttpError(400, "Authored scene timing does not match the supplied narration");
      }
      entry = path.join(dir, story.entry);
      await fs.writeFile(entry, JSON.stringify(timed));
    } else {
      await fs.writeFile(path.join(dir, "Reel.tsx"), video.code);
      await fs.copyFile(path.join(here, "kit.tsx"), path.join(dir, "kit.tsx"));
      const { beats, durationInFrames } = video;
      audioFiles = await Promise.all(
        audioFiles.map(async (name, index) => {
          if (!name) return null;
          const ext = path.extname(name).slice(1);
          const next = index + 1 < beats.length ? beats[index + 1].from : durationInFrames;
          const gap = Math.max(0.5, (next - beats[index].from) / FPS);
          const [fitted, fittedExt] = await fitAudio(path.join(publicDir, name), ext, gap);
          if (fitted === path.join(publicDir, name)) return name;
          const final = `voice-${index}.${fittedExt}`;
          await fs.rename(fitted, path.join(publicDir, final));
          return final;
        }),
      );
      entry = path.join(dir, "root.tsx");
      await fs.writeFile(entry, rootTsx(video, audioFiles));
    }
    const captions = buildCaptions(timed, story?.fps ?? FPS);
    await fs.writeFile(path.join(dir, "captions.vtt"), captions);
    const output = path.join(dir, "reel.mp4");
    await renderProcess(entry, output, dir, story);
    if (story) await checkStoryMotion(output, timed);
    const meta = { ...timed, engine };
    if (engine === "authored") delete meta.code;
    return { meta, captions, mp4: await fs.readFile(output) };
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}

function authorized(req) {
  const expected = process.env.RENDER_TOKEN;
  if (!expected) return true;
  const given = Buffer.from(String(req.headers["x-render-token"] ?? ""));
  const want = Buffer.from(expected);
  return given.length === want.length && timingSafeEqual(given, want);
}

async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY) throw new HttpError(413, "request body too large");
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new HttpError(400, "body must be valid JSON");
  }
}

function sendJson(res, status, body) {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
}

async function handleRender(req, res) {
  if (!authorized(req)) throw new HttpError(401, "unauthorized");
  const declared = Number(req.headers["content-length"]);
  if (declared > MAX_BODY) throw new HttpError(413, "request body too large");
  const result = await renderJob(validate(await readBody(req)));
  const header = Buffer.from(JSON.stringify({ meta: result.meta, captions: result.captions }), "utf8");
  const length = Buffer.alloc(4);
  length.writeUInt32BE(header.length);
  res.writeHead(200, { "content-type": "application/x-reel-bundle" });
  res.end(Buffer.concat([length, header, result.mp4]));
}

const server = http.createServer(async (req, res) => {
  try {
    if (req.method === "GET" && req.url === "/health") return sendJson(res, 200, { ok: true });
    if (req.method === "POST" && req.url === "/render") return await handleRender(req, res);
    sendJson(res, 404, { error: "not found" });
  } catch (error) {
    const status = error instanceof HttpError ? error.status : 500;
    console.error(error.stack ?? error);
    if (res.headersSent) return res.destroy();
    if (status === 413) res.setHeader("connection", "close");
    sendJson(res, status, { error: error.message });
  }
});

for (const event of ["uncaughtException", "unhandledRejection"]) {
  process.on(event, (error) => console.error(event, error?.stack ?? error));
}
process.on("SIGTERM", () => server.close(() => process.exit(0)));

server.requestTimeout = 0;
const port = process.env.PORT === "0" ? 0 : Number(process.env.PORT) || 8080;
server.listen(port, () => console.log(`reel worker listening on ${server.address().port}`));
