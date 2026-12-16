import assert from "node:assert/strict";
import { test } from "node:test";

import { beatAudioUrl } from "./tts.ts";

test("beatAudioUrl shares one request per say text and clears pending on settle", async () => {
  const prevFetch = globalThis.fetch;
  const prevCreate = URL.createObjectURL;
  let fetches = 0;
  let release;
  const gate = new Promise((resolve) => (release = resolve));
  globalThis.fetch = async () => {
    fetches++;
    await gate;
    return { ok: false, status: 503 };
  };
  URL.createObjectURL = () => "blob:test";
  try {
    const beat = { say: "hello", write: [] };
    const first = beatAudioUrl(beat, async () => "token");
    const second = beatAudioUrl(beat, async () => "token");
    release();
    assert.deepEqual(await Promise.all([first, second]), [null, null]);
    assert.equal(fetches, 1);
    await beatAudioUrl(beat, async () => "token");
    assert.equal(fetches, 2);
  } finally {
    globalThis.fetch = prevFetch;
    URL.createObjectURL = prevCreate;
  }
});
