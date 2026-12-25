### Google Play Data safety form and install sources (#538)

- [ ] **When you fill in or next edit the Play Console's Data safety form, check it against the install-source change** (2026-12-25, the gate on PR #629). Only matters once #629 is merged and before the Play release.
  1. On Android the app reads the Play install referrer (which ad or link led to the install) and sends it to PostHog with the account identifier.
  2. In Play Console → App content → Data safety, see whether that needs an answer under "App activity" or "Device or other IDs", used for analytics. If you're unsure, ask Claude in chat for the planned answers; no report has checked this form yet.
  Why: Google compares the form with what the app sends, the same way Apple does with App Privacy.
