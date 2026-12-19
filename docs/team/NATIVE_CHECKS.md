# Native checks queue

Things a browser can't prove, waiting for one batched native run (simulator, emulator or device). Rules: `claude-roles/company/OPERATING_MODEL.md`, "Native checks: batch them"; Decanti's budget: `CLAUDE.md`. QA and the UX tester add a line when a pull request leaves something native unverified. The CEO runs the batch and moves the lines to Done.

Format: `- [ ] <platform> · #<PR or issue> · <what to check> · if wrong: <what breaks for users> · added <date>`

Run a batch when any of these is true: before every TestFlight or Play build (always); 3 or 4 items are waiting, or the oldest is about a week old; a change touches how the app loads files or code, or its native plugins, and a failure would hit a core path for all users.

## Waiting

- [ ] Android · #333, #337, #344 · the bundled OCR engine loads in the Android WebView (`https://localhost`) and both cores pass: run `android-emu-screens` · if wrong: the free basic scan fails for every free Android user, online or off · added 2026-12-19. **Result (build 6b25e7fe, 2026-12-19, 4.0 min, branch `claude/android-ocr-data-404`): both cores PASS on the Android emulator** (SIMD 7,989 ms, plain 2,172 ms, each reading the full sample label). It took three real fixes to get there: the debug build (CI keystore), the app closing at startup after the icon change (#342), and the language data renamed because the Android build tool unzips `.gz` assets (#344). The script then wrongly reported a failure (it counted each result twice, and `fetch` didn't read zipped artifacts); fixed in the PR that adds `scripts/native-checks.test.ts`. Tick this once #342, #344 and that fix are merged and a clean run reports PASS; the next Android batch (before a release) does that. Still to re-check in the next iOS batch: the renamed data file.
- [ ] Android · #343 · a fresh install stays open on first launch (the Android OCR check opens and passes without the screenshot-mode icon guard) and changing the icon in Settings still works (Red shows the burgundy launcher icon, White brings the default back; the app may close once on a switch, as before) · if wrong: every new Android user sees the app close once after install · added 2026-12-19. **First part verified** (Codemagic build 6b2684b2, 2026-12-19, 2.3 min, branch `claude/343-android-icon-first-launch`): the app stayed open, both OCR cores passed, the icon query ran (`getName`, 4 calls) with no `change` call on a fresh install, no force-finish, no `AppIcon.then()` error. **Still open:** the Settings switch (Red then White) needs a manual tap on an Android phone or emulator session; see `docs/OWNER_TODO.md`.
- [ ] iOS 15–16.3 (a phone or an old-runtime simulator) · #333 · an iPhone without WebAssembly SIMD picks the plain core and the basic scan works · if wrong: the basic scan fails on older iPhones · added 2026-12-19. The forced-plain check passed on current iOS only.

## Done

- [x] iOS · #333, #337 · the bundled engine loads in the iOS WKWebView from `capacitor://localhost`, and both the SIMD and plain cores read the sample label · Codemagic build 6b25c7577ddc7920492f2602, 7.1 min, 2026-12-18.
