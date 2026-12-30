### Remove a retired function (#411)

- [x] **Delete `tmp-resave-avatars` in Supabase** (2026-12-22, issue #411). Dashboard > Edge Functions > `tmp-resave-avatars` > Delete. Why it matters: only tidiness. It was a one-off that re-saved two profile photos, and it now does nothing (needs a sign-in, then answers 410). Claude can't delete functions through the connector.
  **Done 2026-12-29:** Matt deleted it; the live function list no longer has it.
