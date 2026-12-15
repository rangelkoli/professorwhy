import assert from "node:assert/strict";
import { test } from "node:test";

import { NOT_SURE, score } from "./probe.ts";

const concepts = [{ answer: 0 }, { answer: 1 }, { answer: 2 }, { answer: 3 }, { answer: 0 }];

test("all correct is all known and done", () => {
  assert.deepEqual(score(concepts, [0, 1, 2, 3, 0]), {
    states: ["known", "known", "known", "known", "known"],
    done: true,
  });
});

test("two misses in a row stop early and leave the rest uncertain", () => {
  assert.deepEqual(score(concepts, [3, 1, 0, 0]), {
    states: ["missing", "known", "missing", "missing", "uncertain"],
    done: true,
  });
});

test("not sure counts as a miss", () => {
  assert.deepEqual(score(concepts, [NOT_SURE, NOT_SURE]), {
    states: ["missing", "missing", "uncertain", "uncertain", "uncertain"],
    done: true,
  });
});

test("misses that are not consecutive do not stop", () => {
  assert.deepEqual(score(concepts, [3, 1, 0]), {
    states: ["missing", "known", "missing", "uncertain", "uncertain"],
    done: false,
  });
});

test("the last question ends the quiz", () => {
  assert.equal(score(concepts, [0, 1, 2, 3]).done, false);
  assert.deepEqual(score(concepts, [0, 1, 2, 3, 1]), {
    states: ["known", "known", "known", "known", "missing"],
    done: true,
  });
});

test("skip leaves everything uncertain", () => {
  assert.deepEqual(score(concepts, []), {
    states: ["uncertain", "uncertain", "uncertain", "uncertain", "uncertain"],
    done: false,
  });
});
