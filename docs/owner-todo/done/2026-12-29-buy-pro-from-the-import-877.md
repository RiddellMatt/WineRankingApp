### Buy Pro from the import (#877)

- [x] **Make one Sandbox purchase from "Go Pro, import all"** (2026-12-29, issue #877). On TestFlight build 131 or later; about 5 minutes. TestFlight purchases are free.
  1. Ask Claude in chat for the test spreadsheet (30 rated wines) and save it to Files on the iPhone.
  2. In Decanti, make a new account, so it is on the free plan.
  3. More, "Import your wines", "Choose file", and pick the spreadsheet.
  4. Tap "Go Pro, import all", start the purchase, and cancel in Apple's sheet. Close the Pro sheet. The list of wines should still be there, with nothing added to the cellar.
  5. Tap "Go Pro, import all" again and buy. It should say "Added 30 wines", and the cellar should have each wine once.
  6. Tell Claude what you saw, with a screenshot if anything differs.
  Why: someone who pays from this button used to get none of their wines. It is tested with a stand-in store only; Apple's real purchase sheet needs a phone and a tap from you.
  **Done 2026-12-29:** worked on build 131 for Matt, cancel first and then buy. In the database the new account is Pro and has 30 wines, each once. RevenueCat shows the test subscription from 2026-12-26 was still active and moved to the new account, so this was not a first-time purchase on that Apple ID; `purchase_completed` arrived and the import ran after it.
