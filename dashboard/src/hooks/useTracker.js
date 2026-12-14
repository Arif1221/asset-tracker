import { useEffect, useMemo, useRef, useState } from "react";
import { useDb } from "../lib/db";
import { DEFAULTS } from "../config";
import { approx, makeModel, median, signalOf } from "../lib/distance";
import { RssiKalman, PositionTracker } from "../lib/filter";
import { solvePosition } from "../lib/position";
import { dotReads, nextZoneState } from "../lib/zone";
import { roomGeometry, roomOutline } from "../lib/room";

const ARRIVE_MS = 1500; // every receiver reports within about a second

/*
  All live state of the system, derived in one place:
  - raw Firebase data (live readings, devices, receivers, layout, calibration, settings)
  - smoothed RSSI per receiver+tag (Kalman filter, then the median of the last N)
  - receivers with online status, tags with zone / distance / status
  - per-tag history (distance + RSSI) and an activity log, kept in the browser
*/
export function useTracker() {
  const live = useDb("live");
  const devices = useDb("devices");
  const heartbeats = useDb("receivers");
  const layout = useDb("layout");
  const calibration = useDb("calibration");
  const room = useDb("settings/room", { w: 5, h: 5 });
  const appSettings = useDb("settings/app");
  const offset = useDb(".info/serverTimeOffset", 0);
  const connected = useDb(".info/connected", false);

  const cfg = useMemo(() => ({ ...DEFAULTS, ...appSettings }), [appSettings]);
  const smoothN = Math.max(1, Math.round(cfg.smoothN));
  const lostMs = cfg.lostSec * 1000;
  const tie = (d) => Math.max(cfg.tieAbsM, (d * cfg.tiePct) / 100); // two receivers this close count as a tie

  // ---- server-synced clock (ticks twice a second) ----
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(id);
  }, []);
  const serverNow = now + (typeof offset === "number" ? offset : 0);

  const label = (id) => devices[id]?.label || id;
  const zoneLabel = (id) => devices[id]?.zoneLabel || `Zone ${label(id)}`;
  const isNamed = (id) => !!devices[id]?.label;

  // ---- distance model per tag + receiver ----
  // The pair's own calibration, falling back to the receiver's older shared profile for
  // pairs not measured yet. New captures are always pair-specific.
  const buildModel = (rx, tag) => {
    const legacy = calibration[rx] || {};
    const pair = calibration[rx]?.tags?.[tag] || {};
    // a pair with its own points never borrows the shared profile's tx/n (measured with another tag)
    return makeModel(pair.points ? pair : { ...legacy, ...pair, mode: pair.mode ?? legacy.mode });
  };
  const models = useMemo(() => {
    const m = {};
    for (const rx of new Set([...Object.keys(live), ...Object.keys(calibration), ...Object.keys(heartbeats)])) {
      const tagIds = new Set([
        ...Object.keys(live[rx] || {}),
        ...Object.keys(calibration[rx]?.tags || {}),
      ]);
      for (const tag of tagIds) m[`${rx}|${tag}`] = buildModel(rx, tag);
    }
    return m;
  }, [live, calibration, heartbeats]);
  const modelOf = (rx, tag) => models[`${rx}|${tag}`] || buildModel(rx, tag);

  const measureOf = (rx, tag) => calibration[rx]?.tags?.[tag]?.measure || "rssi";

  // ---- smoothing: per-pair Kalman filter on RSSI, then a median over the last N filtered values.
  // Worked out while rendering, not in an effect: the position and zone below use each reading
  // once, so they must see it already smoothed.
  const filterRef = useRef({}); // rx|tag -> { ts, kalman, values }
  const zoneStateRef = useRef({});
  const smooth = useMemo(() => {
    const out = {};
    for (const [rx, tagMap] of Object.entries(live)) {
      for (const [tag, r] of Object.entries(tagMap || {})) {
        const k = `${rx}|${tag}`;
        const measure = measureOf(rx, tag);
        let f = filterRef.current[k];
        // After a gap the old signal says nothing about where the tag is now, and after a switch
        // between strongest-packet and average the old level is a few dB off: start again
        if (!f || r.ts - f.ts > lostMs || f.measure !== measure) f = filterRef.current[k] = { ts: null, measure, kalman: new RssiKalman(), values: [] };
        if (f.ts !== r.ts) {
          f.ts = r.ts;
          f.kalman.q = cfg.kalmanQ;
          f.kalman.r = cfg.kalmanR;
          const v = f.kalman.update(signalOf(r, measure));
          if (Number.isFinite(v)) f.values = [...f.values, v].slice(-smoothN);
        }
        out[k] = median(f.values);
      }
    }
    return out;
  }, [live, smoothN, calibration, cfg.kalmanQ, cfg.kalmanR, lostMs]);

  // ---- receivers ----
  const W = Number(room.w) || 5;
  const H = Number(room.h) || 5;
  // inner walls + cut-out areas: the solver allows for the signal they block
  const outline = useMemo(() => roomOutline(room.outline, W, H), [room.outline, W, H]);
  const geo = useMemo(() => roomGeometry(room.features, W, H, outline, room.outerMaterial), [room.features, W, H, outline, room.outerMaterial]);
  const receivers = useMemo(() => {
    const ids = [...new Set([...Object.keys(live), ...Object.keys(heartbeats), ...Object.keys(layout)])].sort();
    return ids.map((id, i) => {
      const tsList = Object.values(live[id] || {}).map((r) => r.ts || 0);
      const lastSeen = Math.max(heartbeats[id]?.lastSeen || 0, ...tsList, 0);
      // No saved position yet: spread placeholders around the room (never in a straight line) so the map reads as a sketch
      const ang = (-90 + (i * 360) / Math.max(ids.length, 1)) * (Math.PI / 180);
      const pos = layout[id] || { x: W / 2 + 0.32 * W * Math.cos(ang), y: H / 2 + 0.32 * H * Math.sin(ang) };
      const heard = Object.values(live[id] || {}).filter((r) => serverNow - (r.ts || 0) < lostMs).length;
      return {
        id, lastSeen, heard, x: pos.x, y: pos.y, positioned: !!layout[id], hb: heartbeats[id] || {},
        online: lastSeen > 0 && serverNow - lastSeen < cfg.rxOfflineSec * 1000,
      };
    });
  }, [live, heartbeats, layout, serverNow, W, H, cfg.rxOfflineSec, lostMs]);

  // ---- position tracking: constant-velocity Kalman tracker on (x, y), then
  // the existing glide + stillness deadband on top of the tracked point.
  // A fix whose distance residual is worse than posRejectM is dropped and the
  // last good dot is kept (flagged via posRef.current[id].rejected) instead of
  // letting one noisy scan throw the dot across the room. The dot is only held for
  // lostSec of new readings without a good fix (see `at`): after that it is gone, not "still there".
  const posRef = useRef({});
  const fixRef = useRef({}); // tag -> { sig, fix }: the last solve and the readings it used
  const smoothPos = (id, fix, sig, at) => { // at = time of the tag's newest reading
    const prev = posRef.current[id];
    if (!fix) return prev?.pos ?? null; // keep the old track so a short gap doesn't make the dot jump on return
    if (prev && prev.sig === sig) return prev.pos; // clock tick, no new scan: keep the dot still
    const fresh = !prev;
    if (fix.err > cfg.posRejectM) {
      if (prev) posRef.current[id] = { ...prev, sig, rejected: true }; // `at` stays: the time of the last good fix
      return prev?.pos ?? null;
    }
    const tracker = fresh
      ? new PositionTracker(fix.x, fix.y, { maxSpeedMps: cfg.maxSpeedMs })
      : prev.tracker;
    const dtSec = fresh ? 1 : Math.max(0.1, (at - prev.at) / 1000);
    const tracked = tracker.update(fix, dtSec, Math.max(0.3, fix.err ?? 0.5));
    const a = fresh ? 1 : 1 - Math.min(0.95, Math.max(0, cfg.posSmooth));
    const track = fresh ? tracked : { x: prev.track.x + a * (tracked.x - prev.track.x), y: prev.track.y + a * (tracked.y - prev.track.y) };
    // Stillness: the drawn dot only moves once the smoothed track has left a small circle around it
    const still = !fresh && Math.hypot(track.x - prev.pos.x, track.y - prev.pos.y) < cfg.posStillM;
    const pos = still ? { ...fix, x: prev.pos.x, y: prev.pos.y } : { ...fix, ...track };
    posRef.current[id] = { sig, pos, track, at, tracker, rejected: false };
    return pos;
  };

  // ---- tags: choose the fresh receiver with the shortest calibrated distance ----
  const seenRef = useRef({}); // tag -> { since, last }: when it (re)appeared, its newest reading
  const tags = useMemo(() => {
    const out = {};
    // A receiver counts as hearing a tag if it did within lostSec of the tag's NEWEST reading, not of the
    // clock: a tag going silent then keeps all its last readings, instead of drifting to whichever came last.
    const newest = {};
    for (const tagMap of Object.values(live)) for (const [id, r] of Object.entries(tagMap || {})) newest[id] = Math.max(newest[id] || 0, r.ts || 0);
    const heard = (id, r) => newest[id] - (r.ts || 0) < lostMs;
    for (const [rx, tagMap] of Object.entries(live)) {
      for (const [id, r] of Object.entries(tagMap || {})) {
        if (!heard(id, r)) continue;
        const fresh = serverNow - newest[id] < lostMs;
        const rssi = smooth[`${rx}|${id}`] ?? signalOf(r, measureOf(rx, id));
        const cur = out[id];
        // zone = receiver the tag is CLOSEST to (calibrated distance), not the raw strongest signal:
        // receivers are calibrated separately, so their dBm values aren't directly comparable
        const d = modelOf(rx, id).toM(rssi);
        if (!cur || d < cur.dRaw || (d === cur.dRaw && rssi > cur.rssi)) {
          out[id] = { id, zone: rx, rssi, pkts: r.pkts, ts: fresh ? r.ts || 0 : newest[id], fresh, dRaw: d, dist: approx(rssi, modelOf(rx, id), cfg) };
        }
      }
    }
    // every receiver's view of each tag (for room positioning)
    // only receivers whose position you saved count; placeholder spots must never produce a dot
    const rxPos = Object.fromEntries(receivers.filter((r) => r.positioned).map((r) => [r.id, { x: r.x, y: r.y }]));
    for (const tag of Object.values(out)) {
      tag.reads = Object.entries(live)
        .filter(([, tagMap]) => tagMap?.[tag.id])
        .map(([rx, tagMap]) => {
          const r = tagMap[tag.id];
          const rssi = smooth[`${rx}|${tag.id}`] ?? signalOf(r, measureOf(rx, tag.id));
          const model = modelOf(rx, tag.id);
          return { rx, rssi, n: model.slope, ts: r.ts || 0, fresh: tag.fresh && heard(tag.id, r), d: model.toM(rssi), dist: approx(rssi, model, cfg) };
        })
        .sort((a, b) => b.rssi - a.rssi);
      const at = newest[tag.id];
      if (at - posRef.current[tag.id]?.at > lostMs) delete posRef.current[tag.id];
      const sig = tag.reads.filter((r) => r.fresh).map((r) => `${r.rx}:${r.ts}`).join("|");
      // The clock ticks twice a second but readings change about once: only solve on a new scan
      const cached = fixRef.current[tag.id];
      const fix = !tag.fresh ? null
        : cached?.sig === sig ? cached.fix
        : solvePosition(tag.reads, rxPos, cfg.maxRange, { w: W, h: H, ...geo }, cfg.nearM, posRef.current[tag.id]?.pos);
      fixRef.current[tag.id] = tag.fresh ? { sig, fix } : null;
      tag.pos = smoothPos(tag.id, fix, sig, at);
      // Fix quality: residual/confidence from the solver, and whether this
      // scan's fix was dropped for a bad residual (dot held at last good spot).
      tag.posResidual = fix?.err ?? null;
      tag.posConfidence = fix?.confidence ?? null;
      tag.posQuality = fix?.quality ?? null;
      tag.posLowConfidence = posRef.current[tag.id]?.rejected === true;
      const recentReads = tag.reads.filter((r) => r.fresh);
      // With a dot on the map the zone is the one the dot sits in; without one, the receiver
      // with the shortest calibrated distance (which knows nothing about walls)
      const zoneReads = tag.fresh && tag.pos ? dotReads(tag.pos, rxPos) : recentReads;
      const best = zoneReads.reduce((a, b) => (a && a.d <= b.d ? a : b), null);
      if (best) {
        // Receivers report one after another, so for the first moments of a (re)appearing tag the
        // nearest one may not have spoken yet: follow the best so far and call the zone uncertain
        const seen = seenRef.current[tag.id];
        const since = !seen || at - seen.last > lostMs ? serverNow : seen.since;
        seenRef.current[tag.id] = { since, last: at };
        const arriving = serverNow - since < ARRIVE_MS;
        const previous = arriving ? null : zoneStateRef.current[tag.id];
        // A scan = a new reading from the best receiver itself, so more receivers don't make three scans pass faster.
        // If it doesn't hear the tag (the dot is just nearest to it), any one receiver that does sets the pace.
        const pace = recentReads.find((r) => r.rx === best.rx) ?? recentReads.reduce((a, b) => (a.rx < b.rx ? a : b));
        const signature = `${pace.rx}:${pace.ts}`;
        const previousRead = previous && zoneReads.find((r) => r.rx === previous.zone);
        // 3-scan rule lives in lib/zone.js (tested there), including its
        // stale-challenger self-check — see zone.js for the rules.
        const state = nextZoneState(previous ?? null, best.rx, previousRead ?? null, best.d, tie, signature, serverNow);
        zoneStateRef.current[tag.id] = state;
        const assigned = state.zone;
        const settling = state.settling || arriving;

        tag.zone = assigned;
        // distance/RSSI must describe the zone shown, not the challenger
        const held = recentReads.find((r) => r.rx === assigned);
        if (held) Object.assign(tag, { rssi: held.rssi, pkts: live[assigned][tag.id].pkts, ts: held.ts, dRaw: held.d, dist: held.dist });
        else if (tag.pos) {
          // the zone's own receiver doesn't hear it: give the distance from the dot, not another receiver's reading
          const { d } = zoneReads.find((r) => r.rx === assigned);
          Object.assign(tag, { dRaw: d, dist: { d, text: `${d.toFixed(1)} m`, short: `${d.toFixed(1)} m` } });
        }
        const competingFar = zoneReads.some((r) => r.rx !== best.rx && r.dist.far && r.dist.limit <= best.d);
        const similarEstimate = zoneReads.some((r) => r.rx !== best.rx && !r.dist.far && Number.isFinite(r.d) && Math.abs(r.d - best.d) <= tie(best.d));
        tag.zoneUncertain = competingFar || similarEstimate || !Number.isFinite(best.d) || settling;
        const candidates = zoneReads.filter((r) => r.rx === best.rx || r.dist.far && r.dist.limit <= best.d || !r.dist.far && Math.abs(r.d - best.d) <= tie(best.d)).map((r) => r.rx);
        tag.zoneCandidates = tag.zoneUncertain
          ? [...new Set([...candidates, ...(settling ? [assigned, best.rx] : [])])]
          : [best.rx];
      } else {
        // lost: it stays in the zone it was last in; a page opened later only has the nearest of its last readings
        const last = tag.reads.find((r) => r.rx === zoneStateRef.current[tag.id]?.zone);
        if (last) Object.assign(tag, { zone: last.rx, rssi: last.rssi, dRaw: last.d, dist: last.dist });
        tag.zoneUncertain = false;
        tag.zoneCandidates = [];
      }
    }
    return Object.values(out).sort((a, b) =>
      a.fresh === b.fresh ? label(a.id).localeCompare(label(b.id)) : a.fresh ? -1 : 1
    );
  }, [live, smooth, serverNow, models, cfg, devices, receivers, geo]);

  // ---- history (per tag) + first-seen ----
  const histRef = useRef({});
  const firstSeenRef = useRef({});
  const [, setHistTick] = useState(0);
  useEffect(() => {
    const h = histRef.current;
    const cutoff = serverNow - cfg.historySec * 1000;
    let changed = false;
    for (const t of tags) {
      if (!firstSeenRef.current[t.id]) firstSeenRef.current[t.id] = t.ts;
      const arr = h[t.id] || (h[t.id] = []);
      if (t.fresh && (!arr.length || arr[arr.length - 1].ts !== t.ts)) {
        arr.push({ ts: t.ts, d: t.dist.d, rssi: t.rssi });
        changed = true;
      }
      while (arr.length && arr[0].ts < cutoff) arr.shift();
    }
    if (changed) setHistTick((n) => n + 1);
  }, [tags]);

  // ---- activity log: found / lost / back / moved zone / receiver online-offline ----
  const prevRef = useRef({ tags: null, rx: null });
  const [events, setEvents] = useState([]);
  // Last zone the tag held with certainty; settling/uncertain ticks keep the old one, so "moved" fires once when the new zone settles
  const confirmed = (t, p) => (t.fresh && !t.zoneUncertain) || !p ? t.zone : p.zone;
  useEffect(() => {
    const prev = prevRef.current;
    // First snapshot after load is the baseline: don't log what already existed
    if (!prev.tags) {
      if (!tags.length && !receivers.length) return;
      prev.tags = Object.fromEntries(tags.map((t) => [t.id, { fresh: t.fresh, zone: confirmed(t, prev.tags?.[t.id]) }]));
      prev.rx = Object.fromEntries(receivers.map((r) => [r.id, r.online]));
      return;
    }
    const ev = [];
    if (prev.tags) {
      for (const t of tags) {
        const p = prev.tags[t.id];
        if (!p) ev.push({ ts: serverNow, kind: "found", id: t.id, text: t.zoneUncertain ? "appeared; zone uncertain" : `appeared in ${zoneLabel(t.zone)}` });
        else if (p.fresh && !t.fresh) ev.push({ ts: serverNow, kind: "lost", id: t.id, text: `lost (last in ${zoneLabel(p.zone)})` });
        else if (!p.fresh && t.fresh) ev.push({ ts: serverNow, kind: "back", id: t.id, text: t.zoneUncertain ? "back; zone uncertain" : `back in ${zoneLabel(t.zone)}` });
        else if (t.fresh && !t.zoneUncertain && p.zone !== t.zone) ev.push({ ts: serverNow, kind: "moved", id: t.id, text: `moved to ${zoneLabel(t.zone)}` });
      }
    }
    if (prev.rx) {
      for (const r of receivers) {
        const p = prev.rx[r.id];
        if (p !== undefined && p !== r.online) ev.push({ ts: serverNow, kind: r.online ? "back" : "lost", id: r.id, text: r.online ? "receiver online" : "receiver offline" });
      }
    }
    prev.tags = Object.fromEntries(tags.map((t) => [t.id, { fresh: t.fresh, zone: confirmed(t, prev.tags?.[t.id]) }]));
    prev.rx = Object.fromEntries(receivers.map((r) => [r.id, r.online]));
    if (ev.length) setEvents((e) => [...ev.reverse(), ...e].slice(0, 200));
  }, [tags, receivers]);

  return {
    live, devices, calibration, cfg, serverNow, connected, room: { W, H, features: room.features || {}, outline, drawn: room.outline, outerMaterial: room.outerMaterial || "brick" },
    receivers, tags, smooth, events, label, zoneLabel, isNamed, modelOf,
    history: histRef.current, firstSeen: firstSeenRef.current,
  };
}
