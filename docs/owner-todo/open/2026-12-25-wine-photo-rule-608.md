### Wine photos get the same storage rule as profile photos (#608)

Added 2026-12-25 by the night shift, from the pull request for #608. It is one database change (a migration), which isn't applied. It needs no app build.

- [ ] **OK the migration `20261230_wine_photo_urls_own_storage.sql`** (2026-12-25, #608). Once the pull request is merged, reply "apply the wine photo migration" and stay in the chat. Claude first counts, read-only, the wines that don't meet the rule (0 on 2026-12-26). If it is still 0, Claude applies the migration and counts again; if not, nothing is applied and Claude tells you the number. Then, on `testdecanti@gmail.com`, Claude adds a photo to a wine, saves, reloads, removes it, and checks that existing wine photos still show. Why: wine photos should follow the same privacy rule as profile photos before the store listings are public.
