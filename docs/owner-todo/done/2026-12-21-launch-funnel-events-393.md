### Launch funnel events (#393)

- [x] **On the next TestFlight build, make one new account right after signing out** (2026-12-21, updated 2026-12-26, #393). About 2 minutes; no purchase needed.
  1. In Decanti, go to More > Sign out. Don't close the app.
  2. Create an account by email with a new `testdecanti+<suffix>@gmail.com` address, such as `testdecanti+tf2@gmail.com`. It's tagged as a test user by itself, so it doesn't count toward the 500.
  3. Tell Claude the address. It checks that `signed_up` arrived with `app_env = release`.
  Why: on 2026-12-26 a sign-up made right after a sign-out had no release label and didn't count toward the 500-user target. #750 fixes it and needs one look on a phone.
  **Done 2026-12-29:** a sign-up right after a sign-out on build 131 arrived as `signed_up` with `app_env = release`.

**The trial purchase no longer blocks the release** (Matt, 2026-12-26). It is an accepted risk: Claude checks the first real trial instead, which may be Apple's reviewer (`trial_started` in PostHog, a row in `pro_trials`, and the webhook's log).
- Seen on TestFlight, 2026-12-26: `user_intent_set`, `paywall_viewed`, `checkout_started` with `trial = true`, and the 14-day trial on the button. A yearly Sandbox purchase without a trial reached the live webhook the same day and got 200.
- Tested without a phone: the real `revenuecat-webhook` code for a trial starting, being cancelled, converting and ending (`scripts/revenuecat-webhook.test.ts`). The live database accepted the same writes for a test account, then they were undone.
- Never seen: Apple and RevenueCat sending a real trial.

If a Mac is ever at hand, the full test is: connect the iPhone to a Mac with Xcode once, so Settings > Privacy & Security shows Developer Mode, and turn it on. Sign out under Settings > your name > Media & Purchases (TestFlight uses that login until you do). Sign in with the Sandbox tester under Settings > Developer > Sandbox Apple Account, buy Yearly, then sign back in under Media & Purchases. Typing the tester's login into the purchase pop-up instead failed with "iTunes account creation not allowed".
