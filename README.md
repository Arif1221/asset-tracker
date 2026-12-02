# BLE Asset Tracker

Track where things are in a room with small Bluetooth tags.

- **Tags** (`tag/`) are ESP32 boards that broadcast their name every 100 ms.
- **Receivers** (`receiver/`) are ESP32 boards that listen for the tags and send their signal strength to Firebase once a second.
- **Dashboard** (`dashboard/`) is a React app. It turns signal strength into distances, zones and a position on a floor plan, and handles calibration and room setup.

Signal strength gives an estimate, not an exact position: expect about ±0.5–1 m in the middle of the room with three receivers, and more near the walls. That figure is unvalidated — it comes from simulation, not a field test. Realistic BLE RSSI accuracy is 1–3 m; do the carry test and a tape-measure grid check in TODO.md before trusting any number. The dashboard now shows a confidence for each position fix (LiveView → tag details) and drops fixes with a bad residual instead of jumping the dot.

> **30 Nov 2026 fix pass:** tag TX power (+9 dBm), Kalman RSSI + position tracking, fix confidence, `whyNoPosition` and zone-switch fixes, locked Firebase rules file, TLS certificate verification, `npm test`. See `FIX-REPORT.md`. The rules file is **not deployed** and no hardware was flashed — see TODO.md for the BX-only steps (flash R1/tags to 1.4, relabel boards, recalibrate every pair, deploy rules after enabling Anonymous auth).

## Quick start

**Dashboard**
1. `cd dashboard && npm install`
2. Copy `.env.example` to `.env` and fill in your Firebase web app values.
3. `npm run dev`

**Receiver firmware** (Arduino IDE, ESP32 board package 3.x)
1. Copy `receiver/secrets.example.h` to `receiver/secrets.h` and fill in Wi-Fi (2.4 GHz only) and the database URL. If you already have a `secrets.h` from firmware ≤ 1.3, add the new optional `DB_AUTH` line (see `database.rules.NOTES.md` — only set it after deploying the locked rules).
2. Board: ESP32 Dev Module. **Tools → Partition Scheme → Huge APP**. The default scheme is too small.
3. Upload. The Serial Monitor (115200 baud) should show `PATCH 200` about once a second. Firmware 1.4 verifies the server's TLS certificate (no more `setInsecure()`); on first flash, check the Serial Monitor — a failed handshake shows as negative PATCH codes, and the board restarts after 2 min of failed uploads.

**Tag firmware**: upload `tag/tag.ino`. It prints its `TAG_xxxxxx` ID on the Serial Monitor. Tags now transmit at +9 dBm — reflash every tag, then recalibrate every pair (TX power changes all saved calibration points).

## Security — read before deploying anywhere
- `database.rules.json` locks the database to signed-in users only, but it is **not deployed**. Deploy order: (1) enable Anonymous auth in Firebase Console, (2) deploy the rules, (3) set `DB_AUTH` on receivers + flash 1.4. Full notes in `database.rules.NOTES.md`. The repo is public and the old rules are test mode — do not skip this.
- Receivers verify TLS against the ESP-IDF certificate bundle. If that fails on your board, pin the single Firebase root per `receiver/root_ca.example.h` (copy to `root_ca.h` first). Never re-add `setInsecure()`.

## More
- `handover.md`: how the whole system works, the data layout, the settings and troubleshooting.
- `dashboard/README.md`: dashboard details and self-checks.
- `TODO.md`: open work.

`.env` and `receiver/secrets.h` are git-ignored. Never commit them.
