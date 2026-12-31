### iPhone: on a build from after PR #302

The build started 2026-12-12 at 21:37 UTC is from #301, so these need the next build: ask Claude to start one. The server side is already live (2026-12-12): the phase 2 migrations are applied, `register-push-token`, `send-dinner-nudges` and `top-list` are deployed, and the `dinner-nudges` cron job runs hourly on Fridays and Saturdays UTC.

- [ ] **Phase 2 features** (2026-12-12, PR #302; plan in `docs/DEVELOPMENT_PLAN.md`):
  1. **How was it?** Scan a wine list and save a wine to Want to try. Allow notifications if asked. The next morning at 10 a "How was it?" notification should arrive; tapping it opens the form to log and rate that wine. To test sooner, set the phone's clock forward a day.
  2. **Friday dinner reminder:** More, then Push notifications: turn on "Friday dinner reminder" and save. On Friday at 6pm local time a push should arrive; tapping it opens the Add tab.
  3. **Siri:** say "Hey Siri, scan a wine list in Decanti", or find "Scan Wine List" in the Shortcuts app. Decanti should open on the Add tab.
  4. **Swipe-back:** on a settings page, drag from the left edge slowly: the page follows your finger. Let go early and it springs back; go past about a third, or flick, and it goes back.
  5. **Wine details (iOS 18+):** tap a wine: its card should grow into the details sheet. Closing still slides the sheet down.
  6. **Pick 3 wines:** on a fresh account with an empty cellar, tap "Pick 3 wines you've loved", pick three, score them and add them.
  7. **Share my top 10:** under the tried list, tap "Share my top …" and open the link on another phone: a page with the list and download buttons.
  8. On an iPhone SE, the cellar should show the first two wines without scrolling.
  **Done 2026-12-30** (build 131, iPhone, Matt): 4, 5, 6 and 7 work. 3 works from the Shortcuts app but not by voice (#1040). The shared link in 7 works but shows a server address (#1039). Left: 1, 2 and 8.
  Why: notifications, Siri, gestures and the card animation only run on a real phone. The Friday push is off unless someone turns it on, because Apple treats it as a promotion.
