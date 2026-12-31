### Old image links in emails (#515)

- [x] **Look for old image links outside the repo** (2026-12-23, issue #515; the website pull request merged the same day, so the old files are now gone). Claude has no connection that shows these.
  1. Supabase → Authentication → Emails: open each template's source and look for `favicon`, `/brand/` or `/icons/`. Done 2026-12-29 for "Confirm sign up" and "Reset password": none. The other templates are left.
  2. App Store Connect and Play Console: look for the same in the listing text.
  3. Tell Claude about any you find. None is the expected answer.
  Why: the pull request deletes old logo files from decantiwine.com, and an email still pointing at one would show a broken image.
  **Done 2026-12-30:** all six email templates checked (Matt's screenshots): the last four are plain text with no images. The store listing text cannot show images, and Google Play has no public listing yet (its store address answers "not found").
