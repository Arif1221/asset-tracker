import { useEffect, useState } from "react";
import { ref, onValue, set, update } from "firebase/database";
import { db } from "../firebase";

// Subscribe to a Realtime Database path; returns its value (or the fallback when empty)
// A refused read is thrown while rendering: main.jsx catches it and shows the sign-in form.
export function useDb(path, fallback = {}) {
  const [val, setVal] = useState(fallback);
  const [err, setErr] = useState(null);
  useEffect(() => onValue(ref(db, path), (s) => setVal(s.val() ?? fallback), setErr), [path]);
  if (err) throw err;
  return val;
}

// Writes resolve to true once the database has the value, or false when it was refused.
// App.jsx listens for "write-failed" and tells the user, so callers needn't.
const tell = async (send) => {
  try {
    await send();
    return true;
  } catch (e) {
    console.error("Write failed:", e);
    window.dispatchEvent(new CustomEvent("write-failed", { detail: e?.code || String(e) }));
    return false;
  }
};
export const write = (path, value) => tell(() => set(ref(db, path), value));
export const writeMany = (updates) => tell(() => update(ref(db), updates)); // multi-path atomic update

// Forget tags: their names and every receiver's live reading. Calibration stays, so a tag that comes back keeps it.
export const removeTags = (rxIds, tagIds) =>
  writeMany(Object.fromEntries(tagIds.flatMap((id) => [[`devices/${id}`, null], ...rxIds.map((rx) => [`live/${rx}/${id}`, null])])));
