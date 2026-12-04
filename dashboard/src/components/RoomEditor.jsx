import { write } from "../lib/db";
import { MATERIALS, WALLS, WALL_TYPES } from "../lib/room";
import { EditNum, EditText } from "./ui";

const NEW = {
  door: { type: "door", wall: "top", at: 0.5, len: 0.9, label: "Door" },
  opening: { type: "opening", wall: "bottom", at: 1, len: 2, label: "Gate" },
  window: { type: "window", wall: "right", at: 1, len: 1.2, label: "Window" },
  block: { type: "block", x: 1, y: 1, w: 1.2, h: 0.6, label: "Table" },
  wall: { type: "wall", x1: 1, y1: 1, x2: 3, y2: 1, material: "drywall", label: "" },
};
// Typical sizes (m); edit them after adding. Drawn only: furniture doesn't change the estimate.
const FURNITURE = { Table: [1.2, 0.6], Desk: [1.4, 0.7], Chair: [0.5, 0.5], Shelf: [1, 0.4], Cabinet: [0.8, 0.5], Sofa: [2, 0.9], Bed: [2, 1.6], Rack: [1.2, 0.8] };
const KIND = { block: "Furniture", wall: "Inner wall", cutout: "Not room (cut-out)" };

/* Room size and features, edited in place under the map. Every change saves to
   /settings/room, so all open dashboards redraw at once. */
export function RoomEditor({ t }) {
  const { W, H, features } = t.room;
  const base = "settings/room/features";
  const set = (id, key, v) => write(`${base}/${id}/${key}`, v);
  const add = (f) => write(`${base}/${Date.now().toString(36)}`, f);
  const r1 = (v) => Math.round(v * 10) / 10;
  // A bent wall is a chain: the next piece starts where this one ends, turned 90°
  const bend = (f) => {
    const dx = f.x2 - f.x1, dy = f.y2 - f.y1, L = Math.hypot(dx, dy) || 1;
    add({ ...f, label: "", x1: f.x2, y1: f.y2, x2: r1(Math.min(W, Math.max(0, f.x2 - dy / L))), y2: r1(Math.min(H, Math.max(0, f.y2 + dx / L))) });
  };
  const material = (id, f) => (
    <select value={f.material || "brick"} aria-label="Material" onChange={(e) => set(id, "material", e.target.value)}>
      {Object.entries(MATERIALS).map(([k, m]) => <option key={k} value={k}>{m.name} · {m.loss} dB</option>)}
    </select>
  );
  const num = (id, f, key, label, min = 0) => <EditNum value={f[key]} step={0.1} min={min} ariaLabel={label} onSave={(v) => set(id, key, v)} />;
  const list = Object.entries(features).sort(([a], [b]) => a.localeCompare(b));
  const along = (wall) => (wall === "left" || wall === "right" ? "from top" : "from left");

  return (
    <div className="fp-edit">
      <div className="fp-edit-size">
        <b>Room size</b>
        <label>Width <EditNum value={W} step={0.1} min={1} onSave={(v) => write("settings/room/w", v)} ariaLabel="Room width" /> m</label>
        <label>Length <EditNum value={H} step={0.1} min={1} onSave={(v) => write("settings/room/h", v)} ariaLabel="Room length" /> m</label>
      </div>

      <div className="table-wrap">
        <table className="table stack-sm">
          <thead><tr><th>Name</th><th>Type</th><th>Where</th><th>Size</th><th /></tr></thead>
          <tbody>
            {list.length === 0 && <tr><td colSpan={5} className="empty">No doors, windows or furniture yet. Add them below so the map matches the real room.</td></tr>}
            {list.map(([id, f]) => (
              <tr key={id}>
                <td><EditText value={f.label} placeholder="Name" ariaLabel="Feature name" onSave={(v) => set(id, "label", v || null)} /></td>
                <td>
                  {KIND[f.type] ? <>{KIND[f.type]}{f.type !== "block" && <> {material(id, f)}</>}</> : (
                    <select value={f.type} aria-label="Type" onChange={(e) => set(id, "type", e.target.value)}>
                      {Object.entries(WALL_TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                    </select>
                  )}
                </td>
                <td className="nowrap">
                  {f.type === "wall" ? (
                    <>from {num(id, f, "x1", "Start, from left wall")}, {num(id, f, "y1", "Start, from top wall")} to {num(id, f, "x2", "End, from left wall")}, {num(id, f, "y2", "End, from top wall")} m</>
                  ) : f.type === "block" || f.type === "cutout" ? (
                    <>x {num(id, f, "x", "From left wall")} y {num(id, f, "y", "From top wall")} m</>
                  ) : (
                    <>
                      <select value={f.wall} aria-label="Wall" onChange={(e) => set(id, "wall", e.target.value)}>
                        {Object.entries(WALLS).map(([k, v]) => <option key={k} value={k}>{v} wall</option>)}
                      </select>{" "}
                      <EditNum value={f.at} step={0.1} min={0} ariaLabel={`Position ${along(f.wall)}`} onSave={(v) => set(id, "at", v)} /> m {along(f.wall)}
                    </>
                  )}
                </td>
                <td className="nowrap">
                  {f.type === "wall" ? (
                    <button className="btn quiet" onClick={() => bend(f)}>+ Bend</button>
                  ) : f.type === "block" || f.type === "cutout" ? (
                    <>{num(id, f, "w", "Width", 0.1)} × {num(id, f, "h", "Depth", 0.1)} m</>
                  ) : (
                    <><EditNum value={f.len} step={0.1} min={0.1} ariaLabel="Width" onSave={(v) => set(id, "len", v)} /> m wide</>
                  )}
                </td>
                <td className="r"><button className="btn quiet" onClick={() => write(`${base}/${id}`, null)}>Remove</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="fp-edit-add">
        <button className="btn" onClick={() => add(NEW.door)}>+ Door</button>
        <button className="btn" onClick={() => add(NEW.opening)}>+ Gate / opening</button>
        <button className="btn" onClick={() => add(NEW.window)}>+ Window</button>
        <button className="btn" onClick={() => add(NEW.wall)}>+ Inner wall</button>
        <button className="btn" onClick={() => add({ type: "cutout", x: r1(W / 2), y: 0, w: r1(W / 2), h: r1(H / 2), material: "brick" })}>+ Cut-out corner</button>
        <select value="" aria-label="Add furniture" onChange={(e) => {
          const [w, h] = FURNITURE[e.target.value];
          add({ type: "block", x: 1, y: 1, w, h, label: e.target.value });
        }}>
          <option value="" disabled>+ Furniture…</option>
          {Object.keys(FURNITURE).map((k) => <option key={k} value={k}>{k}</option>)}
        </select>
      </div>
      <p className="hint">Positions are in metres from the left and top walls. Doors and windows are measured along their wall. <b>Inner walls</b> and <b>cut-outs</b> (parts of the bounding box that aren't room, for L- or U-shaped rooms) weaken the signal by their material's loss, and the position estimate allows for that; use <b>+ Bend</b> to continue a wall round a corner. Furniture is drawn only.</p>
    </div>
  );
}
