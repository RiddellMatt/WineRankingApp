### Vivino and CellarTracker exports for the importer test (#231)

Release blocker: until 2026-12-26 the import had only been tested with made-up files. Give Claude the files by attaching them to the chat, as they came. Never commit them or attach them to an issue: the repo is public.

- [ ] **Attach the Vivino export when it arrives** (2026-12-26, issue #231). Matt rated 3 wines and started the export on 2026-12-26. Attach the zip without unzipping it. If nothing has come in a few days, ask through https://www.vivino.com/contact.
  Why: Vivino doesn't document its columns, so only a real file shows whether the import reads them.
- [ ] **Attach one CellarTracker file that has an accented wine** (2026-12-26, issue #231). About 3 minutes, at a computer.
  1. On cellartracker.com: Quick Links → Add Tasting Notes, for a Rosé or a Château you've had, with a score.
  2. While signed in, open https://www.cellartracker.com/xlquery.asp?Format=csv&Table=Notes and save the file. Never add your password to that address.
  3. Attach the saved file itself, not its text. Don't open it in Excel or Numbers first.
  Why: accents can break in the file's own encoding, and pasted text can't show that.
