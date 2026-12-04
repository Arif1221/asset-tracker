// Signal + position filtering for the asset tracker.
// Pure functions / small classes, no React, no Firebase — all unit-tested in
// filter.test.mjs. Nothing here throws away raw data: the Kalman filters sit
// on top of the raw RSSI readings, which useTracker keeps in rawRef for
// offline tuning (see useTracker.js).
//
// Why filtering matters: one BLE RSSI sample can be off 8-10 dB from multipath
// or a body stepping into the path, which is roughly a 2x range error. A
// Kalman filter on RSSI plus a constant-velocity tracker on (x, y) does not
// make RSSI centimetre-accurate, but it stops the dot jumping metres on noise.

// ---- RSSI: 1-D Kalman filter with outlier rejection ----
// State is a single dBm value. Q = process noise (how fast the true RSSI can
// drift, dB^2 per reading), R = measurement noise (dB^2). Defaults suit a
// mostly-stationary tag read about once a second: Q 0.5, R 9 (3 dB std).
// A fade is one or two odd readings; this many outliers in a row is a real move.
export const REJECT_STREAK = 3;

export class RssiKalman {
  constructor({ q = 0.5, r = 9, p0 = 25 } = {}) {
    this.q = q;
    this.r = r;
    this.p0 = p0;
    this.x = null; // filtered RSSI (dBm), null until the first accepted sample
    this.p = p0; // estimate variance
    this.rejected = 0; // samples discarded as outliers
    this.streak = 0; // outliers in a row
    this.accepted = 0;
  }
  // Returns the filtered value, or the previous filtered value when the sample
  // is rejected as an outlier (>2 sigma from the prediction). The first
  // sample is always accepted — there is nothing to compare it against yet.
  // REJECT_STREAK outliers in a row re-seed the filter at the new level, or a
  // real move would be rejected forever (the gate never widens on rejects).
  update(z) {
    if (!Number.isFinite(z)) return this.x;
    if (this.x === null) {
      this.x = z;
      this.accepted++;
      return this.x;
    }
    const pPred = this.p + this.q;
    const sigma = Math.sqrt(pPred + this.r);
    if (Math.abs(z - this.x) > 2 * sigma) {
      this.rejected++;
      if (++this.streak < REJECT_STREAK) return this.x; // outlier: hold the last good estimate
      this.x = z;
      this.p = this.p0;
      this.streak = 0;
      return this.x;
    }
    this.streak = 0;
    const k = pPred / (pPred + this.r);
    this.x = this.x + k * (z - this.x);
    this.p = (1 - k) * pPred;
    this.accepted++;
    return this.x;
  }
  reset() {
    this.x = null;
    this.p = 25;
    this.rejected = 0;
    this.accepted = 0;
  }
}

// Median of the last few filtered values: kills single-sample spikes that the
// Kalman let through. Window of 3 is the median; larger windows lag more.
export const medianFilter = (values) => {
  const v = values.filter((x) => Number.isFinite(x));
  if (!v.length) return null;
  const s = [...v].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
};

// ---- Position: constant-velocity Kalman tracker on (x, y) ----
// Assets walk, they don't teleport. State [x, y, vx, vy]; a fix that implies
// a speed above maxSpeedMps (default 2 m/s, brisk walk) is treated as noise
// and does not move the track. measStd is the fix's own error estimate
// (solvePosition's residual, metres) — a shaky fix counts for less.
// P is 4x4, stored row-major. Start fairly certain of position, unsure of velocity.
const P0 = [0.09, 0, 0, 0, 0, 0.09, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

export class PositionTracker {
  constructor(x, y, { maxSpeedMps = 2, q = 0.05 } = {}) {
    this.x = x;
    this.y = y;
    this.vx = 0;
    this.vy = 0;
    this.maxSpeedMps = maxSpeedMps;
    this.q = q; // process-noise density (m^2/s^3-ish); small = trust the model
    this.p = P0.slice();
    this.rejected = 0;
    this.streak = 0; // gated fixes in a row
    this.updates = 0;
  }
  get pos() {
    return { x: this.x, y: this.y };
  }
  // Predict dt seconds ahead (constant velocity), then correct with the fix.
  // Returns the tracked position. A rejected fix still returns the prediction.
  update(fix, dtSec, measStd = 0.5) {
    const dt = Math.min(5, Math.max(0.05, dtSec || 1));
    // --- predict: x += v*dt, P = F P F' + Q ---
    const px = this.x + this.vx * dt;
    const py = this.y + this.vy * dt;
    const q = this.q * dt;
    const P = this.p;
    const F = [1, 0, dt, 0, 0, 1, 0, dt, 0, 0, 1, 0, 0, 0, 0, 1];
    const FP = matMul(F, P);
    const FPF = matMul(FP, transpose(F));
    const Q = [q * dt * dt / 3, 0, q * dt / 2, 0, 0, q * dt * dt / 3, 0, q * dt / 2, q * dt / 2, 0, q, 0, 0, q * dt / 2, 0, q];
    const Pp = FPF.map((v, i) => v + Q[i]);
    // --- gate: reject fixes that imply teleporting ---
    const dx = fix.x - px;
    const dy = fix.y - py;
    const impliedSpeed = Math.hypot(dx, dy) / dt;
    // REJECT_STREAK gated fixes in a row mean the tag really is over there (carried,
    // or the solver settled on the other mirror side): restart the track at the fix,
    // or the gate, measured from a prediction that no longer moves, rejects it forever.
    if (impliedSpeed > this.maxSpeedMps + 3 * Math.max(measStd, 0.3) / dt) {
      this.rejected++;
      if (++this.streak >= REJECT_STREAK) {
        Object.assign(this, { x: fix.x, y: fix.y, vx: 0, vy: 0, p: P0.slice(), streak: 0 });
        return this.pos;
      }
      this.x = px;
      this.y = py;
      this.p = Pp;
      return this.pos;
    }
    this.streak = 0;
    // --- correct with the measurement (H picks out x, y only) ---
    const r = Math.max(measStd, 0.1) ** 2;
    const sxx = Pp[0] + r;
    const syy = Pp[5] + r;
    const kxx = Pp[0] / sxx;
    const kxy = Pp[4] / sxx;
    const kyx = Pp[1] / syy;
    const kyy = Pp[5] / syy;
    // K is 4x2: rows [kxx, kyx], [kxy, kyy], [Pp[8]/sxx, Pp[9]/syy], [Pp[12]/sxx, Pp[13]/syy]
    const kx2 = Pp[8] / sxx;
    const ky2 = Pp[9] / syy;
    const kx3 = Pp[12] / sxx;
    const ky3 = Pp[13] / syy;
    this.x = px + kxx * dx + kyx * dy;
    this.y = py + kxy * dx + kyy * dy;
    this.vx += kx2 * dx + ky2 * dy;
    this.vy += kx3 * dx + ky3 * dy;
    // Clamp velocity to the max-speed model so one bad fix can't set the
    // track running across the room.
    const speed = Math.hypot(this.vx, this.vy);
    if (speed > this.maxSpeedMps) {
      this.vx = (this.vx / speed) * this.maxSpeedMps;
      this.vy = (this.vy / speed) * this.maxSpeedMps;
    }
    // P = (I - K H) Pp, H = [[1,0,0,0],[0,1,0,0]] so H Pp is rows 0 and 1 of Pp.
    const K = [[kxx, kyx], [kxy, kyy], [kx2, ky2], [kx3, ky3]];
    this.p = Pp.map((v, idx) => {
      const i = Math.floor(idx / 4);
      const j = idx % 4;
      return v - K[i][0] * Pp[j] - K[i][1] * Pp[4 + j];
    });
    this.updates++;
    return this.pos;
  }
}

const matMul = (a, b) => {
  const out = new Array(16).fill(0);
  for (let i = 0; i < 4; i++)
    for (let j = 0; j < 4; j++)
      for (let k = 0; k < 4; k++) out[i * 4 + j] += a[i * 4 + k] * b[k * 4 + j];
  return out;
};
const transpose = (a) => {
  const out = new Array(16);
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) out[j * 4 + i] = a[i * 4 + j];
  return out;
};

// ---- Fix quality: residual -> confidence ----
// solvePosition's `err` is the weighted RMS distance residual in metres.
// confidence 1 = exact fit, 0 = useless. quality is the human label.
export function confidenceFromErr(err, usedCount = 3) {
  if (!Number.isFinite(err)) return { confidence: 0, quality: "none" };
  const base = 1 / (1 + err); // 0.5 at 1 m residual, 0.29 at 2.5 m
  const countFactor = Math.min(1, usedCount / 3); // fewer receivers = less trust
  const confidence = Math.max(0, Math.min(1, base * (0.7 + 0.3 * countFactor)));
  const quality = err <= 0.5 ? "high" : err <= 1.0 ? "medium" : "low";
  return { confidence: +confidence.toFixed(2), quality };
}
