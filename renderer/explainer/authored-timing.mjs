const FPS = 30;

function fail(message) {
  throw new Error(`authored.json: ${message}`);
}

function safeAudioName(audio) {
  return (
    typeof audio === "string" &&
    audio.trim().length > 0 &&
    audio !== "." &&
    audio !== ".." &&
    !audio.includes("/") &&
    !audio.includes("\\")
  );
}

function parseBeat(beat, index, durationInFrames) {
  if (!beat || typeof beat !== "object" || Array.isArray(beat)) {
    fail(`beat ${index + 1} must be an object`);
  }
  const { scene, visual, say, from, audio } = beat;
  if (!Number.isInteger(scene) || scene < 0) {
    fail(`beat ${index + 1} scene must be a zero-based integer`);
  }
  if (typeof visual !== "string" || !visual.trim()) {
    fail(`beat ${index + 1} visual must be non-empty text`);
  }
  if (typeof say !== "string" || !say.trim()) {
    fail(`beat ${index + 1} say must be a non-empty string`);
  }
  if (!Number.isInteger(from) || from < 0 || from >= durationInFrames) {
    fail(`beat ${index + 1} from must be an integer inside the video`);
  }
  if (!safeAudioName(audio)) {
    fail(`beat ${index + 1} audio must be a file name`);
  }
  return { scene, visual, say, from, audio };
}

export function parseAuthoredInput(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    fail("must be a JSON object");
  }
  if (raw.engine !== "authored") fail('engine must be "authored"');
  if (typeof raw.title !== "string" || !raw.title.trim()) fail("title must be non-empty text");
  if (typeof raw.code !== "string" || !raw.code.trim()) fail("code must be a non-empty string");
  if (raw.fps !== FPS) fail(`fps must be ${FPS}`);
  const durationInFrames = raw.durationInFrames;
  if (!Number.isInteger(durationInFrames) || durationInFrames <= 0) {
    fail("durationInFrames must be a positive integer");
  }
  if (!Array.isArray(raw.beats) || raw.beats.length === 0) {
    fail("beats must be a non-empty array");
  }
  const beats = raw.beats.map((beat, index) => parseBeat(beat, index, durationInFrames));
  let previousFrom = -1;
  let previousScene = -1;
  beats.forEach((beat, index) => {
    if (index === 0 && beat.from !== 0) fail("first beat must start at frame 0");
    if (beat.from <= previousFrom) fail(`beat ${index + 1} from must increase`);
    if (index === 0 && beat.scene !== 0) fail("scene indices must start at 0");
    if (beat.scene < previousScene || beat.scene > previousScene + 1) {
      fail("scene indices must be contiguous and ordered from 0");
    }
    previousFrom = beat.from;
    previousScene = beat.scene;
  });

  const scenes = [];
  for (let start = 0; start < beats.length; ) {
    const sceneId = beats[start].scene;
    let end = start + 1;
    while (end < beats.length && beats[end].scene === sceneId) end++;
    const sceneStart = beats[start].from;
    const sceneEnd = end < beats.length ? beats[end].from : durationInFrames;
    const group = beats.slice(start, end);
    const sentences = group.map((beat, index) => {
      const beatEnd = index + 1 < group.length ? group[index + 1].from : sceneEnd;
      return {
        text: beat.say,
        file: beat.audio,
        startFrame: beat.from - sceneStart,
        frames: beatEnd - beat.from,
      };
    });
    scenes.push({ id: String(sceneId), frames: sceneEnd - sceneStart, sentences });
    start = end;
  }

  return {
    title: raw.title,
    code: raw.code,
    timing: { fps: FPS, frames: durationInFrames, scenes },
  };
}

export function authoredInputProps(authored) {
  return { timing: authored.timing, title: authored.title };
}

export function authoredPreviewProps(authored) {
  return { timing: authored.timing, title: authored.title, preview: true };
}

export function authoredSampleFrames(timing) {
  const preview = [];
  const smoke = [];
  const clamp = (frame) => Math.max(0, Math.min(timing.frames - 1, Math.floor(frame)));
  let offset = 0;
  for (const scene of timing.scenes) {
    for (const sentence of scene.sentences) {
      const start = offset + sentence.startFrame;
      const end = start + sentence.frames;
      const early = clamp(start + Math.floor(sentence.frames * 0.28));
      const middle = clamp(start + Math.floor(sentence.frames * 0.65));
      const late = clamp(end - 1);
      preview.push(early, middle, late);
      smoke.push(late);
    }
    offset += scene.frames;
  }
  return {
    preview: [...new Set(preview)],
    smoke: [...new Set(smoke)],
  };
}
