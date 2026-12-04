/* Room features: doors, gates/openings and windows sit on a wall; furniture is a box.
   Stored at /settings/room/features/{id}:
     wall item: { type: "door" | "opening" | "window", wall: "top" | "right" | "bottom" | "left", at, len, label? }
     box:       { type: "block", x, y, w, h, label? }
   All values in metres; `at` runs from the wall's left end (top/bottom) or top end (left/right). */

export const WALL_TYPES = { door: "Door", opening: "Gate / opening", window: "Window" };
export const WALLS = { top: "Top", right: "Right", bottom: "Bottom", left: "Left" };

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, Number(v) || 0));

// Where a wall item lies: start point P, unit vector u along the wall, unit normal n into the room.
// Position and width are clamped so an item never runs past its wall, even after the room shrinks.
export function wallSpan(f, W, H) {
  const horiz = f.wall === "top" || f.wall === "bottom";
  const L = horiz ? W : H;
  const len = clamp(f.len, 0.1, L);
  const at = clamp(f.at, 0, L - len);
  const P = { top: [at, 0], bottom: [at, H], left: [0, at], right: [W, at] }[f.wall] || [at, 0];
  const u = horiz ? [1, 0] : [0, 1];
  const n = { top: [0, 1], bottom: [0, -1], left: [1, 0], right: [-1, 0] }[f.wall] || [0, 1];
  return { P, u, n, len, at };
}

// Door leaf hinged at P, drawn open 90° into the room. Returns points in metres plus the SVG sweep flag.
export function doorSwing(f, W, H) {
  const { P, u, n, len } = wallSpan(f, W, H);
  const end = [P[0] + u[0] * len, P[1] + u[1] * len];   // closed leaf tip
  const open = [P[0] + n[0] * len, P[1] + n[1] * len];  // open leaf tip
  // y grows downward, so a positive cross product is a clockwise turn from u to n
  const sweep = u[0] * n[1] - u[1] * n[0] > 0 ? 1 : 0;
  return { P, end, open, len, sweep };
}

export const clampBox = (f, W, H) => {
  const w = clamp(f.w, 0.1, W), h = clamp(f.h, 0.1, H);
  return { x: clamp(f.x, 0, W - w), y: clamp(f.y, 0, H - h), w, h };
};

// Grid step that keeps roughly 5-12 labelled lines across any room size
export const gridStep = (W, H) => { const m = Math.max(W, H); return m > 60 ? 10 : m > 25 ? 5 : m > 12 ? 2 : 1; };

/* Room shape and signal-blocking walls.
     inner wall: { type: "wall", x1, y1, x2, y2, material, label? }  (chain several for a bent wall)
     cut-out:    { type: "cutout", x, y, w, h, material }  area that is NOT room (L- or U-shaped rooms);
                 its edges are walls too.
   Loss per wall at 2.4 GHz, typical published figures: measure your own wall if it matters. */
export const MATERIALS = {
  drywall: { name: "Drywall / partition", loss: 3 },
  wood: { name: "Wood / door", loss: 4 },
  glass: { name: "Glass", loss: 3 },
  brick: { name: "Brick", loss: 8 },
  concrete: { name: "Concrete", loss: 12 },
  metal: { name: "Metal", loss: 20 },
};
const lossOf = (f) => (Number.isFinite(f.loss) ? f.loss : (MATERIALS[f.material] ?? MATERIALS.brick).loss);

export const clampWall = (f, W, H) => ({
  x1: clamp(f.x1, 0, W), y1: clamp(f.y1, 0, H), x2: clamp(f.x2, 0, W), y2: clamp(f.y2, 0, H),
});

// Walls the signal passes through, and the areas that are not part of the room
export function roomGeometry(features = {}, W, H) {
  const walls = [], holes = [];
  for (const f of Object.values(features || {})) {
    if (f?.type === "wall") {
      const w = clampWall(f, W, H);
      walls.push({ a: [w.x1, w.y1], b: [w.x2, w.y2], loss: lossOf(f) });
    } else if (f?.type === "cutout") {
      const { x, y, w, h } = clampBox(f, W, H);
      holes.push({ x, y, w, h });
      const c = [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
      for (let i = 0; i < 4; i++) walls.push({ a: c[i], b: c[(i + 1) % 4], loss: lossOf(f) });
    }
  }
  return { walls, holes };
}

const side = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
// Strict crossing: touching an end or running along a wall doesn't count
export const crosses = (p, q, a, b) => side(p, q, a) * side(p, q, b) < 0 && side(a, b, p) * side(a, b, q) < 0;
// Total wall loss (dB) on the straight path p -> q
export const wallLoss = (p, q, walls = []) => walls.reduce((s, w) => s + (crosses(p, q, w.a, w.b) ? w.loss : 0), 0);
export const inHole = (x, y, holes = []) => holes.some((h) => x > h.x && x < h.x + h.w && y > h.y && y < h.y + h.h);

const r1 = (v) => Math.round(v * 10) / 10;
const sameSpot = (a, b) => Math.abs(a[0] - b[0]) < 1e-6 && Math.abs(a[1] - b[1]) < 1e-6;

/* What a drag on the map changes, as { featureId: { field: value } }, ready to save.
   features = values when the drag started, p = pointer now [x, y], d = [dx, dy] since the start (m).
   mode: "move" the whole thing, "size" (furniture / cut-out corner handle), "p1" / "p2" (wall ends).
   Wall ends that sit on the same corner move together, so a bent wall stays joined. */
export function dragFeature(features, id, mode, p, d, W, H) {
  const f = features[id];
  const out = {};
  if (!f) return out;
  if (f.type === "block" || f.type === "cutout") {
    if (mode === "size") {
      out[id] = { w: r1(Math.max(0.1, Math.min(W - f.x, f.w + d[0]))), h: r1(Math.max(0.1, Math.min(H - f.y, f.h + d[1]))) };
    } else {
      const b = clampBox({ ...f, x: f.x + d[0], y: f.y + d[1] }, W, H);
      out[id] = { x: r1(b.x), y: r1(b.y) };
    }
  } else if (f.type === "wall") {
    for (const e of mode === "p1" ? [1] : mode === "p2" ? [2] : [1, 2]) {
      const from = [f[`x${e}`], f[`y${e}`]];
      const to = mode === "move" ? [from[0] + d[0], from[1] + d[1]] : p;
      const x = r1(Math.min(W, Math.max(0, to[0]))), y = r1(Math.min(H, Math.max(0, to[1])));
      for (const [oid, o] of Object.entries(features)) {
        if (o?.type !== "wall") continue;
        for (const k of [1, 2]) if (sameSpot([o[`x${k}`], o[`y${k}`]], from)) out[oid] = { ...out[oid], [`x${k}`]: x, [`y${k}`]: y };
      }
    }
  } else {
    // door / gate / window: snaps to the nearest wall, centred on the pointer
    const gaps = { top: p[1], bottom: H - p[1], left: p[0], right: W - p[0] };
    const wall = Object.keys(gaps).reduce((a, b) => (gaps[b] < gaps[a] ? b : a));
    const along = wall === "top" || wall === "bottom" ? p[0] : p[1];
    out[id] = { wall, at: r1(Math.max(0, along - (Number(f.len) || 1) / 2)) };
  }
  return out;
}
