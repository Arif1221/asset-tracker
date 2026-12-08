// Self-check for the whole tracking flow: node src/hooks/useTracker.test.mjs
// Runs the real hook on fake readings, with stand-ins for React's hooks and the database.
import assert from "node:assert/strict";
import { registerHooks } from "node:module"; // Node 22.15 or newer

const js = (code) => `data:text/javascript,${encodeURIComponent(code)}`;
registerHooks({
  resolve(spec, ctx, next) {
    if (spec === "react") return { url: js("export const { useState, useRef, useMemo, useEffect } = globalThis.R;"), shortCircuit: true };
    if (spec === "../lib/db") return { url: js("const none = {}; export const useDb = (p, f = none) => globalThis.DB[p] ?? f;"), shortCircuit: true };
    return next(/^\.\.?\//.test(spec) && !/\.m?js$/.test(spec) ? `${spec}.js` : spec, ctx);
  },
});

let slots = [], i = 0, dirty = false, effects = [];
const same = (a, b) => a.every((x, k) => Object.is(x, b[k]));
const slot = (make) => (slots[i++] ??= make());
globalThis.R = {
  useState(v) {
    const s = slot(() => ({ v }));
    return [s.v, (n) => { const x = typeof n === "function" ? n(s.v) : n; if (!Object.is(x, s.v)) { s.v = x; dirty = true; } }];
  },
  useRef: (v) => slot(() => ({ current: v })),
  useMemo(f, d) { const s = slot(() => ({})); if (!s.d || !same(s.d, d)) { s.v = f(); s.d = d; } return s.v; },
  useEffect(f, d) { const s = slot(() => ({})); if (!s.d || !same(s.d, d)) { s.d = d; effects.push(f); } },
};

let now = 1e12, tick;
Date.now = () => now;
globalThis.setInterval = (f) => { tick = f; };

const rx = { A: { x: 0, y: 0 }, B: { x: 8, y: 0 }, C: { x: 4, y: 5 } };
const cal = { tx: -50, n: 3, mode: "formula" };
const setup = (layout) => {
  slots = [];
  globalThis.DB = { live: {}, layout, calibration: { A: cal, B: cal, C: cal }, "settings/room": { w: 8, h: 5 }, "settings/app": { maxRange: 12 } };
};
const { useTracker } = await import("./useTracker.js");
let t;
const render = () => { do { dirty = false; i = 0; effects = []; t = useTracker(); effects.forEach((f) => f()); } while (dirty); };
// One second: each receiver in `dist` reports at its own moment, the page clock ticks twice
const second = (dist) => {
  const ks = Object.keys(dist);
  for (let s = 0; s < 4; s++) {
    now += 250;
    if (ks[s]) DB.live = { ...DB.live, [ks[s]]: { T: { rssi: cal.tx - 30 * Math.log10(dist[ks[s]]), ts: now, pkts: 8 } } };
    if (s % 2) tick();
    render();
  }
};
const run = (n, dist) => { for (let k = 0; k < n; k++) second(dist); return t.tags[0]; };
const at = (x, y) => Object.fromEntries(Object.entries(rx).map(([k, p]) => [k, Math.hypot(x - p.x, y - p.y)]));
const texts = () => t.events.filter((e) => e.id === "T").map((e) => e.text).reverse();

// Located near A
setup(rx);
let tag = run(20, at(1, 1));
assert.equal(tag.zone, "A");
assert.ok(Math.hypot(tag.pos.x - 1, tag.pos.y - 1) < 0.3, JSON.stringify(tag.pos));

// Then only C hears it: the old dot must not hold the zone
tag = run(15, { C: 1 });
assert.deepEqual([tag.zone, tag.pos, tag.dist.short], ["C", null, "1.0 m"]);

// Distances that don't fit together: the old dot goes, the zone is the nearest receiver
setup(rx);
run(20, at(1, 1));
tag = run(20, { A: 11.5, B: 11, C: 7 });
assert.deepEqual([tag.zone, tag.pos], ["C", null]);

// One bad second only: the dot is held
setup(rx);
run(20, at(1, 1));
tag = run(1, { A: 11, B: 10, C: 9 });
assert.ok(tag.pos && Math.hypot(tag.pos.x - 1, tag.pos.y - 1) < 0.5, JSON.stringify(tag.pos));

for (const layout of [rx, {}]) { // with a dot on the map, and without one
  // Lost: it stays in the zone it was nearest to, though C reported last
  setup(layout);
  run(20, at(1, 1));
  tag = run(600, {});
  assert.deepEqual([tag.fresh, tag.zone, tag.dist.short], [false, "A", "1.4 m"]);
  assert.equal(texts().at(-1), "lost (last in Zone A)");
  assert.ok(!texts().some((x) => x.startsWith("moved")), texts().join("; "));
  // A page opened after it was lost says the same
  const { live } = DB;
  setup(layout);
  DB.live = live;
  render();
  assert.deepEqual([t.tags[0].fresh, t.tags[0].zone], [false, "A"]);

  // Back near B: the signal from before must not be mixed in
  setup(layout);
  run(20, at(1, 1));
  run(600, {});
  tag = run(3, at(7, 1));
  assert.deepEqual([tag.zone, tag.zoneUncertain, tag.dist.short], ["B", false, "1.4 m"]);
  assert.ok(!texts().includes("back in Zone A"), texts().join("; "));
}

// A new zone has to win three readings from its own receiver, not one round of all receivers
setup({});
run(20, at(1, 1));
let settling = 0;
for (let k = 0; k < 12 && t.tags[0].zone === "A"; k++) { second(at(7, 1)); if (t.tags[0].zoneUncertain) settling++; }
assert.equal(t.tags[0].zone, "B");
assert.ok(settling >= 2, `settled after ${settling} s`);
console.log("tracking flow: ok");
