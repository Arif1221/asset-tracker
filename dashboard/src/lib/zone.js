// Zone switching: the 3-scan rule, extracted from useTracker so it can be
// tested on its own. Behaviour is unchanged from the original hook, plus one
// self-check (see STALE_MS): a challenger that has been pending for a long
// time without a new scan is stale evidence and its count resets, so a tag
// can never get stuck "settling" forever on an old challenger.
//
// Inputs:
//   prev       — previous zone state { zone, challenger, count, signature, at }
//                (null on first sighting)
//   bestRx     — receiver with the shortest calibrated distance this scan
//   prevRead   — this scan's reading for the previous zone's receiver (null if none)
//   bestD      — best receiver's calibrated distance (Infinity if out of range)
//   tie        — fn(d) -> tie margin in metres for distance d
//   signature  — string identifying this scan (receiver:timestamp pairs)
//   nowMs      — server time in ms, for the stale-challenger self-check
// Returns { zone, challenger, count, signature, at, settling }.
export const STALE_MS = 30000; // a challenger older than this is stale: reset its count

export function nextZoneState(prev, bestRx, prevRead, bestD, tie, signature, nowMs) {
  if (!prev || prev.zone === bestRx || !prevRead) {
    return { zone: bestRx, challenger: null, count: 0, signature, at: nowMs, settling: false };
  }
  const bothOutOfRange = !Number.isFinite(prevRead.d) && !Number.isFinite(bestD);
  const margin = prevRead.d - bestD;
  const clearlyCloser =
    (!Number.isFinite(prevRead.d) && Number.isFinite(bestD)) ||
    (Number.isFinite(margin) && margin > tie(bestD));
  if (bothOutOfRange || !clearlyCloser) {
    return { zone: prev.zone, challenger: null, count: 0, signature, at: nowMs, settling: bestRx !== prev.zone };
  }
  // Self-check: a challenger carried over from a scan more than STALE_MS ago
  // is not three fresh wins — start its count again.
  const stale = prev.challenger === bestRx && prev.at && nowMs - prev.at > STALE_MS;
  const changedScan = signature !== prev.signature;
  const count = (prev.challenger === bestRx && !stale ? prev.count : 0) + (changedScan ? 1 : 0);
  const settling = count < 3;
  return {
    zone: settling ? prev.zone : bestRx,
    challenger: settling ? bestRx : null,
    count: settling ? count : 0,
    signature,
    at: nowMs,
    settling,
  };
}

// Zone candidates from a solved position: every placed receiver, at its straight-line distance
// from the dot. The nearest wins, the same rule that shades the zones on the map, so the zone
// named always matches the zone the dot is drawn in (and walls are already allowed for in the dot).
export const dotReads = (pos, rxPos) =>
  Object.entries(rxPos).map(([rx, p]) => ({ rx, d: Math.hypot(pos.x - p.x, pos.y - p.y), dist: { far: false } }));
