# database.rules.json — deploy notes (read before deploying)

The rules file itself is pure JSON, so the explanation lives here.

## What the rules do

- Only accounts listed at `/admins/{User UID}: true` can read or write. Being
  signed in is not enough: anyone who can load the dashboard can create an
  account with its public web key.
- Shape checks (`.validate`) on the paths the system writes: `devices/{id}`
  label is a string, `layout/{rx}` has numeric x/y, `live/{rx}/{tag}` has a
  numeric `rssi` in [-120, 0] plus a timestamp, `receivers/{rx}` has numeric
  `lastSeen` and string `fw`, `settings/room` width is numeric. Deletes bypass
  `.validate`, so removing a tag still works.

## Deploy order — do not skip steps

Everything keeps working on the old open rules until step 4.

1. **Firebase Console > Authentication > Sign-in method:** enable
   **Email/Password**, and turn **Anonymous** off if it is on.
2. **Authentication > Users > Add user:** create the dashboard account and copy
   its **User UID**. In **Realtime Database > Data**, add `admins` with a child
   named exactly that UID and the value `true` (boolean, not text).
3. **Receivers:** set `DB_AUTH` in each `secrets.h` (see
   `receiver/secrets.example.h`), flash firmware **1.4**, and check that the
   Serial Monitor shows `PATCH 200`.
4. **Deploy the rules:** Console > Realtime Database > Rules, paste the file.
5. Open the dashboard. It now asks for the account from step 2. If it says the
   account has no access, check the UID under `admins`.
6. Check that `admins` holds **only** your UID. Until step 4 the database was open,
   so anyone could have added themselves.

## Known limitation (stepping stone, not the end state)

Receivers using `DB_AUTH` with a legacy database secret **bypass these rules**:
the secret is an admin credential, and anyone who reads it off a receiver owns
the database. The follow-up is per-device custom tokens (each receiver signs in
as its own Firebase user), with rules that let `auth.uid === $rx` write only its
own `live` and `receivers` entries. Rotate the secret if it leaks. New Firebase
projects have no legacy database secrets and need custom tokens from the start.
