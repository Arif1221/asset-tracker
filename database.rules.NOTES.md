# database.rules.json — deploy notes (read before deploying)

The rules file itself is pure JSON (Firebase Realtime Database rules do not
allow comments), so the explanation lives here.

## What the rules do

- Every read and write requires `auth != null`. The old test-mode rules let
  anyone with the database URL read, change or delete everything; these do not.
- Shape checks (`.validate`) on the paths the system actually writes:
  `devices/{id}` label is a string, `layout/{rx}` has numeric x/y,
  `live/{rx}/{tag}` has a numeric `rssi` in [-120, 0] plus a timestamp,
  `receivers/{rx}` has numeric `lastSeen` and string `fw`, `settings/room`
  width is numeric. Deletes bypass `.validate`, so removing a tag still works.

## Deploy order — do not skip steps

1. **Firebase Console > Authentication > Sign-in method > enable Anonymous.**
   The dashboard signs in anonymously (`dashboard/src/firebase.js`). Until
   Anonymous is enabled that sign-in fails harmlessly and the dashboard keeps
   working against the old test-mode rules.
2. **Deploy the rules** (Console > Realtime Database > Rules, paste the file,
   or `firebase deploy --only database`).
   Deploying before step 1 denies EVERYTHING, including the dashboard.
3. **Receivers:** set `DB_AUTH` in each receiver's `secrets.h` (see
   `receiver/secrets.example.h`) and flash receiver firmware **1.4**.

## Known limitation (stepping stone, not the end state)

Receivers using `DB_AUTH` with a legacy database secret **bypass these rules**
— the secret is an admin credential. That keeps receivers working while the
dashboard moves to auth. The follow-up is per-device custom tokens (each
receiver signs in as its own Firebase user), after which `live` and
`receivers` writes can be restricted to `auth.uid === $rx`. Until then, any
signed-in client can write live data — vastly better than test mode (open to
the whole internet), but not per-device isolation. Rotate the secret if it
leaks. New Firebase projects have no legacy database secrets at all — they
must use per-device custom tokens from the start.
