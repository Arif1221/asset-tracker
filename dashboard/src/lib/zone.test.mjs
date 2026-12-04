// Self-check for the zone 3-scan rule: node src/lib/zone.test.mjs
import assert from "node:assert/strict";
import { nextZoneState, STALE_MS, dotReads } from "./zone.js";

const tie = (d) => Math.max(0.5, d * 0.25);
const read = (d) => ({ d });

// First sighting: zone is the best receiver, no settling
let s = nextZoneState(null, "B", read(1), 1, tie, "sig1", 1000);
assert.deepEqual([s.zone, s.settling, s.count], ["B", false, 0]);

// Challenger must win 3 distinct scans before the zone changes
s = nextZoneState({ zone: "A", challenger: null, count: 0, signature: "sig1", at: 1000 }, "B", read(3), 1, tie, "sig2", 2000);
assert.deepEqual([s.zone, s.settling, s.count, s.challenger], ["A", true, 1, "B"]);
s = nextZoneState(s, "B", read(3), 1, tie, "sig3", 3000);
assert.deepEqual([s.zone, s.settling, s.count], ["A", true, 2]);
s = nextZoneState(s, "B", read(3), 1, tie, "sig4", 4000);
assert.deepEqual([s.zone, s.settling, s.count, s.challenger], ["B", false, 0, null]);

// Same scan repeated (signature unchanged) does not count twice
s = nextZoneState({ zone: "A", challenger: null, count: 0, signature: "sig1", at: 1000 }, "B", read(3), 1, tie, "sig1", 2000);
assert.equal(s.count, 0);
// Margin too small: no challenger at all
s = nextZoneState({ zone: "A", challenger: null, count: 0, signature: "sig1", at: 1000 }, "B", read(1.2), 1, tie, "sig2", 2000);
assert.deepEqual([s.zone, s.challenger, s.count], ["A", null, 0]);
// Both out of range: hold the old zone
s = nextZoneState({ zone: "A", challenger: null, count: 0, signature: "sig1", at: 1000 }, "B", read(Infinity), Infinity, tie, "sig2", 2000);
assert.equal(s.zone, "A");
// Self-check: a challenger pending longer than STALE_MS restarts its count
s = nextZoneState(
  { zone: "A", challenger: "B", count: 2, signature: "sig9", at: 1000 },
  "B", read(3), 1, tie, "sig10", 1000 + STALE_MS + 1000,
);
assert.deepEqual([s.zone, s.count, s.settling], ["A", 1, true]);
// zone from the dot: the nearest placed receiver to the solved position wins
{
  const reads = dotReads({ x: 3, y: 1 }, { A: { x: 0, y: 0 }, B: { x: 4, y: 0 } });
  const best = reads.reduce((a, b) => (a.d <= b.d ? a : b));
  assert.equal(best.rx, "B");
  assert.ok(Math.abs(best.d - Math.SQRT2) < 1e-9);
}
console.log("zone switching: ok");
