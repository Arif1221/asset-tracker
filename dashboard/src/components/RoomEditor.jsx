import { write } from "../lib/db";
import { MATERIALS, WALL_TYPES } from "../lib/room";
import { EditNum, EditText } from "./ui";

// Typical sizes (m); resize on the map. Drawn only: furniture doesn't change the estimate.
const FURNITURE = { Table: [1.2, 0.6], Desk: [1.4, 0.7], Chair: [0.5, 0.5], Shelf: [1, 0.4], Cabinet: [0.8, 0.5], Sofa: [2, 0.9], Bed: [2, 1.6], Rack: [1.2, 0.8] };
const KIND = { block: "Furniture", wall: "Wall", cutout: "Not room" };

/* Room size plus a short list of what's in the room. Everything is placed, moved and
   resized by dragging it on the map; this list only adds, names, sets materials and removes.
   Every change saves to /settings/room, so all open dashboards redraw at once. */
export function RoomEditor({ t }) {
  const { W, H, features } = t.room;
  const base = "settings/room/features";
  const set = (id, key, v) => write(`${base}/${id}/${key}`, v);
  const add = (f) => write(`${base}/${Date.now().toString(36)}`, f);
  const r1 = (v) => Math.round(v * 10) / 10;
  const cx = r1(W / 2), cy = r1(H / 2);
  const list = Object.entries(features).sort(([a], [b]) => a.localeCompare(b));
  // A bent wall is a chain: the next piece starts where this one ends, turned 90°. Drag its end after.
  const bend = (f) => {
    const dx = f.x2 - f.x1, dy = f.y2 - f.y1, L = Math.hypot(dx, dy) || 1;
    add({ ...f, label: "", x1: f.x2, y1: f.y2, x2: r1(Math.min(W, Math.max(0, f.x2 - dy / L))), y2: r1(Math.min(H, Math.max(0, f.y2 + dx / L))) });
  };

  return (
    <div className="fp-edit">
      <div className="fp-edit-add">
        <b>Add</b>
        <button className="btn" onClick={() => add({ type: "wall", x1: r1(W / 4), y1: cy, x2: r1((W * 3) / 4), y2: cy, material: "drywall", label: "" })}>Wall</button>
        <button className="btn" onClick={() => add({ type: "door", wall: "top", at: r1(W / 2 - 0.45), len: 0.9, label: "Door" })}>Door</button>
        <button className="btn" onClick={() => add({ type: "window", wall: "right", at: r1(H / 2 - 0.6), len: 1.2, label: "Window" })}>Window</button>
        <button className="btn" onClick={() => add({ type: "opening", wall: "bottom", at: r1(W / 2 - 1), len: 2, label: "Gate" })}>Gate</button>
        <button className="btn" onClick={() => add({ type: "cutout", x: cx, y: 0, w: r1(W / 2), h: cy, material: "brick" })}>Cut a corner</button>
        <select value="" aria-label="Add furniture" onChange={(e) => {
          const [w, h] = FURNITURE[e.target.value];
          add({ type: "block", x: r1(cx - w / 2), y: r1(cy - h / 2), w, h, label: e.target.value });
        }}>
          <option value="" disabled>Furniture…</option>
          {Object.keys(FURNITURE).map((k) => <option key={k} value={k}>{k}</option>)}
        </select>
      </div>
      <p className="hint">
        <b>Drag</b> anything on the map to move it. Drag a wall’s <b>end dot</b> to stretch or angle it; walls that meet move together. Drag the <b>corner dot</b> to resize furniture or a cut-out. Doors, windows and gates snap to the nearest wall.
        Keyboard: focus an item, arrow keys move it 0.1 m, Delete removes it.
        Walls and cut-outs (for L- or U-shaped rooms) weaken the signal by their material, and positions allow for it; furniture is drawn only.
      </p>

      <div className="fp-edit-size">
        <b>Room size</b>
        <label>Width <EditNum value={W} step={0.1} min={1} onSave={(v) => write("settings/room/w", v)} ariaLabel="Room width" /> m</label>
        <label>Length <EditNum value={H} step={0.1} min={1} onSave={(v) => write("settings/room/h", v)} ariaLabel="Room length" /> m</label>
      </div>

      {list.length > 0 && (
        <div className="table-wrap">
          <table className="table stack-sm">
            <thead><tr><th>Name</th><th>Type</th><th /></tr></thead>
            <tbody>
              {list.map(([id, f]) => (
                <tr key={id}>
                  <td><EditText value={f.label} placeholder="Name" ariaLabel="Name" onSave={(v) => set(id, "label", v || null)} /></td>
                  <td className="nowrap">
                    {f.type === "wall" || f.type === "cutout" ? (
                      <>{KIND[f.type]}{" "}
                        <select value={f.material || "brick"} aria-label="Material" onChange={(e) => set(id, "material", e.target.value)}>
                          {Object.entries(MATERIALS).map(([k, m]) => <option key={k} value={k}>{m.name} · {m.loss} dB</option>)}
                        </select>
                      </>
                    ) : f.type === "block" ? KIND.block : (
                      <select value={f.type} aria-label="Type" onChange={(e) => set(id, "type", e.target.value)}>
                        {Object.entries(WALL_TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                      </select>
                    )}
                  </td>
                  <td className="r nowrap">
                    {f.type === "wall" && <button className="btn quiet" onClick={() => bend(f)}>Add bend</button>}{" "}
                    <button className="btn quiet" onClick={() => write(`${base}/${id}`, null)}>Remove</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
