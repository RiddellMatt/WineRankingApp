### Free accounts can edit a full cellar (#581)

- [x] **OK the migration `20261229_free_cellar_edit_stored.sql`** (2026-12-25, #581). Done 2026-12-26, after Matt's approval in the night shift's chat: applied before #682 merged. The live function has the new clause and still stops at 20 wines.
- [x] **OK a live check on the free test account** (2026-12-25, #581, criterion 12). Done 2026-12-26 on `testdecanti+free@gmail.com`, inside a transaction that was rolled back: with 21 tried wines and no Pro, an edit saved, a new tried wine was refused ("Free cellar is full."), and a wishlist bottle could not be moved in. The account is as it was: free, no wines.
