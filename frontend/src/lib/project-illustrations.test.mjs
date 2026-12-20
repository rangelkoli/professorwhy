import assert from "node:assert/strict";
import { setImmediate } from "node:timers/promises";
import { test } from "node:test";

import { getProjectArt, subscribeProjectArt } from "./project-illustrations.ts";

const path = { d: "M-12 0Q0 -12 12 0z", fill: "#fff8e7" };
const art = { label: "Untrusted label", paths: [path] };
const pending = { status: "pending", cover: art, topics: {} };

const keyFor = (user, project) => JSON.stringify([user, project]);

test("cover and topic subscribers share a load and see only their own art", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const key = keyFor("alice", "1");
  let requests = 0;
  let topicNotifications = 0;
  const cover = subscribeProjectArt(key, async () => {
    requests++;
    if (requests === 1) return pending;
    return { ...pending, status: "ready", topics: { chapter: art } };
  }, () => {});
  const topic = subscribeProjectArt(key, async () => assert.fail("duplicate load"), () => {
    topicNotifications++;
  });
  t.after(() => { cover(); topic(); });

  await setImmediate();
  assert.equal(requests, 1);
  assert.deepEqual(getProjectArt(key), { paths: [path] });
  assert.equal(getProjectArt(key, "chapter"), null);
  assert.equal(getProjectArt(keyFor("bob", "1")), null);
  assert.equal(getProjectArt(keyFor("alice", "2")), null);

  cover();
  t.mock.timers.tick(500);
  await setImmediate();
  assert.equal(requests, 2);
  assert.equal(topicNotifications, 2);
  assert.deepEqual(getProjectArt(key, "chapter"), { paths: [path] });
  t.mock.timers.tick(60_000);
  assert.equal(requests, 2);
  topic();
  assert.equal(getProjectArt(key), null);
});

test("renders partial failed results but discards labels, URL paints and extra attributes", async (t) => {
  const key = keyFor("alice", "failed");
  t.after(subscribeProjectArt(key, async () => ({
    status: "failed",
    cover: {
      label: "Don't render this",
      paths: [
        { ...path, onClick: "unsafe" },
        { ...path, fill: "url(https://example.test/paint.svg#gradient)" },
        { ...path, d: '<path d="M0 0">' },
      ],
    },
    topics: JSON.parse('{"__proto__":{"paths":[]}}'),
  }), () => {}));
  await setImmediate();
  assert.deepEqual(getProjectArt(key), { paths: [path] });
  assert.equal(getProjectArt(key, "__proto__"), null);
  assert.equal(getProjectArt(key, "toString"), null);
});

test("bounds pending polls and clears the next timer on last unsubscribe", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const key = keyFor("alice", "slow");
  let requests = 0;
  const load = async () => { requests++; return pending; };
  const unsubscribe = subscribeProjectArt(key, load, () => {});
  t.after(unsubscribe);
  await setImmediate();
  for (let i = 0; i < 40; i++) {
    const delay = [500, 1_000, 2_000, 4_000, 8_000][Math.min(i, 4)];
    const before = requests;
    t.mock.timers.tick(delay - 1);
    assert.equal(requests, before);
    t.mock.timers.tick(1);
    await setImmediate();
    assert.equal(requests, before + 1);
  }
  t.mock.timers.tick(60_000);
  assert.equal(requests, 41);
  unsubscribe();

  const unmount = subscribeProjectArt(key, load, () => {});
  await setImmediate();
  unmount();
  t.mock.timers.tick(60_000);
  assert.equal(requests, 42);
});

test("aborts in-flight work and ignores a response after last unsubscribe", async (t) => {
  const key = keyFor("alice", "abort");
  const { promise, resolve } = Promise.withResolvers();
  let signal;
  const unsubscribe = subscribeProjectArt(key, (value) => { signal = value; return promise; }, () => {
    assert.fail("notified after unsubscribe");
  });
  t.after(unsubscribe);
  await setImmediate();
  unsubscribe();
  assert.equal(signal.aborted, true);

  t.after(subscribeProjectArt(key, async () => ({ status: "ready" }), () => {}));
  resolve(pending);
  await setImmediate();
  assert.equal(getProjectArt(key), null);
});

test("continues polling after a transient failed fetch", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const key = keyFor("alice", "transient");
  let requests = 0;
  const load = async () => {
    requests++;
    if (requests === 1) throw new Error("502");
    return { status: "ready", cover: art, topics: {} };
  };
  t.after(subscribeProjectArt(key, load, () => {}));
  await setImmediate();
  assert.equal(requests, 1);
  assert.equal(getProjectArt(key), null);
  t.mock.timers.tick(500);
  await setImmediate();
  assert.equal(requests, 2);
  assert.deepEqual(getProjectArt(key), { paths: [path] });
});
