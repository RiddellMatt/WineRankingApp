### Wine photos get the same storage rule as profile photos (#608)

- [x] **OK the migration `20261230_wine_photo_urls_own_storage.sql`** (2026-12-25, #608). Done 2026-12-26, after Matt's approval in the night shift's chat: 0 of 54 wines failed the rule before, the rule is on and validated, and 54 wines remain. Checked on a Testuser wine inside a transaction that was rolled back: an outside address and an empty entry were refused, an address in our own storage was accepted. Not done: adding a photo through the app itself.
