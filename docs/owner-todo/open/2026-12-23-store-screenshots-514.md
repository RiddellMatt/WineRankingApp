### Store screenshots (#514)

- [ ] **Look at the 16 finished store images and compare them with your iPhone** (2026-12-23, issue #514).
  Checked by Claude on 2026-12-26: rebuilt from that day's `main`, all 16 images show no visible change, and none says "8 wines". Only the comparison with a real iPhone is left.
  1. Open the images in the pull request, folder `docs/store/screenshots/` (or ask Claude for the contact sheet).
  2. On your iPhone, open the same five screens: a wine list scan, Cellar, Social, a wine's details, and your profile's passport. Look for a line that wraps very differently and for how the flags and the three reaction emoji look. The tab bar, status bar and ads are missing in the pictures on purpose.
  3. Reply in chat: fine, or what to change. Also say whether Google Play Console has a Decanti listing yet.
  4. After the rebuild on the release commit, drag them into App Store Connect (Decanti → version 1.0 → Previews and Screenshots), both iPhone sizes, in this order: cellar, menu scan, wine, passport, friends. You left the order and upload method to the Growth agent on 2026-12-24.
  Why: version 1.0 can't be submitted without a screenshot set, and the pictures come from a browser, and only a phone shows Apple's own fonts for flags and emoji.
