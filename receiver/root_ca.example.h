// Fallback: pin the single Firebase root certificate instead of the whole
// ESP-IDF bundle. Only needed if tls.setCACertBundle() in receiver.ino fails
// to link or verify on your board — try the bundle first, it is the default.
// This is a TEMPLATE: copy it to root_ca.h (git-ignored) before pasting a
// real certificate into it. Never commit the real root_ca.h — it is not
// secret by itself, but keeping cert material out of the repo avoids confusion
// about which cert is live.
//
// HOW TO GET THE REAL ROOT CERTIFICATE (do not paste a cert from memory or
// from a random blog — a wrong or expired PEM breaks every upload):
//   1. On a computer with openssl, run:
//        openssl s_client -connect <your-project>-default-rtdb.<region>.firebasedatabase.app:443 -showcerts
//      (use your own DB_URL host from secrets.h)
//   2. Copy the LAST certificate in the chain (the root CA) — the block from
//      -----BEGIN CERTIFICATE----- to -----END CERTIFICATE-----.
//   3. Paste it below as ROOT_CA, replacing the placeholder, then in
//      receiver.ino replace the setCACertBundle line with:
//        tls.setCACert(ROOT_CA);
//      and add #include "root_ca.h" at the top.
//
// WHICH ROOT TO EXPECT: Firebase Realtime Database chains to Google Trust
// Services roots (GTS Root R1 / R4), cross-signed by the GlobalSign Root CA —
// NOT to ISRG Root X1 (that is Let's Encrypt's root; pinning it will fail).
// The GlobalSign root in the chain expires 2028-01-28: plan a firmware update
// before then if you pin it. The bundle approach in receiver.ino avoids this
// expiry problem entirely, which is why it is the default.
//
// NEVER re-add tls.setInsecure() as a "temporary" fix: it silently accepts any
// certificate and defeats the point of this file.
#pragma once

// Placeholder — the firmware will NOT compile with this in place on purpose.
// Replace the whole string with the real PEM fetched as above.
#error "root_ca.h: replace ROOT_CA with the real Firebase root certificate fetched via openssl (see instructions above), or use the ESP-IDF bundle in receiver.ino instead."

// const char* ROOT_CA = R"EOF(
// -----BEGIN CERTIFICATE-----
// ... paste the real root certificate here ...
// -----END CERTIFICATE-----
// )EOF";
