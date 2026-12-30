### Vivino import on your iPhone (#231)

- [x] **Import your Vivino zip in the app** (2026-12-29, issue #231, to-do session). About 5 minutes, on TestFlight build 131 or later.
  1. Save the zip from Vivino's email to Files, without unzipping it. Never put it in the repo or an issue: the repo is public.
  2. In Decanti, open Settings, "Import your wines", and choose the zip. The preview should find 3 wines with your ratings.
  3. Finish, check the cellar, then import it again: nothing should be added.
  4. Tell Claude what you saw. A sparkling rosé may show "Rosé" as its grape; that one is known.
  Why: the import code reads this file, but nobody has tried it through the iPhone's file picker.
  **Done 2026-12-29:** imported on the iPhone (build 130) into the test account. All 3 wines are there with the right ratings, notes and types (read in the database). Not repeated on the phone: a second import, which the import code handles in a test with the same file.
