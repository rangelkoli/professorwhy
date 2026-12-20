import assert from "node:assert/strict";
import { test } from "node:test";

import { admitsShape, freeRegions, newTurn, NOTE_MAX_WIDTH, overlaps, PAGE, place } from "./layout.ts";

const sim = { x: 40, y: 100, w: 700, h: 380 };

test("a box that fits stays where it was asked", () => {
  assert.deepEqual(place({ x: 760, y: 100, w: 200, h: 80 }, [sim]), { x: 760, y: 100 });
});

test("cells drawn flush against each other are not overlaps", () => {
  assert.equal(overlaps({ x: 0, y: 0, w: 80, h: 70 }, { x: 80, y: 0, w: 80, h: 70 }), false);
  assert.deepEqual(place({ x: 80, y: 0, w: 80, h: 70 }, [{ x: 0, y: 0, w: 80, h: 70 }]), { x: 80, y: 0 });
});

test("an overlapping box can move to the nearest free side in any direction", () => {
  assert.deepEqual(place({ x: 700, y: 200, w: 80, h: 70 }, [sim]), { x: 752, y: 200 });
  assert.deepEqual(place({ x: 50, y: 200, w: 80, h: 70 }, [sim]), { x: -52, y: 200 });
  assert.deepEqual(place({ x: 300, y: 200, w: 80, h: 70 }, [sim]), { x: 300, y: 18 });
  assert.deepEqual(place({ x: 300, y: 400, w: 80, h: 70 }, [sim]), { x: 300, y: 492 });
});

test("a row of cells across a simulation lands without any overlap", () => {
  const placed = [sim];
  for (let i = 0; i < 5; i++) {
    const box = { x: 60 + 90 * i, y: 200, w: 80, h: 70 };
    placed.push({ ...box, ...place(box, placed) });
  }
  for (let i = 0; i < placed.length; i++)
    for (let j = i + 1; j < placed.length; j++) assert.equal(overlaps(placed[i], placed[j]), false, `${i} x ${j}`);
});

test("an unobstructed box stays at any requested world coordinate", () => {
  assert.deepEqual(place({ x: 1000, y: 650, w: 400, h: 90 }, []), { x: 1000, y: 650 });
  assert.deepEqual(place({ x: -50, y: -20, w: 100, h: 40 }, []), { x: -50, y: -20 });
});

test("a box can move beyond the initial view to clear a full page", () => {
  const box = { x: 10, y: 10, w: 100, h: 100 };
  const spot = place(box, [PAGE]);
  assert.equal(overlaps({ ...box, ...spot }, PAGE), false);
  assert.ok(spot.x < 0 || spot.y < 0 || spot.x > PAGE.w || spot.y > PAGE.h);
});

test("a moved shape may land on a sibling but is pushed off a simulation onto clear space", () => {
  const cell = { x: 150, y: 520, w: 80, h: 70 };
  const title = { x: 40, y: 30, w: 260, h: 60 };
  assert.deepEqual(place(cell, [sim, title, { x: 150, y: 520, w: 80, h: 70 }], [sim]), { x: 150, y: 520 });
  const spot = place({ x: 150, y: 200, w: 80, h: 70 }, [sim, title], [sim]);
  assert.equal(overlaps({ ...cell, ...spot }, sim) || overlaps({ ...cell, ...spot }, title), false);
});

test("freeRegions reports page-sized space on all four sides of the drawing", () => {
  assert.deepEqual(freeRegions([]), [PAGE]);
  assert.deepEqual(freeRegions([sim]), [
    { x: -1160, y: 100, w: 1200, h: 700 },
    { x: 740, y: 100, w: 1200, h: 700 },
    { x: 40, y: -600, w: 1200, h: 700 },
    { x: 40, y: 480, w: 1200, h: 700 },
  ]);
  assert.deepEqual(freeRegions([{ x: 40, y: 100, w: 60, h: 32 }]), [
    { x: -1160, y: 100, w: 1200, h: 700 },
    { x: 100, y: 100, w: 1200, h: 700 },
    { x: 40, y: -600, w: 1200, h: 700 },
    { x: 40, y: 132, w: 1200, h: 700 },
  ]);
  assert.deepEqual(freeRegions([{ x: 0, y: 0, w: 1200, h: 700 }]), [
    { x: -1200, y: 0, w: 1200, h: 700 },
    { x: 1200, y: 0, w: 1200, h: 700 },
    { x: 0, y: -700, w: 1200, h: 700 },
    { x: 0, y: 700, w: 1200, h: 700 },
  ]);
});

test("before a simulation every shape is admitted", () => {
  assert.equal(admitsShape(newTurn(), { x: 300, y: 200, w: 600, h: 300 }), true);
});

test("after a simulation only small shapes clear of its box are admitted", () => {
  const turn = { ...newTurn(), simulation: sim };
  assert.equal(admitsShape(turn, { x: 760, y: 120, w: 300, h: 60 }), true);
  assert.equal(admitsShape(turn, { x: 300, y: 200, w: 80, h: 70 }), false, "on the simulation");
  assert.equal(admitsShape(turn, { x: 20, y: 500, w: 600, h: 150 }), false, "too big for a note");
  assert.equal(admitsShape(turn, { x: 760, y: 120, w: NOTE_MAX_WIDTH + 1, h: 60 }), false);
});
