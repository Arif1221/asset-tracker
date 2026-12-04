// Self-check for filters: node src/lib/filter.test.mjs
import assert from "node:assert/strict";
import { RssiKalman, medianFilter, PositionTracker, confidenceFromErr } from "./filter.js";

// RSSI Kalman: steady signal converges to it, a single deep fade is rejected
const k = new RssiKalman();
for (let i = 0; i < 8; i++) k.update(-70);
assert.ok(Math.abs(k.x - -70) < 0.5, `kalman should settle at -70, got ${k.x}`);
const held = k.update(-95); // 25 dB drop in one reading: multipath fade, not movement
assert.equal(held, k.x);
assert.equal(k.rejected, 1);
assert.ok(k.update(-71) !== null && Math.abs(k.x - -70) < 2, `kalman should recover, got ${k.x}`);
// non-finite input is ignored, not stored
assert.equal(k.update(NaN), k.x);
// a real move (tag 1 m -> 2 m, ~15 dB) must be followed, not rejected forever
const km = new RssiKalman();
for (let i = 0; i < 10; i++) km.update(-60);
let last;
for (let i = 0; i < 6; i++) last = km.update(-75);
assert.ok(Math.abs(last - -75) < 1, `kalman should follow a step to -75, got ${last}`);

assert.equal(medianFilter([-70, -95, -71]), -71);
assert.equal(medianFilter([]), null);

// Position tracker: follows a walking tag, rejects a teleport
const t = new PositionTracker(0, 0);
let p = t.update({ x: 0.5, y: 0 }, 1, 0.3);
assert.ok(Math.hypot(p.x - 0.5, p.y) < 0.6, JSON.stringify(p));
p = t.update({ x: 1.0, y: 0 }, 1, 0.3);
assert.ok(p.x > 0.5 && p.x <= 1.1, JSON.stringify(p));
const before = { ...t.pos };
p = t.update({ x: 9, y: 9 }, 1, 0.3); // 12 m in 1 s: impossible, must not move the track
assert.ok(Math.hypot(p.x - before.x, p.y - before.y) < 0.5, `teleport rejected, got ${JSON.stringify(p)}`);
assert.equal(t.rejected, 1);
// the same "teleport" fix again and again is a real move: the track must follow
const tj = new PositionTracker(1, 1);
for (let i = 0; i < 5; i++) tj.update({ x: 1, y: 1 }, 1, 0.5);
for (let i = 0; i < 5; i++) p = tj.update({ x: 5.5, y: 1 }, 1, 0.5);
assert.ok(Math.hypot(p.x - 5.5, p.y - 1) < 0.5, `tracker should follow a carried tag, got ${JSON.stringify(p)}`);
// velocity never exceeds the max-speed model after many consistent fixes
const t2 = new PositionTracker(0, 0);
for (let i = 1; i <= 10; i++) t2.update({ x: i * 0.5, y: 0 }, 1, 0.3);
assert.ok(Math.hypot(t2.vx, t2.vy) <= 2.01, `speed ${Math.hypot(t2.vx, t2.vy)}`);

// Confidence falls as the residual grows, and fewer receivers count for less
assert.ok(confidenceFromErr(0.1).confidence > confidenceFromErr(1.5).confidence);
assert.equal(confidenceFromErr(0.2).quality, "high");
assert.equal(confidenceFromErr(0.8).quality, "medium");
assert.equal(confidenceFromErr(2.0).quality, "low");
assert.equal(confidenceFromErr(0.2, 2).confidence < confidenceFromErr(0.2, 4).confidence, true);
assert.equal(confidenceFromErr(Infinity).confidence, 0);
console.log("filters: ok");
