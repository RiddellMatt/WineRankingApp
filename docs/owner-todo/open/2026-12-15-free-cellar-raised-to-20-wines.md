### Free cellar raised to 20 wines

- [ ] **Ship the 20-wine build and check the store text** (2026-12-15, free cellar 20 PR #310)
  1. ~~Apply `20261219_free_cellar_cap_20.sql` to production.~~ Done 2026-12-15: Claude applied it and confirmed the database cap is 20.
  2. ~~Ship the next TestFlight build so the app shows "x/20 free".~~ Done: the build started 2026-12-22 (`3e714a34`) includes #310.
  3. App Store Connect → Decanti → the version's description, promotional text and screenshots: change any "8 wines" to 20 (Claude can read them first and send the change once you approve).
  Why: builds already out still say 8 free wines, and the store page should match what the app offers.
