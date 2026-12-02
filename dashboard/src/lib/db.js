import { useEffect, useState } from "react";
import { ref, onValue, set, update } from "firebase/database";
import { db } from "../firebase";

// Subscribe to a Realtime Database path; returns its value (or the fallback when empty)
// The error callback matters: with locked rules (database.rules.json) a denied
// read used to fail silently and the dashboard just showed nothing. Now it
// logs the reason — usually Anonymous auth not enabled yet, or the rules
// deployed before auth was set up.
export function useDb(path, fallback = {}) {
  const [val, setVal] = useState(fallback);
  useEffect(
    () =>
      onValue(
        ref(db, path),
        (s) => setVal(s.val() ?? fallback),
        (e) => console.warn(`Firebase read denied at /${path} (${e?.code || e}). Check Authentication > Anonymous is enabled and database.rules.json is deployed.`)
      ),
    [path]
  );
  return val;
}

export const write = (path, value) => set(ref(db, path), value);
export const writeMany = (updates) => update(ref(db), updates); // multi-path atomic update

// Forget tags: their names and every receiver's live reading. Calibration stays, so a tag that comes back keeps it.
export const removeTags = (rxIds, tagIds) =>
  writeMany(Object.fromEntries(tagIds.flatMap((id) => [[`devices/${id}`, null], ...rxIds.map((rx) => [`live/${rx}/${id}`, null])])));
