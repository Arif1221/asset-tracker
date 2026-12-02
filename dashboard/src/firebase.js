import { initializeApp } from "firebase/app";
import { getAuth, signInAnonymously } from "firebase/auth";
import { getDatabase } from "firebase/database";

// Values come from .env (see .env.example). Web config is not secret,
// but keeping it in .env makes it easy to switch projects.
const env = import.meta.env;
const firebaseConfig = {
  apiKey: env.VITE_FB_API_KEY,
  authDomain: env.VITE_FB_AUTH_DOMAIN,
  databaseURL: env.VITE_FB_DATABASE_URL,
  projectId: env.VITE_FB_PROJECT_ID,
  appId: env.VITE_FB_APP_ID,
};

// Without these the Firebase SDK throws while the page loads and the screen stays blank.
const missing = ["VITE_FB_API_KEY", "VITE_FB_DATABASE_URL", "VITE_FB_PROJECT_ID", "VITE_FB_APP_ID"].filter((k) => !env[k]);
export const configError = missing.length ? `Missing in .env: ${missing.join(", ")}` : null;
const app = configError ? null : initializeApp(firebaseConfig);
export const db = configError ? null : getDatabase(app);

// Anonymous sign-in: database.rules.json requires auth != null for every read
// and write, so the dashboard must be signed in before the locked rules are
// deployed. Enable "Anonymous" under Firebase Console > Authentication >
// Sign-in method first; until then this fails harmlessly (auth/operation-
// not-allowed) and the dashboard keeps working against the old test-mode
// rules. Do NOT deploy database.rules.json before enabling Anonymous auth —
// every read/write would be denied. Receivers authenticate separately via
// the optional DB_AUTH token in receiver/secrets.h (see database.rules.json).
if (app) {
  signInAnonymously(getAuth(app)).catch((e) => {
    console.warn("Anonymous sign-in failed (enable it in Firebase Console > Authentication):", e?.code || e);
  });
}
