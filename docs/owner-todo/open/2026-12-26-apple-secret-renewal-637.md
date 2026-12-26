### Apple sign-in secret for Android and web (#637)

- [ ] **By 2027-05-26: renew the Apple sign-in secret** (2026-12-26, issue #637). About 10 minutes, at a computer. The current one was made on 2026-12-26 and stops working around 2027-06-24.
  1. Follow `mobile/APPLE_SIGN_IN.md`, section 2A: generate a new secret from the same `.p8` file in Chrome or Firefox, paste it into Supabase, and test it. Keep that `.p8` file somewhere safe until then.
  2. Tell Claude the new "Valid until" date.
  Why: when it expires, Continue with Apple stops working on Android and in the browser, with nothing to warn us. The iPhone app's own Apple sign-in isn't affected.
