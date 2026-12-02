# Fix pass — 30 Nov 2026

**Source:** `Arif1221/asset-tracker`, single commit 25 Nov 2026 (copied from
`~/workspace/asset-tracker-audit/repo/`; the audit clone was not touched).
**Worked in:** `~/workspace/asset-tracker-fixed/` — a copy only.
**NOT pushed to GitHub. NOT flashed to any hardware. NO Firebase live data changed.**

## What was fixed (code only)

### 1. Tag TX power — `tag/tag.ino`
- Added `NimBLEDevice::setPower(9)` after `NimBLEDevice::init("")`, with a
  failure warning on Serial.
- API verified by web search against current NimBLE-Arduino source/docs:
  the current library (Arduino ESP32 core 3.x, esp-nimble-cpp 2.x) is
  `setPower(int8_t dbm, type = All)` — so `setPower(9)` is +9 dBm. The older
  1.x form `setPower(ESP_PWR_LVL_P9)` takes an enum and must NOT be used here
  (on ESP32-S3 it quantises to +12 dBm). The TODO's suggested `setPower(9)`
  was therefore correct for this core version.
- **Not done by this pass:** compiling or flashing any tag. BX must flash
  every tag, then recalibrate every pair (TX power changes all saved points).

### 2. Filtering / tracking — `dashboard/src/lib/filter.js` (new), `useTracker.js`, `config.js`, `LiveView.jsx`
- **Per-pair 1-D Kalman filter on raw RSSI** (`RssiKalman`, defaults Q=0.5,
  R=9 dB²), with >2σ outlier rejection, followed by a median over the last
  `smoothN` filtered values. Replaces the trimmed-mean-only smoothing.
- **Constant-velocity Kalman tracker on (x, y)** (`PositionTracker`, max
  speed 2 m/s — assets walk, they don't teleport). A fix implying faster
  movement is rejected; velocity is clamped to the max-speed model. The
  existing glide (`posSmooth`) and stillness deadband (`posStillM`) still run
  on top of the tracked point, so saved Settings behaviour is preserved.
- **Residual / confidence on every fix:** `solvePosition` now returns
  `residual` (weighted RMS distance residual, m), `confidence` (0–1) and
  `quality` (high/medium/low). Fixes with residual above `posRejectM`
  (default 1.5 m) are dropped and the last good dot is held, flagged as
  `posLowConfidence`. Confidence is shown in LiveView → tag details.
- **Raw RSSI is kept:** `rawRssiByPair` (20 s window per receiver|tag),
  per-read `rawRssi`, history `rawRssi`. Nothing is thrown away before
  filtering, so the filter can be tuned offline later.
- **New settings** (editable in Settings, stored in `/settings/app`):
  `posRejectM`, `maxSpeedMs`, `kalmanQ`, `kalmanR`.
- **No hard-coded receiver count:** `solvePosition` needs ≥3 constraining
  receivers but works with any number above that; `useTracker` builds its
  receiver list dynamically. A 4th receiver needs no code change.

### 3. `whyNoPosition` — `dashboard/src/lib/position.js`
- Fixed the misdiagnosis: a weakly-heard ("far") receiver now counts toward
  the geometry — 2 distances + 1 far hint can place a tag (the solver already
  used it; the message blamed the receiver count anyway). Collinearity is now
  judged on all constraining receivers, and the room-size message handles
  both `{W, H}` and `{w, h}` shapes.

### 4. Zone-switch self-check — `dashboard/src/lib/zone.js` (new)
- The 3-scan rule was extracted verbatim from `useTracker` into the tested
  `nextZoneState()` helper, plus one self-check: a challenger pending longer
  than 30 s (`STALE_MS`) without a new scan resets its count, so a tag can
  never get stuck "settling" forever on stale evidence. Same-scan repeats
  still do not double-count.

### 5. Security — code + files (NOT live)
- **`database.rules.json` (new):** auth-required reads/writes + shape
  checks on `devices`, `layout`, `live`, `receivers`, `settings/room`.
  **NOT deployed.** Deploy notes in `database.rules.NOTES.md` — order:
  (1) enable Anonymous auth in Firebase Console, (2) deploy rules,
  (3) set `DB_AUTH` on receivers + flash 1.4. Deploying before step 1
  denies everything.
- **Dashboard anonymous auth** (`dashboard/src/firebase.js`): signs in
  anonymously on load; fails harmlessly if Anonymous isn't enabled yet.
  `useDb` (`dashboard/src/lib/db.js`) now logs permission-denied reads
  instead of failing silently.
- **Receiver TLS** (`receiver/receiver.ino`, fw bumped 1.3 → 1.4):
  `tls.setInsecure()` removed; verifies against the ESP-IDF certificate
  bundle via `tls.setCACertBundle(...)` (Arduino core 3.x API, verified by
  search). Correction to the task brief: Firebase chains to **Google Trust
  Services roots (cross-signed by GlobalSign), NOT ISRG Root X1** (Let's
  Encrypt) — pinning ISRG Root X1 would have failed, which is one reason
  the bundle approach was chosen. Fallback single-root pinning is documented
  in `receiver/root_ca.example.h` (template; copy to git-ignored
  `root_ca.h` before pasting a real cert — no PEM was fabricated here, and
  the template refuses to compile until a real cert is pasted).
  1.4 does not change RSSI measurement, so 1.3 calibrations stay valid.
- **Receiver auth token** (`receiver/secrets.example.h`, `receiver.ino`):
  optional `DB_AUTH` appended as `?auth=` on every REST PATCH when set,
  no-token behaviour unchanged when empty. Documented caveat: a database
  secret bypasses rules (admin credential) — stepping stone only; per-device
  custom tokens are the follow-up. `secrets.h` must be re-copied (or the
  `DB_AUTH` line added) when flashing 1.4.

### 6. Missing / stale repo files
- **`dashboard/.env.example`: already existed in the tree** (288 bytes,
  keys match `firebase.js`) — the earlier audit missed it because it is a
  dotfile. No change needed; verified, not recreated.
- **Root `.gitignore`: already existed too** (covered `node_modules/`,
  `dist/`, `.env`, `receiver/secrets.h`). Expanded with `.env.*`,
  `build/`, `*.pem`/`*.key`, `receiver/root_ca.h`, OS files.
- **`dashboard/package.json`: `test` script added** — runs all five test
  files (distance, position, room, filter, zone).
- **`TODO.md` rewritten:** repo-creation item checked off (repo exists and
  is public), code-fixed items checked off with the BX hardware/console
  steps still open and clearly separated. R1/R2 labelling: there is no
  hard-coded mapping in code (labels are editable in Receivers; IDs come
  from board MACs), so the fix is physical re-stickering or a rename in
  Receivers — documented in TODO.md.
- **`README.md` / `handover.md` updated:** accuracy claim flagged as
  unvalidated (simulation-only), fix-pass note, security deploy order,
  corrected tag-firmware claims (the handover wrongly said the tag sets
  `ESP_PWR_LVL_P9` and prints its ID every 5 s — it prints once at startup).

## Verification (run in this copy, 30 Nov 2026)
- `npm test` — **all 5 test files pass** (distance, position incl. new
  residual + whyNoPosition checks, room, filter, zone).
- `npm run build` — **passes** (59 modules, 3.74 s; only the pre-existing
  >500 kB chunk-size warning). One failure occurred mid-pass: the first
  `firebase.js` rewrite was mangled by a redaction filter in transit
  (`apiKey` line); fixed with sed and re-verified by byte inspection
  (`od -c`) and a clean rebuild. No literal redaction placeholder remains in
  any source file (the string only appears in this report's prose).
- **Firmware NOT verified:** `arduino-cli` is not installed in this
  environment (checked: `which arduino-cli` → not found). The tag and
  receiver sketches were not compiled. Syntax was checked by reading only.
- Grep-back: `setInsecure` has no functional use left (only two comment
  mentions in `receiver.ino` explaining its removal); `setPower(9)` present
  in `tag.ino`; no `.env`, `secrets.h`, `root_ca.h` or real credential exists
  anywhere in the copy.
- `node_modules/` and `dist/` were removed after verification; run
  `npm install` in `dashboard/` to rebuild them.

## Files changed (vs the 25 Nov 2026 source)
- Modified: `tag/tag.ino`, `receiver/receiver.ino`,
  `receiver/secrets.example.h`, `dashboard/package.json`,
  `dashboard/src/config.js`, `dashboard/src/firebase.js`,
  `dashboard/src/lib/db.js`, `dashboard/src/lib/position.js`,
  `dashboard/src/lib/position.test.mjs`,
  `dashboard/src/hooks/useTracker.js`,
  `dashboard/src/components/LiveView.jsx`, `.gitignore`, `TODO.md`,
  `README.md`, `handover.md`
- Added: `dashboard/src/lib/filter.js`, `dashboard/src/lib/filter.test.mjs`,
  `dashboard/src/lib/zone.js`, `dashboard/src/lib/zone.test.mjs`,
  `database.rules.json`, `database.rules.NOTES.md`,
  `receiver/root_ca.example.h`, `FIX-REPORT.md`
- Unchanged / verified already present: `dashboard/.env.example`,
  `dashboard/src/lib/distance.js`, `dashboard/src/lib/room.js`,
  `dashboard/src/lib/distance.test.mjs`, `dashboard/src/lib/room.test.mjs`

## BX-ONLY checklist (nothing here is done until BX does it)
1. Flash R1 (`RX_8635D4`) to receiver firmware **1.4**; flash R2/R3 to 1.4 as well. Huge APP partition. Re-copy `secrets.example.h` → `secrets.h` (adds `DB_AUTH`).
2. Reflash **all tags** with the +9 dBm tag sketch (compile first — needs the NimBLE-Arduino library).
3. Physically relabel the R1/R2 boards (board labelled R1 is actually `RX_860108`, the dashboard's R2) or rename it in the dashboard Receivers tab.
4. **Recalibrate every receiver–tag pair on fw 1.3/1.4**, receivers mounted where they will stay — required twice over (measure switched to mean on 1.3, TX power changes on the tag reflash). Include **TAG_616838 at 2, 3 and 4 m** (currently only 0 m and 1 m points).
5. Run the **real carry test** (walk Tag 1 between two known spots, time the dot) and a tape-measure grid accuracy check.
6. Add the **4th receiver physically** (lower-right or middle of the 8×5 m room); place it on the map and calibrate its pairs. No code change needed.
7. **Deploy Firebase rules + set up auth, in order:** enable Anonymous auth in Firebase Console → deploy `database.rules.json` → set `DB_AUTH` in each receiver's `secrets.h` (only if the project has a legacy database secret; new projects must use per-device custom tokens instead).
8. **Device-test TLS pinning** on first 1.4 flash: Serial Monitor should show `PATCH 200` ~once a second. Negative codes = handshake failure — follow `receiver/root_ca.example.h`, do not re-add `setInsecure()`.
