import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import readline from "node:readline";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

function voice(seconds) {
  const rate = 8000;
  const samples = rate * seconds;
  const wav = Buffer.alloc(44 + samples, 128);
  wav.write("RIFF", 0);
  wav.writeUInt32LE(36 + samples, 4);
  wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(rate, 24);
  wav.writeUInt32LE(rate, 28);
  wav.writeUInt16LE(1, 32);
  wav.writeUInt16LE(8, 34);
  wav.write("data", 36);
  wav.writeUInt32LE(samples, 40);
  return { ext: "wav", data: wav.toString("base64") };
}

const beat = {
  say: "The switch opens.",
  caption: "The switch opens",
  heading: "Open switch",
  format: "simulation",
  action: "draw",
  objects: [{ asset: "battery", label: "Battery" }],
};
const explainer = (audio) => ({
  engine: "explainer",
  video: { title: "Switches", beats: audio.map(() => beat) },
  audio,
});

test("remote render worker validates explainer requests before starting Remotion", { timeout: 20_000 }, async (t) => {
  const worker = spawn(process.execPath, [fileURLToPath(new URL("server.mjs", import.meta.url))], {
    env: { ...process.env, PORT: "0", RENDER_TOKEN: "worker-test" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  const lines = readline.createInterface({ input: worker.stdout });
  const exited = once(worker, "exit");
  t.after(async () => {
    if (worker.exitCode === null && worker.signalCode === null) worker.kill();
    await exited;
  });
  worker.stderr.resume();
  const line = await Promise.race([
    once(lines, "line").then(([value]) => value),
    exited.then(([code]) => assert.fail(`Worker exited before listening (${code})`)),
  ]);
  const port = Number(line.match(/listening on (\d+)/)?.[1]);
  assert.ok(port > 0, line);
  const url = `http://127.0.0.1:${port}`;
  const post = async (body, token = "worker-test") => {
    const response = await fetch(`${url}/render`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-render-token": token },
      body: JSON.stringify(body),
    });
    return [response.status, (await response.json()).error];
  };

  assert.deepEqual(await (await fetch(`${url}/health`)).json(), { ok: true });
  await t.test("requires auth", async () => {
    assert.deepEqual(await post(explainer([null]), "wrong-token"), [401, "unauthorized"]);
  });
  await t.test("validates engine and beat count", async () => {
    const job = explainer([null]);
    assert.deepEqual(await post({ ...job, engine: "unknown" }), [400, "engine must be authored, storyboard, explainer, or legacy"]);
    assert.deepEqual(await post({ ...job, audio: [] }), [400, "audio must have one entry per beat"]);
  });
  await t.test("requires one valid narration per beat", async () => {
    assert.deepEqual(await post(explainer([null])), [400, "Missing voice for beat 1"]);
    assert.deepEqual(await post(explainer([{ ext: "wav", data: "!" }])), [400, "Invalid audio for beat 1"]);
    assert.deepEqual(await post(explainer([{ ext: "wav", data: "AAAA" }])), [400, "Invalid narration duration for beat 1"]);
  });
  await t.test("enforces measured narration limits", async () => {
    assert.deepEqual(await post(explainer([voice(16)])), [400, "Invalid narration duration for beat 1"]);
    assert.deepEqual(await post(explainer(Array(7).fill(voice(13)))), [400, "Shorten the narration to fit 90 seconds"]);
  });
  await t.test("rejects invalid authored jobs before bundling", async () => {
    const job = {
      engine: "authored",
      video: { title: "Switch", fps: 30, durationInFrames: 73, beats: [{ say: "Open.", scene: 0, from: 0 }] },
      audio: [voice(1)],
    };
    assert.deepEqual(await post(job), [400, "authored video needs scene code up to 60000 characters"]);
    job.video.code = "export const scenes = []";
    job.video.beats[0].scene = 1;
    assert.deepEqual(await post(job), [400, "beat 1 needs a contiguous scene index"]);
    job.video.beats[0].scene = 0;
    job.video.beats[0].from = 1;
    assert.deepEqual(await post(job), [400, "Authored scene timing does not match the supplied narration"]);
  });
  await t.test("preserves storyboard and legacy validation", async () => {
    const job = explainer([null]);
    assert.deepEqual(await post({ ...job, engine: "storyboard" }), [400, "Missing voice for beat 1"]);
    assert.deepEqual(await post({ ...job, engine: "legacy" }), [400, "beat 1 needs a from frame"]);
  });
});
