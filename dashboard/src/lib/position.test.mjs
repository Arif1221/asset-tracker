// Self-check for the position solver: node src/lib/position.test.mjs
import assert from "node:assert/strict";
import { solvePosition, whyNoPosition } from "./position.js";
import { roomGeometry } from "./room.js";

const rx = { A: { x: 0, y: 3 }, B: { x: 4, y: 3 }, C: { x: 2, y: 0 } };
const near = (rx, d) => ({ rx, fresh: true, d, dist: {} });
const far = (rx, floor) => ({ rx, fresh: true, d: Infinity, dist: { far: true, floor } });

// tag truly at (2, 4.5): A and B give distances, C only hears it weakly (at least 3 m away).
// A and B alone fit (2, 4.5) and its mirror (2, 1.5) equally; C's hint rules out the mirror.
const d = Math.hypot(2, 1.5);
const p = solvePosition([near("A", d), near("B", d), far("C", 3)], rx, 10, { w: 4, h: 6 });
assert.ok(p && Math.abs(p.x - 2) < 0.2 && Math.abs(p.y - 4.5) < 0.3, JSON.stringify(p));
// three good distances still land on the true point
const t = { x: 1, y: 2 }, dd = (k) => Math.hypot(t.x - rx[k].x, t.y - rx[k].y);
const q = solvePosition([near("A", dd("A")), near("B", dd("B")), near("C", dd("C"))], rx, 10, { w: 4, h: 6 });
assert.ok(Math.hypot(q.x - t.x, q.y - t.y) < 0.05, JSON.stringify(q));
// two distances and nothing else: still no position
assert.equal(solvePosition([near("A", d), near("B", d)], rx, 10, { w: 4, h: 6 }), null);
// one distance plus two far hints: not enough
assert.equal(solvePosition([near("A", 1), far("B", 4), far("C", 4)], rx, 10, { w: 4, h: 6 }), null);
// two mirror answers that fit equally (C's hint rules out neither): stay on the side the dot was on
const amb = [near("A", d), near("B", d), far("C", 1)];
for (const side of [1.5, 4.5]) {
  const r = solvePosition(amb, rx, 10, { w: 4, h: 6 }, 0.3, { x: 2, y: side });
  assert.ok(Math.abs(r.y - side) < 0.3, `expected y ${side}, got ${JSON.stringify(r)}`);
}
console.log("position solver: ok");

// Every fix carries a residual and a confidence derived from it
assert.ok(Number.isFinite(q.residual) && q.residual < 0.1, JSON.stringify(q));
assert.ok(q.confidence > 0.8 && q.quality === "high", JSON.stringify(q));
const noisy = solvePosition(
  [near("A", dd("A") + 1.2), near("B", dd("B") - 1.0), near("C", dd("C") + 0.9)],
  rx, 10, { w: 4, h: 6 },
);
// Inconsistent distances still admit a compromise fit, but it fits worse than
// the exact one: residual up, confidence down.
assert.ok(noisy && noisy.residual > 0.2 && noisy.confidence < q.confidence, JSON.stringify(noisy));

// whyNoPosition: 2 distances + 1 weakly-heard receiver CAN place a tag, so it
// must not blame the receiver count — the far hint is part of the geometry.
const tag2far = {
  fresh: true, pos: null,
  reads: [
    { rx: "A", fresh: true, d: Math.hypot(2, 1.5), dist: {} },
    { rx: "B", fresh: true, d: Math.hypot(2, 1.5), dist: {} },
    { rx: "C", fresh: true, d: Infinity, dist: { far: true, floor: 3 } },
  ],
};
const receivers = ["A", "B", "C"].map((id) => ({ id, online: true, positioned: true, ...rx[id] }));
assert.equal(
  whyNoPosition(tag2far, receivers, (id) => id, { W: 4, H: 6 }),
  "The estimate falls outside the 4 × 6 m room. Check the room size and receiver positions.",
);
// ...but 1 distance + 2 far hints still can't: the count message is correct there
const tag1far = { ...tag2far, reads: [tag2far.reads[0], tag2far.reads[2], { rx: "B", fresh: true, d: Infinity, dist: { far: true, floor: 4 } }] };
assert.ok(whyNoPosition(tag1far, receivers, (id) => id, { W: 4, H: 6 }).startsWith("Only 1 of 3 receivers give a distance"));
console.log("position residual + whyNoPosition: ok");

// Walls: a brick wall at x = 3 makes the two left receivers read the tag farther than it is.
// The solver must allow for that loss and land on the true spot; ignoring the wall lands well off.
{
  const rx4 = { A: { x: 0, y: 0 }, B: { x: 0, y: 6 }, C: { x: 6, y: 0 }, D: { x: 6, y: 6 } };
  const geo = roomGeometry({ w1: { type: "wall", x1: 3, y1: 0, x2: 3, y2: 6, material: "brick" } }, 6, 6);
  const truth = { x: 4.5, y: 2.5 }, n = 3, f = 10 ** (8 / (10 * n));
  const reads = Object.entries(rx4).map(([id, r]) => ({
    rx: id, fresh: true, n, dist: {}, d: Math.hypot(truth.x - r.x, truth.y - r.y) * (r.x < 3 ? f : 1),
  }));
  const off = (fix) => Math.hypot(fix.x - truth.x, fix.y - truth.y);
  const withWalls = solvePosition(reads, rx4, 20, { w: 6, h: 6, ...geo });
  const noWalls = solvePosition(reads, rx4, 20, { w: 6, h: 6 });
  assert.ok(off(withWalls) < 0.15, `wall-aware fix off by ${off(withWalls)}`);
  // ignoring the wall, the best fit is pushed outside the room (no fix) or well off
  assert.ok(!noWalls || off(noWalls) > 0.5, "expected the wall to matter");
  // a cut-out corner is not room: no fix may land inside it
  const cut = roomGeometry({ c: { type: "cutout", x: 3, y: 0, w: 3, h: 3 } }, 6, 6);
  const fixCut = solvePosition(reads, rx4, 20, { w: 6, h: 6, ...cut });
  assert.ok(!fixCut || !(fixCut.x > 3 && fixCut.y < 3), `fix inside cut-out: ${JSON.stringify(fixCut)}`);
}
console.log("position with walls: ok");
