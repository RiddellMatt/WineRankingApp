### Google's ad consent messages (#558)

- [x] **Tell Claude which privacy messages are published in AdMob** (2026-12-23, issue #558). About 5 minutes, on a phone or computer.
  1. Open https://admob.google.com and choose **Privacy & messaging**.
  2. Look at **European regulations** and at **US states**. For each, note whether a message is published, and for which Decanti app (iPhone, Android).
  3. Open **Apps** → Decanti (iPhone, then Android) → **Ad units** → the banner, and note whether **Automatic refresh** is on. Don't change it.
  4. Send Claude both answers, or screenshots. Don't publish anything new yet: the build with #558 should be out first.
  Why: if a European message is live, the shipped app is missing the link Google requires for changing or withdrawing consent. If none is live, European users get no consent form and the new row never shows. Refresh decides whether Google keeps requesting ads by itself while a banner is up, which matters when someone's refusal arrives late.
  **Done 2026-12-29:** a European message is published for the iPhone and Android apps, now with "Do not consent" beside "Consent". No US states message. Banner automatic refresh is "Google optimized". What follows from this is in "Ads before launch".
