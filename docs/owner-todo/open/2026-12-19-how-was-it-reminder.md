### "How was it?" reminder

- [ ] **Check the "How was it?" reminder on your iPhone** (2026-12-19, updated 2026-12-26, issue #348)
  1. On a build with this fix, scan a menu and save one wine to Want to try. The app should ask once to send notifications; allow it.
  2. To see it without waiting a day: in Settings → Notifications on the phone, Decanti should be listed with notifications allowed. The reminder arrives at 10:00 the next morning ("How was it?"); tapping it should open that wine's log-and-rate form.
  Why: the reminder had never worked on a phone (the code failed silently before scheduling), so this is its first check on a real one. In the simulator, iOS now asks once, sets the reminder for the next 10:00 and cancels it when the wine is removed, so only its arrival and the tap are left.
