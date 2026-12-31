### Website badges and icon (#515)

- [ ] **Before launch: accept Apple's App Store badge terms** (2026-12-23, issue #515). Wait for the Apple conversion to the company (step 9 of the accounts item): the agreement is with whoever holds the developer account.
  1. Read the guidelines and licence at https://developer.apple.com/app-store/marketing/guidelines/, signed in with the company's developer account.
  2. Tell Claude in chat "I accept Apple's App Store badge terms for the company", with the date. Claude then adds the step that downloads the official black badge when the site is built, checks it against a fixed hash, and shows you the result.
  Why: without the badge the build stops once the App Store switch is on, so the launch update of the site would not go out. The file is Apple's, so it is never saved in this public repo.
- [ ] **Before launch: accept Google Play's badge terms** (2026-12-23, issue #515).
  1. Read the guidelines at https://partnermarketinghub.withgoogle.com/brands/google-play/google-play/lockups-icons-badges/ and accept the terms shown when you download the badge.
  2. Tell Claude in chat "I accept Google Play's badge terms for the company", with the date, and whether the download needed a sign-in or a form. If it did, Claude stops and asks you how to supply the file.
  Why: the same as Apple's, for the Google Play switch.
- [ ] **Look for old image links outside the repo** (2026-12-23, issue #515; the website pull request merged the same day, so the old files are now gone). Claude has no connection that shows these.
  1. Supabase → Authentication → Emails: open each template's source and look for `favicon`, `/brand/` or `/icons/`. Done 2026-12-29 for "Confirm sign up" and "Reset password": none. The other templates are left.
  2. App Store Connect and Play Console: look for the same in the listing text.
  3. Tell Claude about any you find. None is the expected answer.
  Why: the pull request deletes old logo files from decantiwine.com, and an email still pointing at one would show a broken image.
- [ ] **After the website deploys: check the tab icon and the sign-in pages** (2026-12-23, issue #515).
  1. Open https://decantiwine.com in Safari and in Firefox, in light and in dark mode: the tab shows a wine glass. Browsers keep old icons, so use a private window if you see the old one. In Safari, also open https://decantiwine.com/privacy.html and choose File → Print: the preview is dark text on white with the logo.
  2. On an iPhone, ask for a password reset in the app and tap the link in the email: Decanti opens. Go back to the browser: the page it left is dark, with the Decanti logo and a red "Open Decanti" button. On Android, do that and also sign in with Google.
  3. Tell Claude what you saw. Claude ticks the two #515 lines in `docs/team/NATIVE_CHECKS.md`.
  Why: Claude can only test in Chromium. These pages are part of signing in, and a page without its style looks like a scam.
