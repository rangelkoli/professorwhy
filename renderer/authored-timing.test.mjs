import assert from "node:assert/strict";
import { test } from "node:test";
import {
  authoredInputProps,
  authoredPreviewProps,
  authoredSampleFrames,
  parseAuthoredInput,
} from "./explainer/authored-timing.mjs";

function authored(overrides = {}) {
  return {
    engine: "authored",
    title: "Cells",
    code: 'export const scenes = [Scene0, Scene1];',
    fps: 30,
    durationInFrames: 90,
    beats: [
      { scene: 0, visual: "cell", say: "A cell has parts.", from: 0, audio: "voice-0.wav" },
      { scene: 0, visual: "nucleus", say: "The nucleus holds DNA.", from: 24, audio: "voice-1.wav" },
      { scene: 1, visual: "wall", say: "A wall protects it.", from: 54, audio: "voice-2.wav" },
    ],
    ...overrides,
  };
}

test("groups contiguous beats into SceneTiming with relative sentence starts", () => {
  const parsed = parseAuthoredInput(authored());
  assert.deepEqual(parsed.timing, {
    fps: 30,
    frames: 90,
    scenes: [
      {
        id: "0",
        frames: 54,
        sentences: [
          { text: "A cell has parts.", file: "voice-0.wav", startFrame: 0, frames: 24 },
          { text: "The nucleus holds DNA.", file: "voice-1.wav", startFrame: 24, frames: 30 },
        ],
      },
      {
        id: "1",
        frames: 36,
        sentences: [
          { text: "A wall protects it.", file: "voice-2.wav", startFrame: 0, frames: 36 },
        ],
      },
    ],
  });
});

test("render props exclude generated code", () => {
  const parsed = parseAuthoredInput(authored());
  assert.deepEqual(authoredInputProps(parsed), { timing: parsed.timing, title: "Cells" });
  assert.deepEqual(authoredPreviewProps(parsed), { timing: parsed.timing, title: "Cells", preview: true });
  assert.equal("code" in authoredInputProps(parsed), false);
  assert.equal("code" in authoredPreviewProps(parsed), false);
});

test("preview and smoke samples include late holds", () => {
  const parsed = parseAuthoredInput(authored());
  const samples = authoredSampleFrames(parsed.timing);
  assert.deepEqual(samples.smoke, [23, 53, 89]);
  assert.deepEqual(samples.preview, [6, 15, 23, 32, 43, 53, 64, 77, 89]);
  assert.ok(samples.preview.every((frame) => frame >= 0 && frame < parsed.timing.frames));
});

test("rejects malformed authored input at the boundary", () => {
  assert.throws(() => parseAuthoredInput({ ...authored(), fps: 24 }), /fps must be 30/);
  assert.throws(
    () => parseAuthoredInput(authored({ beats: [{ scene: 1, visual: "x", say: "x", from: 0, audio: "a.wav" }] })),
    /scene indices must start at 0/,
  );
  assert.throws(
    () =>
      parseAuthoredInput(
        authored({
          beats: [
            { scene: 0, visual: "x", say: "x", from: 0, audio: "a.wav" },
            { scene: 2, visual: "x", say: "x", from: 20, audio: "b.wav" },
          ],
        }),
      ),
    /scene indices must be contiguous/,
  );
  assert.throws(
    () =>
      parseAuthoredInput(
        authored({ beats: [{ scene: 0, visual: "x", say: "x", from: 10, audio: "a.wav" }] }),
      ),
    /first beat must start at frame 0/,
  );
  assert.throws(
    () =>
      parseAuthoredInput(
        authored({ beats: [{ scene: 0, visual: "x", say: "x", from: 0, audio: "../a.wav" }] }),
      ),
    /audio must be a file name/,
  );
  assert.throws(() => parseAuthoredInput(authored({ code: "" })), /code must be a non-empty string/);
  assert.throws(() => parseAuthoredInput(authored({ title: " " })), /title must be non-empty text/);
  assert.throws(
    () =>
      parseAuthoredInput(
        authored({ beats: [{ scene: 0, visual: " ", say: "x", from: 0, audio: "a.wav" }] }),
      ),
    /visual must be non-empty text/,
  );
});
