// Self-check for room geometry: node src/lib/room.test.mjs
import assert from "node:assert/strict";
import { wallSpan, doorSwing, clampBox, gridStep, roomGeometry, wallLoss, dragFeature, roomOutline, shape, inPolygon, featureSpan, dragOutline, removeCorner, resizeRoom, snap, wallSegments } from "./room.js";

const W = 5, H = 4;
// clamped to the wall: a 2 m door at 4.5 m on a 5 m wall slides back to 3 m
assert.deepEqual(wallSpan({ wall: "top", at: 4.5, len: 2 }, W, H).P, [3, 0]);
// right wall runs top to bottom at x = W, opening inward (-x)
const r = wallSpan({ wall: "right", at: 1, len: 1 }, W, H);
assert.deepEqual([r.P, r.u, r.n], [[5, 1], [0, 1], [-1, 0]]);
// door on top wall swings down into the room, clockwise on screen
const d = doorSwing(wallSpan({ wall: "top", at: 1, len: 0.9 }, W, H));
assert.deepEqual([d.end, d.open, d.sweep], [[1.9, 0], [1, 0.9], 1]);
// bottom and left walls turn the other way
assert.equal(doorSwing(wallSpan({ wall: "bottom", at: 1, len: 1 }, W, H)).sweep, 0);
assert.equal(doorSwing(wallSpan({ wall: "left", at: 1, len: 1 }, W, H)).sweep, 0);
assert.equal(doorSwing(wallSpan({ wall: "right", at: 1, len: 1 }, W, H)).sweep, 1);
// a box never leaves the room
assert.deepEqual(clampBox({ x: 4.5, y: -1, w: 2, h: 1 }, W, H), { x: 3, y: 0, w: 2, h: 1 });
assert.equal(gridStep(5, 5), 1);
assert.equal(gridStep(30, 10), 5);
// walls: crossing one counts its loss, touching an end or missing it does not
const g = roomGeometry({ a: { type: "wall", x1: 2, y1: 0, x2: 2, y2: 3, material: "concrete" }, b: { type: "block", x: 0, y: 0, w: 1, h: 1 } }, W, H);
assert.equal(g.walls.length, 1 + 4); // the inner wall + 4 outer walls; furniture blocks nothing
assert.equal(wallLoss([0.5, 1], [4, 1], g.walls), 12);
assert.equal(wallLoss([0.5, 3.5], [4, 3.5], g.walls), 0);
assert.equal(wallLoss([0.5, 1], [2, 1], g.walls), 0);

// outline: missing -> the W x H box; an L shape is not room in its missing corner
assert.deepEqual(roomOutline(null, W, H), [[0, 0], [5, 0], [5, 4], [0, 4]]);
const L = shape("L shape", W, H); // top-right quarter missing
assert.ok(inPolygon(1, 1, L) && inPolygon(4, 3, L) && !inPolygon(4, 1, L));
// in an L, a straight path across the missing corner goes through two outer walls
const gl = roomGeometry({}, W, H, L, "brick");
assert.equal(wallLoss([2, 1], [4, 3], gl.walls), 16);
// a door remembers a point and sits on the nearest outer wall, opening into the room
const sp = featureSpan({ type: "door", x: 3.5, y: 2.1, len: 1 }, L, W, H); // near the inner horizontal edge of the L
assert.deepEqual([sp.P, sp.u, sp.n], [[3, 2], [1, 0], [0, 1]]);

// a wider room: the far wall's corners follow, the L's measured inner corner stays; no drawn shape = size only
assert.deepEqual(resizeRoom({ W, H, drawn: L.map(([x, y]) => ({ x, y })) }, "w", 8), { "settings/room/w": 8, "settings/room/outline/3/x": 8, "settings/room/outline/4/x": 8 });
assert.deepEqual(resizeRoom({ W, H }, "h", 6), { "settings/room/h": 6 });

// bending the outline: drag a "+" to add a corner, drag a corner to move it, snapping to straight lines
const box = shape("Rectangle", W, H);
const bent = dragOutline(box, "mid", 0, [2.5, 1.1], W, H);
assert.deepEqual(bent, [[0, 0], [2.5, 1.1], [5, 0], [5, 4], [0, 4]]); // a V dent in the top wall
assert.deepEqual(dragOutline(box, "v", 1, [4.85, 0.2], W, H)[1], [5, 0]); // snaps back square
assert.equal(removeCorner(bent, 1).length, 4);
assert.equal(removeCorner(box, 0).length, 3);
assert.equal(removeCorner(removeCorner(box, 0), 0).length, 3); // never fewer than 3 corners
assert.deepEqual(snap([1.1, 2.9], [[1, 3]]), [1, 3]);
// a gate in an inner wall: it snaps onto that wall, opens toward the side it was dropped on,
// and a path through the gate loses nothing while a path through the rest of the wall still does
{
  const fsG = { w: { type: "wall", x1: 2, y1: 0, x2: 2, y2: 4, material: "concrete" }, g: { type: "opening", x: 2.2, y: 2, len: 1 } };
  const box = roomOutline(null, W, H);
  const sp = featureSpan(fsG.g, box, W, H, wallSegments(fsG, box, W, H));
  assert.deepEqual([sp.P, sp.u, sp.n], [[2, 1.5], [0, 1], [1, 0]]);
  const geo = roomGeometry(fsG, W, H, box);
  assert.equal(wallLoss([1, 2], [3, 2], geo.walls), 0); // through the gate
  assert.equal(wallLoss([1, 0.5], [3, 0.5], geo.walls), 12); // through the concrete
  // a door in the same spot costs wood instead
  assert.equal(wallLoss([1, 2], [3, 2], roomGeometry({ ...fsG, g: { ...fsG.g, type: "door" } }, W, H, box).walls), 4);
  // resizing by an end: the other end stays, the side it opens into stays
  const span = (patch) => featureSpan({ ...fsG.g, ...patch.g }, box, W, H, wallSegments(fsG, box, W, H));
  const e2 = span(dragFeature(fsG, "g", "e2", [2.3, 3.2], [0, 0], W, H, { outline: box }));
  assert.deepEqual([e2.P, e2.len, e2.n], [[2, 1.5], 1.7, [1, 0]]);
  const e1 = span(dragFeature(fsG, "g", "e1", [1.9, 0.5], [0, 0], W, H, { outline: box }));
  assert.deepEqual([e1.P, e1.len, e1.n], [[2, 0.5], 2, [1, 0]]);
  // never shorter than 20 cm, never past the wall's end
  assert.equal(span(dragFeature(fsG, "g", "e2", [2, 1.5], [0, 0], W, H, { outline: box })).len, 0.2);
  assert.equal(span(dragFeature(fsG, "g", "e2", [2, 9], [0, 0], W, H, { outline: box })).len, 2.5);
}
console.log("room geometry: ok");
