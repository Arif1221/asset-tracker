/* Room features: doors, gates/openings and windows sit on a wall; furniture is a box.
   Stored at /settings/room/features/{id}:
     wall item: { type: "door" | "opening" | "window", wall: "top" | "right" | "bottom" | "left", at, len, label? }
     box:       { type: "block", x, y, w, h, label? }
   All values in metres; `at` runs from the wall's left end (top/bottom) or top end (left/right). */

export const WALL_TYPES = { door: "Door", opening: "Gate / opening", window: "Window" };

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

// Door leaf hinged at P, drawn open 90° into the room. Takes a span from featureSpan / wallSpan.
// Returns points in metres plus the SVG sweep flag.
export function doorSwing({ P, u, n, len }) {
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
     outline:    settings/room/outline = [{x, y}, ...] corners in order; its edges are the outer walls
                 (any shape: L, U, T, V, ...). Missing = the W × H rectangle.
     inner wall: { type: "wall", x1, y1, x2, y2, material, label? }  (bent walls are chains of these)
     door / gate / window: { type, x, y, len, label? }  sits on the outer wall nearest (x, y).
                 Older ones use { wall: "top" | ..., at } on the W × H box and still work.
   Loss per wall at 2.4 GHz, typical published figures: measure your own wall if it matters. */
export const MATERIALS = {
  drywall: { name: "Drywall / partition", loss: 3 },
  wood: { name: "Wood / door", loss: 4 },
  glass: { name: "Glass", loss: 3 },
  brick: { name: "Brick", loss: 8 },
  concrete: { name: "Concrete", loss: 12 },
  metal: { name: "Metal", loss: 20 },
};
const lossOf = (f) => (Number.isFinite(f?.loss) ? f.loss : (MATERIALS[f?.material] ?? MATERIALS.brick).loss);

const r1 = (v) => Math.round(v * 10) / 10;
const inBox = (p, W, H) => [r1(clamp(p[0], 0, W)), r1(clamp(p[1], 0, H))];

export const clampWall = (f, W, H) => ({
  x1: clamp(f.x1, 0, W), y1: clamp(f.y1, 0, H), x2: clamp(f.x2, 0, W), y2: clamp(f.y2, 0, H),
});

// Room outline as [[x, y], ...]; the W × H rectangle until one is drawn
export function roomOutline(raw, W, H) {
  const pts = Object.values(raw || {}).filter((p) => p && Number.isFinite(p.x) && Number.isFinite(p.y)).map((p) => [clamp(p.x, 0, W), clamp(p.y, 0, H)]);
  return pts.length >= 3 ? pts : [[0, 0], [W, 0], [W, H], [0, H]];
}
export const outlineToDb = (pts) => pts.map(([x, y]) => ({ x, y }));

// Database changes for a new room width or length (key "w" / "h"). Corners of a drawn room that sit on
// the far wall move with it; the others are measured positions and stay. drawn = the outline as stored.
export function resizeRoom({ W, H, drawn }, key, v) {
  const [axis, old] = key === "w" ? ["x", W] : ["y", H];
  const out = { [`settings/room/${key}`]: v };
  for (const [i, p] of Object.entries(drawn || {})) if (Math.abs(p?.[axis] - old) < 1e-6) out[`settings/room/outline/${i}/${axis}`] = v;
  return out;
}

// Starting shapes; bend them from there
export const SHAPES = {
  Rectangle: (W, H) => [[0, 0], [W, 0], [W, H], [0, H]],
  "L shape": (W, H) => [[0, 0], [W / 2, 0], [W / 2, H / 2], [W, H / 2], [W, H], [0, H]],
  "U shape": (W, H) => [[0, 0], [W / 3, 0], [W / 3, H / 2], [(2 * W) / 3, H / 2], [(2 * W) / 3, 0], [W, 0], [W, H], [0, H]],
  "T shape": (W, H) => [[0, 0], [W, 0], [W, H / 2], [(2 * W) / 3, H / 2], [(2 * W) / 3, H], [W / 3, H], [W / 3, H / 2], [0, H / 2]],
};
export const shape = (name, W, H) => SHAPES[name](W, H).map((p) => inBox(p, W, H));

// Shoelace: > 0 when the corners run clockwise on screen (y grows downward)
export const signedArea = (poly) => poly.reduce((s, a, i) => { const b = poly[(i + 1) % poly.length]; return s + a[0] * b[1] - b[0] * a[1]; }, 0);

export const inPolygon = (x, y, poly) => {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
};
const nearestOnSegment = (p, a, b) => {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const t = clamp(((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1e-12), 0, 1);
  return { x: a[0] + t * dx, y: a[1] + t * dy, t };
};
// Closest point on the outline: { x, y, d, i (edge index), t (0-1 along the edge) }
export const nearestOnPolygon = (x, y, poly) => poly.reduce((best, a, i) => {
  const q = nearestOnSegment([x, y], a, poly[(i + 1) % poly.length]);
  const d = Math.hypot(q.x - x, q.y - y);
  return !best || d < best.d ? { ...q, d, i } : best;
}, null);

// Every wall a door / gate / window can sit in: the outer walls, then the inner walls
export const wallSegments = (features, outline, W, H) => [
  ...outline.map((a, i) => ({ a, b: outline[(i + 1) % outline.length], outer: true })),
  ...Object.values(features || {}).filter((f) => f?.type === "wall").map((f) => {
    const w = clampWall(f, W, H);
    return { a: [w.x1, w.y1], b: [w.x2, w.y2], loss: lossOf(f) };
  }),
];

// Where a door / gate / window lies: start P, unit u along the wall, unit n to the side it opens into
// (into the room on an outer wall; on an inner wall, the side it was dropped on). seg = index in segs.
export function featureSpan(f, outline, W, H, segs = wallSegments({}, outline, W, H)) {
  let x = f.x, y = f.y;
  if (!Number.isFinite(x) || !Number.isFinite(y)) {
    // older items: { wall: "top", at } on the W x H box -> its middle, then onto the nearest wall
    const w = wallSpan(f, W, H);
    [x, y] = [w.P[0] + (w.u[0] * w.len) / 2, w.P[1] + (w.u[1] * w.len) / 2];
  }
  const near = segs.map((g) => nearestOnSegment([x, y], g.a, g.b));
  const seg = near.reduce((bi, q, i) => (Math.hypot(q.x - x, q.y - y) < Math.hypot(near[bi].x - x, near[bi].y - y) ? i : bi), 0);
  const { a, b, outer } = segs[seg];
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1e-6;
  const u = [(b[0] - a[0]) / L, (b[1] - a[1]) / L];
  const len = clamp(f.len, 0.1, L);
  const at = clamp(near[seg].t * L - len / 2, 0, L - len);
  const s = outer ? (signedArea(outline) > 0 ? 1 : -1) : u[0] * (y - a[1]) - u[1] * (x - a[0]) >= 0 ? 1 : -1;
  return { P: [a[0] + u[0] * at, a[1] + u[1] * at], u, n: [0 - u[1] * s, u[0] * s + 0], len, at, seg }; // "0 -" and "+ 0" turn -0 into 0
}

// What the signal loses through a doorway instead of the wall: a gate is open, a door is wood, a window glass
const GAP_LOSS = { opening: 0, door: MATERIALS.wood.loss, window: MATERIALS.glass.loss };

// Walls the signal passes through: inner walls plus the outer walls (which matter in L / U rooms),
// each cut where a door / gate / window sits so that stretch loses only what the doorway does
export function roomGeometry(features = {}, W, H, outline = roomOutline(null, W, H), outerMaterial = "brick") {
  const outer = lossOf({ material: outerMaterial });
  const segs = wallSegments(features, outline, W, H).map((g) => ({ ...g, loss: g.outer ? outer : g.loss }));
  const gaps = segs.map(() => []);
  for (const f of Object.values(features || {})) {
    if (!(f?.type in GAP_LOSS)) continue;
    const sp = featureSpan(f, outline, W, H, segs);
    gaps[sp.seg].push([sp.at, sp.at + sp.len, GAP_LOSS[f.type]]);
  }
  const walls = [];
  segs.forEach((g, i) => {
    const L = Math.hypot(g.b[0] - g.a[0], g.b[1] - g.a[1]);
    const pt = (t) => [g.a[0] + ((g.b[0] - g.a[0]) * t) / (L || 1), g.a[1] + ((g.b[1] - g.a[1]) * t) / (L || 1)];
    let from = 0;
    for (const [s0, s1, loss] of gaps[i].sort((p, q) => p[0] - q[0])) {
      if (s0 > from) walls.push({ a: pt(from), b: pt(s0), loss: g.loss });
      if (loss > 0) walls.push({ a: pt(Math.max(s0, from)), b: pt(s1), loss });
      from = Math.max(from, s1);
    }
    if (from < L) walls.push({ a: pt(from), b: g.b, loss: g.loss });
  });
  return { walls, outline };
}

const side = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
// Strict crossing: touching an end or running along a wall doesn't count
export const crosses = (p, q, a, b) => side(p, q, a) * side(p, q, b) < 0 && side(a, b, p) * side(a, b, q) < 0;
// Total wall loss (dB) on the straight path p -> q
export const wallLoss = (p, q, walls = []) => walls.reduce((s, w) => s + (crosses(p, q, w.a, w.b) ? w.loss : 0), 0);

/* Snapping, so square corners and joined walls are easy by hand:
   a point within JOIN of another corner lands exactly on it; otherwise each axis within LINE of
   a neighbour lines up with it (straight walls, right angles). */
const JOIN = 0.3, LINE = 0.25;
export function snap(p, joins = [], lines = []) {
  const hit = joins.find((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) < JOIN);
  if (hit) return [hit[0], hit[1]];
  let [x, y] = p;
  for (const q of lines) {
    if (Math.abs(x - q[0]) < LINE) x = q[0];
    if (Math.abs(y - q[1]) < LINE) y = q[1];
  }
  return [x, y];
}

// Outline edits: "v" moves corner i, "mid" adds a bend in edge i (after corner i)
export function dragOutline(outline, mode, i, p, W, H) {
  const n = outline.length;
  const near = mode === "v" ? [outline[(i + n - 1) % n], outline[(i + 1) % n]] : [outline[i], outline[(i + 1) % n]];
  const q = snap(inBox(p, W, H), [], near);
  const out = outline.slice();
  if (mode === "v") out[i] = q;
  else out.splice(i + 1, 0, q);
  return out;
}
export const removeCorner = (outline, i) => (outline.length > 3 ? outline.filter((_, k) => k !== i) : outline);

const sameSpot = (a, b) => Math.abs(a[0] - b[0]) < 1e-6 && Math.abs(a[1] - b[1]) < 1e-6;
const wallEnds = (features, skip) => Object.entries(features).filter(([id, o]) => o?.type === "wall" && id !== skip)
  .flatMap(([, o]) => [[o.x1, o.y1], [o.x2, o.y2]]);

/* What a drag on the map changes, as { featureId: { field: value } }, ready to save.
   features = values when the drag started, p = pointer now [x, y], d = [dx, dy] since the start (m).
   mode: "move" the whole thing, "size" (furniture corner), "p1" / "p2" (wall ends),
   "mid" (bend a wall: it splits at the pointer into itself + a new wall `newId`).
   Wall ends that sit on the same corner move together, so a bent wall stays joined;
   a dragged end snaps onto other wall ends and outline corners, and lines up with its own wall. */
export function dragFeature(features, id, mode, p, d, W, H, { outline = [], newId } = {}) {
  const f = features[id];
  const out = {};
  if (!f) return out;
  if (f.type === "block") {
    if (mode === "size") {
      out[id] = { w: r1(Math.max(0.1, Math.min(W - f.x, f.w + d[0]))), h: r1(Math.max(0.1, Math.min(H - f.y, f.h + d[1]))) };
    } else {
      const b = clampBox({ ...f, x: f.x + d[0], y: f.y + d[1] }, W, H);
      out[id] = { x: r1(b.x), y: r1(b.y) };
    }
  } else if (f.type === "wall") {
    const a = [f.x1, f.y1], b = [f.x2, f.y2];
    if (mode === "mid") {
      const q = snap(inBox(p, W, H), [], [a, b]);
      out[id] = { x2: q[0], y2: q[1] };
      if (newId) out[newId] = { type: "wall", material: f.material || "brick", x1: q[0], y1: q[1], x2: f.x2, y2: f.y2 };
      return out;
    }
    for (const e of mode === "p1" ? [1] : mode === "p2" ? [2] : [1, 2]) {
      const from = e === 1 ? a : b;
      let to;
      if (mode === "move") to = inBox([from[0] + d[0], from[1] + d[1]], W, H);
      else to = snap(inBox(p, W, H), [...wallEnds(features, id).filter((q) => !sameSpot(q, from)), ...outline], [e === 1 ? b : a]);
      for (const [oid, o] of Object.entries(features)) {
        if (o?.type !== "wall") continue;
        for (const k of [1, 2]) if (sameSpot([o[`x${k}`], o[`y${k}`]], from)) out[oid] = { ...out[oid], [`x${k}`]: to[0], [`y${k}`]: to[1] };
      }
    }
  } else if (mode === "e1" || mode === "e2") {
    // door / gate / window end: the other end stays put, the width follows the pointer along the wall
    const segs = wallSegments(features, outline, W, H);
    const w = featureSpan(f, outline, W, H, segs);
    const g = segs[w.seg], L = Math.hypot(g.b[0] - g.a[0], g.b[1] - g.a[1]);
    const A = w.P, B = [A[0] + w.u[0] * w.len, A[1] + w.u[1] * w.len];
    const fixed = mode === "e1" ? B : A, dir = mode === "e1" ? -1 : 1;
    const along = dir * ((p[0] - fixed[0]) * w.u[0] + (p[1] - fixed[1]) * w.u[1]);
    const len = r1(clamp(along, 0.2, mode === "e1" ? w.at + w.len : L - w.at));
    // centre nudged 5 cm to the side it opens into, so an inner-wall door keeps its side
    const c = [fixed[0] + dir * w.u[0] * len / 2 + w.n[0] * 0.05, fixed[1] + dir * w.u[1] * len / 2 + w.n[1] * 0.05];
    out[id] = { x: Math.round(c[0] * 100) / 100, y: Math.round(c[1] * 100) / 100, len, wall: null, at: null };
  } else {
    // door / gate / window: remember the point; it is drawn on the outer wall nearest to it
    const [x, y] = inBox(p, W, H);
    out[id] = { x, y, wall: null, at: null };
  }
  return out;
}
