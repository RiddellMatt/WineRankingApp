### First friends migration applied (#593)

- [x] **OK the first migration, `20261226_friend_profiles_and_lookup_limit.sql`** (2026-12-24, PR #607). Matt gave the OK in the launcher's chat on 2026-12-25. Applied the same morning and checked through the live API as the Pro test account: lookup returns only id, name and photo; the 21st try in a day answers 429; signed-out and direct calls are refused. PR #607 merged (`3de297a`) and `find-friend` deployed, version 1, with real calls and a clean log.
