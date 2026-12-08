import { write, writeMany } from "../lib/db";
import { MATERIALS, SHAPES, WALL_TYPES, outlineToDb, resizeRoom, shape } from "../lib/room";
import { EditNum, EditText } from "./ui";

// Typical sizes (m); resize on the map. Drawn only: furniture doesn't change the estimate.
const FURNITURE = { Table: [1.2, 0.6], Desk: [1.4, 0.7], Chair: [0.5, 0.5], Shelf: [1, 0.4], Cabinet: [0.8, 0.5], Sofa: [2, 0.9], Bed: [2, 1.6], Rack: [1.2, 0.8] };
const KIND = { block: "Furniture", wall: "Wall" };

/* Room size plus a short list of what's in the room. Everything is placed, moved and
   resized by dragging it on the map; this list only adds, names, sets materials and removes.
   Every change saves to /settings/room, so all open dashboards redraw at once. */
export function RoomEditor({ t }) {
  const { W, H, features, outerMaterial } = t.room;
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
        <button className="btn" onClick={() => add({ type: "door", x: cx, y: 0, len: 0.9, label: "Door" })}>Door</button>
        <button className="btn" onClick={() => add({ type: "window", x: W, y: cy, len: 1.2, label: "Window" })}>Window</button>
        <button className="btn" onClick={() => add({ type: "opening", x: cx, y: H, len: 2, label: "Gate" })}>Gate</button>
        <select value="" aria-label="Add furniture" onChange={(e) => {
          const [w, h] = FURNITURE[e.target.value];
          add({ type: "block", x: r1(cx - w / 2), y: r1(cy - h / 2), w, h, label: e.target.value });
        }}>
          <option value="" disabled>Furniture…</option>
          {Object.keys(FURNITURE).map((k) => <option key={k} value={k}>{k}</option>)}
        </select>
      </div>
      <div className="fp-edit-add">
        <b>Room shape</b>
        {Object.keys(SHAPES).map((k) => (
          <button key={k} className="btn quiet" onClick={() => write("settings/room/outline", outlineToDb(shape(k, W, H)))}>{k}</button>
        ))}
        <label>Outer walls{" "}
          <select value={outerMaterial} aria-label="Outer wall material" onChange={(e) => write("settings/room/outerMaterial", e.target.value)}>
            {Object.entries(MATERIALS).map(([k, m]) => <option key={k} value={k}>{m.name} · {m.loss} dB</option>)}
          </select>
        </label>
      </div>
      <p className="hint">
        <b>Shape the room:</b> drag a black <b>corner</b> to move it, drag a <b>+</b> on any wall to bend it there (an L, V, U, anything), double-click a corner to remove it.
        Inner walls work the same way: drag their ends, drag their <b>+</b> to bend. Ends snap straight and join when dropped on each other; lengths show on every wall.
        Drag furniture, doors, windows and gates to move them (they stick to the nearest wall, inner walls too, and open toward the side you drop them on). Resize furniture by its corner dot and doors, windows and gates by the dots at their ends, or type a size in the list below.
        Keyboard: focus an item or corner, arrow keys move it 0.1 m, Delete removes it.
        Walls weaken the signal by their material and positions allow for it; furniture is drawn only.
      </p>

      <div className="fp-edit-size">
        <b>Map area</b>
        <label>Width <EditNum value={W} step={0.1} min={1} onSave={(v) => writeMany(resizeRoom(t.room, "w", v))} ariaLabel="Map width" /> m</label>
        <label>Length <EditNum value={H} step={0.1} min={1} onSave={(v) => writeMany(resizeRoom(t.room, "h", v))} ariaLabel="Map length" /> m</label>
      </div>

      {list.length > 0 && (
        <div className="table-wrap">
          <table className="table stack-sm">
            <thead><tr><th>Name</th><th>Type and size</th><th /></tr></thead>
            <tbody>
              {list.map(([id, f]) => (
                <tr key={id}>
                  <td><EditText value={f.label} placeholder="Name" ariaLabel="Name" onSave={(v) => set(id, "label", v || null)} /></td>
                  <td>
                    {f.type === "wall" ? (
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
                    {/* size under the type: a column of its own made the list scroll sideways */}
                    {f.type === "block" ? <div>
                      <EditNum value={f.w} step={0.1} min={0.1} onSave={(v) => set(id, "w", v)} ariaLabel="Width" /> ×{" "}
                      <EditNum value={f.h} step={0.1} min={0.1} onSave={(v) => set(id, "h", v)} ariaLabel="Depth" /> m
                    </div> : f.type !== "wall" && <div>
                      <EditNum value={f.len} step={0.1} min={0.2} onSave={(v) => set(id, "len", v)} ariaLabel="Width" /> m wide
                    </div>}
                  </td>
                  <td className="r">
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
