### Vivino export for the importer test (#231)

Release blocker: the import has never been tested with a real Vivino file. CellarTracker's is done.

- [x] **Attach the Vivino export when it arrives** (2026-12-26, issue #231). Matt rated 3 wines and started the export on 2026-12-26.
  1. Attach the zip to the chat without unzipping it. Never commit it or attach it to an issue: the repo is public.
  2. If nothing has come in a few days, ask through https://www.vivino.com/contact.
  Why: Vivino doesn't document its columns, so only a real file shows whether the import reads them.
  **Done 2026-12-29:** Matt sent the zip. The app's own import code reads it: 3 wines with the right ratings, and nothing added the second time.
