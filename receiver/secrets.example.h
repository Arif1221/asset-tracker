// Copy this file to secrets.h (same folder) and fill in your values. Never commit secrets.h.
// Receivers only connect on 2.4 GHz Wi-Fi.
// If you already have a secrets.h from firmware <= 1.3, add the DB_AUTH line below.
const char* WIFI_SSID = "your-wifi-name";
const char* WIFI_PASS = "your-wifi-password";
const char* DB_URL    = "https://your-project-default-rtdb.your-region.firebasedatabase.app";
// Optional: Firebase database secret (legacy credential) or a per-device auth
// token, sent as ?auth= on every REST request. Leave "" for the old no-token
// behaviour. Only set this once database.rules.json is deployed — before that
// the database is in test mode and the token adds nothing. WARNING: a database
// secret bypasses security rules entirely and gives full read/write access;
// anyone who reads it off a receiver (USB cable) owns the database. Rotate it
// if it leaks, and treat per-device auth (custom tokens) as the follow-up.
// Get a legacy secret at Firebase Console > Project settings > Service
// accounts > Database secrets (only exists for older projects; new projects
// must use per-device custom tokens instead — see database.rules.json).
const char* DB_AUTH   = "";
