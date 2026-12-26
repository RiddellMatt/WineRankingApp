### Vivino and CellarTracker exports for the importer test (#231)

Release blocker: the import has only been tested with made-up files. Matt has no account on either service, so both start from new accounts with about 5 wines each. Use wines you have really had, because reviews on both are public. Include one with an accent in its name, one with no vintage, and one half-star rating.

- [ ] **Make a Vivino account, rate 5 wines and request the export** (2026-12-26, issue #231). First, because the export can take a while.
  1. Sign up at https://www.vivino.com, then rate 5 wines with a short note each.
  2. On the website: profile icon → Settings → Account Management, near the bottom, and start the export. This path comes from other apps' guides, not from Vivino. If it isn't there, use https://www.vivino.com/contact and ask for a copy of your data; Vivino's policy allows about a month.
- [ ] **Make a CellarTracker account, add 5 tasting notes and export them** (2026-12-26, issue #231).
  1. Sign up at https://www.cellartracker.com, on a computer. Tasting notes there are public.
  2. Quick Links → Add Tasting Notes, for 5 wines, each with a date and a score.
  3. While signed in, open https://www.cellartracker.com/xlquery.asp?Format=csv&Table=Notes and save the file. Never add your password to that address.
- [ ] **Give Claude both files** (2026-12-26, issue #231). Attach them to the chat, as they came. Never commit them or attach them to an issue: the repo is public.
  Why: Claude checks the columns, scores, dates and accents against the importer and fixes what differs. Your own import on a phone comes after that.
