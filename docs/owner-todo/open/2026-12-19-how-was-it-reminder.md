### "How was it?" reminder

- [ ] **Check the "How was it?" reminder on your iPhone** (2026-12-19, issue #348)
  1. On a build with this fix, scan a menu and save one wine to Want to try. The app should ask once to send notifications; allow it.
  2. To see it without waiting a day: in Settings → Notifications on the phone, Decanti should be listed with notifications allowed. The reminder arrives at 10:00 the next morning ("How was it?"); tapping it should open that wine's log-and-rate form.
  3. Save a second wine, then remove it from Want to try before 10:00: no reminder should come for it.
  Why: the reminder had never worked on a phone (the code failed silently before scheduling), so this is its first real check.
