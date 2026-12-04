// Self-check for room geometry: node src/lib/room.test.mjs
import assert from "node:assert/strict";
import { wallSpan, doorSwing, clampBox, gridStep, roomGeometry, wallLoss, inHole, dragFeature } from "./room.js";

const W = 5, H = 4;
// clamped to the wall: a 2 m door at 4.5 m on a 5 m wall slides back to 3 m
assert.deepEqual(wallSpan({ wall: "top", at: 4.5, len: 2 }, W, H).P, [3, 0]);
// right wall runs top to bottom at x = W, opening inward (-x)
const r = wallSpan({ wall: "right", at: 1, len: 1 }, W, H);
assert.deepEqual([r.P, r.u, r.n], [[5, 1], [0, 1], [-1, 0]]);
// door on top wall swings down into the room, clockwise on screen
const d = doorSwing({ wall: "top", at: 1, len: 0.9 }, W, H);
assert.deepEqual([d.end, d.open, d.sweep], [[1.9, 0], [1, 0.9], 1]);
// bottom and left walls turn the other way
assert.equal(doorSwing({ wall: "bottom", at: 1, len: 1 }, W, H).sweep, 0);
assert.equal(doorSwing({ wall: "left", at: 1, len: 1 }, W, H).sweep, 0);
assert.equal(doorSwing({ wall: "right", at: 1, len: 1 }, W, H).sweep, 1);
// a box never leaves the room
assert.deepEqual(clampBox({ x: 4.5, y: -1, w: 2, h: 1 }, W, H), { x: 3, y: 0, w: 2, h: 1 });
assert.equal(gridStep(5, 5), 1);
assert.equal(gridStep(30, 10), 5);
// walls: crossing one counts its loss, touching an end or missing it does not
const g = roomGeometry({ a: { type: "wall", x1: 2, y1: 0, x2: 2, y2: 3, material: "concrete" }, b: { type: "block", x: 0, y: 0, w: 1, h: 1 } }, W, H);
assert.equal(g.walls.length, 1); // furniture blocks nothing
assert.equal(wallLoss([0, 1], [4, 1], g.walls), 12);
assert.equal(wallLoss([0, 3.5], [4, 3.5], g.walls), 0);
assert.equal(wallLoss([0, 1], [2, 1], g.walls), 0);
// a cut-out is a hole with four walls; a path straight through it crosses two
const c = roomGeometry({ c: { type: "cutout", x: 3, y: 0, w: 2, h: 2, material: "drywall" } }, W, H);
assert.equal(c.walls.length, 4);
assert.ok(inHole(4, 1, c.holes) && !inHole(1, 1, c.holes));
assert.equal(wallLoss([2.5, 1], [5.5, 1], c.walls), 6);
assert.equal(wallLoss([2.5, 1], [4, 1], c.walls), 3);
// dragging: a box moves and stays in the room; its handle resizes it
const fs = {
  b: { type: "block", x: 1, y: 1, w: 1, h: 1 },
  w1: { type: "wall", x1: 1, y1: 3, x2: 3, y2: 3 },
  w2: { type: "wall", x1: 3, y1: 3, x2: 3, y2: 1 }, // bends off w1 at (3, 3)
  d: { type: "door", wall: "top", at: 1, len: 1 },
};
assert.deepEqual(dragFeature(fs, "b", "move", [0, 0], [10, 0.5], W, H), { b: { x: 4, y: 1.5 } });
assert.deepEqual(dragFeature(fs, "b", "size", [0, 0], [0.5, -0.5], W, H), { b: { w: 1.5, h: 0.5 } });
// moving the bend corner drags both walls' ends with it
assert.deepEqual(dragFeature(fs, "w1", "p2", [3.5, 2.5], [0, 0], W, H), { w1: { x2: 3.5, y2: 2.5 }, w2: { x1: 3.5, y1: 2.5 } });
// moving the free end leaves the other wall alone
assert.deepEqual(dragFeature(fs, "w1", "p1", [0.5, 3], [0, 0], W, H), { w1: { x1: 0.5, y1: 3 } });
// a door dragged near the left wall moves onto it, centred on the pointer
assert.deepEqual(dragFeature(fs, "d", "move", [0.2, 2], [0, 0], W, H), { d: { wall: "left", at: 1.5 } });
console.log("room geometry: ok");
