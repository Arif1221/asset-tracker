# TODO

Open work, most useful first. Items marked [x] were fixed in code in the
30 Nov 2026 fix pass (see FIX-REPORT.md) — but several still need BX on
hardware or in the Firebase Console before they are truly done.

## Hardware and firmware — BX ONLY
- [ ] **Flash R1 (`RX_8635D4`) to receiver firmware 1.4.** R2 and R3 run 1.3; flash all three to 1.4 (TLS verification + optional DB_AUTH). Use the Huge APP partition scheme. 1.4 does not change RSSI measurement, so 1.3 calibrations stay valid — but see the recalibration item below, which is still required for other reasons.
- [ ] **Tag firmware: reflash every tag.** The +9 dBm fix is in code now (`tag/tag.ino` calls `NimBLEDevice::setPower(9)` — verified against the current NimBLE-Arduino 2.x API for Arduino ESP32 core 3.x), but no tag runs it until it is compiled and flashed. Then **recalibrate**: TX power changes every saved calibration point.
- [ ] **Label the boards with their IDs.** The board labelled R1 is `RX_860108`, which the dashboard calls R2. There is no hard-coded R1/R2 mapping in the code — receiver labels are editable in the dashboard's Receivers tab — so fix it physically (re-sticker the boards) or rename it in Receivers. Do not "fix" it by editing an ID in code; the IDs come from the boards' MACs.
- [ ] **Wi-Fi coverage.** Receivers only use 2.4 GHz. R3 dropped off at −77 dBm Wi-Fi. Keep the hotspot or router close, and turn off hotspot auto-off.
- [ ] **Tag battery life.** Tags never sleep, so they only run on USB power. Add light sleep between broadcasts before using coin cells.

## Calibration and accuracy — BX ONLY (hardware steps, not done by the fix pass)
- [ ] **Recalibrate every receiver–tag pair on firmware 1.3/1.4**, with each receiver mounted where it will stay. A pair switches to the steadier average signal on its first new capture; older points are kept under `pointsOld`. Required because the measure switched from strongest-packet to mean on 1.3, and again because the tags' TX power changes to +9 dBm.
- [ ] **TAG_616838 has only 0 m and 1 m points**, so it can't be measured beyond 1 m. Capture 2, 3 and 4 m too.
- [ ] **Carry test.** Walk Tag 1 between two known spots and time how long the dot takes to follow. The 3.5–5 s figure comes from simulation only. Also do a tape-measure grid check: the README's ±0.5–1 m claim has never been field-tested.
- [ ] **Fourth receiver (physical).** With three receivers, some spots in the 8 × 5 m room fit two positions almost equally. A receiver in the lower-right or the middle removes that. The code already supports any number of receivers ≥ 3 — no code change is needed to add one, just place it, save its position, and calibrate its pairs.

## Security (before the field or a public repo)
- [x] **Firebase rules file created** (`database.rules.json` + `database.rules.NOTES.md`): auth-required reads/writes plus shape checks. **NOT DEPLOYED and NOT LIVE** — deploying is a BX console step, in this order: (1) enable Anonymous auth in Firebase Console, (2) deploy the rules, (3) set DB_AUTH in receivers and flash 1.4. Deploying the rules before step 1 denies everything.
- [x] **Receivers no longer skip TLS checks.** `tls.setInsecure()` is gone; firmware 1.4 verifies against the ESP-IDF certificate bundle (`tls.setCACertBundle(...)`). **Still needs a BX device test** on first flash — watch Serial for PATCH codes; a handshake failure shows as negative codes. Fallback (single-root pinning) is documented in `receiver/root_ca.example.h`. Do not re-add `setInsecure()`.
- [ ] **Per-device receiver auth (follow-up).** Receivers using a DB_AUTH database secret bypass the rules (admin credential). Move them to per-device custom tokens, then restrict `live`/`receivers` writes to `auth.uid === $rx`. See `database.rules.NOTES.md`.

## Code — fixed 30 Nov 2026
- [x] **Tag TX power in code:** `NimBLEDevice::setPower(9)` added to `tag/tag.ino` (reflash still needed — see above).
- [x] **Filtering:** per-pair 1-D Kalman on raw RSSI with >2σ outlier rejection (`dashboard/src/lib/filter.js`), median over the last N filtered values, constant-velocity Kalman tracker on (x, y) with a 2 m/s max-speed model, and a residual gate (`posRejectM`, default 1.5 m) that drops bad fixes instead of jumping the dot. Raw RSSI is kept (`rawRssiByPair`, per-read `rawRssi`, history `rawRssi`) for offline tuning. New settings: `posRejectM`, `maxSpeedMs`, `kalmanQ`, `kalmanR`.
- [x] **Fix confidence:** `solvePosition` now returns `residual`, `confidence` (0–1) and `quality` (high/medium/low) on every fix; shown in LiveView tag details, and low-confidence fixes are flagged.
- [x] **whyNoPosition fixed:** a weakly-heard ("far") receiver now counts toward the geometry (2 distances + 1 far hint can place a tag), and collinearity is judged on all constraining receivers.
- [x] **Zone-switch self-check:** the 3-scan rule is extracted to `dashboard/src/lib/zone.js` with tests; a challenger pending longer than 30 s without a new scan resets its count, so a tag can't get stuck "settling" forever.
- [x] **Tests + build:** `npm test` runs all five test files (distance, position, room, filter, zone); `npm run build` passes.
- [ ] The Impeccable design tooling reports setup issues: run `/impeccable doctor`.

## Repo
- [x] **Create the GitHub repository and push `main`.** Done — repo `Arif1221/asset-tracker` is public on GitHub (single commit, 25 Nov 2026). Note: it was pushed while Firebase was still in test mode; lock the rules (above) before relying on that. **This fix pass was NOT pushed** — the fixed copy lives in `~/workspace/asset-tracker-fixed/`; pushing is BX's call.
- [x] **`.gitignore` exists and was expanded** (was already in the tree: `node_modules/`, `dist/`, `.env`, `receiver/secrets.h`; added `.env.*`, `build/`, `*.pem`/`*.key`, `receiver/root_ca.h`, OS files). `dashboard/.env.example` also already existed in the tree and matches `firebase.js` — the earlier audit missed both dotfiles.
