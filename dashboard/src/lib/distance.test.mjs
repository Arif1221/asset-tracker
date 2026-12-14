// Self-check for signal → distance: node src/lib/distance.test.mjs
import assert from "node:assert/strict";
import { approx, makeModel, median, signalOf } from "./distance.js";

const cfg = { maxRange: 10, nearM: 0.3, spreadDb: 8 };
const near = (a, b) => Math.abs(a - b) < 0.01;

assert.equal(median([-70, -95, -71]), -71);
assert.equal(median([]), null);

// between two saved points: straight line between them
const m = makeModel({ points: { m1: -60, m2: -70, m4: -76 } });
assert.ok(near(m.toM(-65), 1.5), m.toM(-65));
// weaker than the farthest point: continue the best-fit curve, never closer than that point
const past = m.toM(-82);
assert.ok(Number.isFinite(past) && past > 4, past);
assert.ok(m.toM(-90) > past, "weaker signal must read farther");
// too few points beyond 0.5 m for a fit: weaker than the last point is "beyond", at least that far
const few = makeModel({ points: { m0: -40, m1: -60 } });
const far = approx(-80, few, cfg);
assert.ok(far.far && far.floor === 1, JSON.stringify(far));
// radar range caps every estimate
assert.ok(approx(-95, m, { ...cfg, maxRange: 4 }).far);

// pairs recalibrated on firmware 1.2 read the average; older pairs keep the strongest packet
assert.equal(signalOf({ rssi: -70, avg: -74.2 }, "avg"), -74.2);
assert.equal(signalOf({ rssi: -70, avg: -74.2 }, "rssi"), -70);
assert.equal(signalOf({ rssi: -70 }, "avg"), -70); // old firmware: no avg yet
console.log("distance model: ok");

// a 0 m point weaker than 0.5 m (antennas touching) must not pin the whole table at 0 m
const touch = makeModel({ points: { m0: -62, m0_5: -50, m1: -56, m2: -63 } });
assert.ok(touch.toM(-58) > 1 && touch.toM(-58) < 2, touch.toM(-58));
assert.ok(touch.bad.includes("0–0.5 m"), touch.bad);

// formula mode with no saved tx/n uses the pair's own best fit, not the generic default
const own = makeModel({ mode: "formula", points: { m1: -55, m2: -61, m4: -67 } });
assert.ok(near(own.toM(-61), 2), own.toM(-61));
