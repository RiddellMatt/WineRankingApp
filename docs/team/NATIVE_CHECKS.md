# Native checks queue

Things a browser can't prove, waiting for one batched native run (simulator, emulator or device). Rules: `claude-roles/company/OPERATING_MODEL.md`, "Native checks: batch them"; Decanti's budget: `CLAUDE.md`. QA and the UX tester add a line when a pull request leaves something native unverified. The CEO runs the batch and moves the lines to Done.

Format: `- [ ] <platform> · #<PR or issue> · <what to check> · if wrong: <what breaks for users> · added <date>`

Run a batch when any of these is true: before every TestFlight or Play build (always); 3 or 4 items are waiting, or the oldest is about a week old; a change touches how the app loads files or code, or its native plugins, and a failure would hit a core path for all users.

## Waiting

- [ ] Android · #333, #337 · the bundled OCR engine loads in the Android WebView (`https://localhost`) and both cores pass: run `android-emu-screens` · if wrong: the free basic scan fails for every free Android user, online or off · added 2026-12-19. Codemagic billing is on, so it can run (it counts toward the $50 monthly limit). First runs 2026-12-19 (about 14 Linux minutes, about $0.60): the emulator boots on `linux_x2` and the debug app installs and starts, but the OCR check hasn't produced a result yet. The app closed about 18 seconds after launch with no crash in logcat, and the check screen never logged. Cause found (build 6b25dedb58d1280c3dc5adde logcat): at launch `initAppIcon()` calls the app-icon plugin, whose Android `change()` always disables `.MainActivity`; on a fresh install that is a real component change, so Android force-finishes the running activity ("Force finishing ActivityRecord ... MainActivity", then PACKAGE_CHANGED) about 1 second before the OCR screen was due to open. It also explains the earlier "Activity class does not exist" on the deep-link launch. Fix (claude/android-emu-app-closes): screenshot builds skip the native icon call at launch; the app logs `DECANTI_SCREEN boot` and `DECANTI_SCREEN start=<screen>` before the check opens; the script saves a screenshot 10 s after launch, the activity state (`activity-light.txt`), the events buffer (`logcat-events-light.txt`) and prints the app's last 60 logcat lines when a PASS is missing. Needs one more `android-emu-screens` run; not a pass yet. Follow-up for normal builds: the same force-finish should hit a real Android user once, on the first launch after install (the icon change runs on every launch, but only the first one changes anything); not fixed here.
- [ ] iOS 15–16.3 (a phone or an old-runtime simulator) · #333 · an iPhone without WebAssembly SIMD picks the plain core and the basic scan works · if wrong: the basic scan fails on older iPhones · added 2026-12-19. The forced-plain check passed on current iOS only.

## Done

- [x] iOS · #333, #337 · the bundled engine loads in the iOS WKWebView from `capacitor://localhost`, and both the SIMD and plain cores read the sample label · Codemagic build 6b25c7577ddc7920492f2602, 7.1 min, 2026-12-18.
