### Consent and tracking prompts with real ads (#495)

- [ ] **Check the consent and tracking prompts once Google approves the AdMob account** (2026-12-23, issue #495, item 1).
  1. ~~Read `VITE_ADMOB_TEST_MODE` in Codemagic.~~ Done 2026-12-24: you read `false`, so builds use real ads.
  2. `false` means real ads. Missing, or anything else, means Google's test ads, which skip both the consent form and Apple's tracking prompt. (From #558 on, test-ad builds ask both too.)
  3. **On hold, 2026-12-29:** AdMob says the account is still being verified, and both apps say "Requires review". Until it is approved, a missing ad or consent form proves nothing. Tell Claude when AdMob or an email says it is approved.
  4. On a build with real ads, delete Decanti, install it again and open it on a free account: the tracking prompt should appear once, then the banner. Don't tap the ads, because they are live.
  Why: this is the only way to see that people are still asked, and that ads still load, after the change to how ads stop.
