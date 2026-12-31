### iPhone: on any TestFlight build from #292 on

- [x] **Gamification** (2026-12-11, PRs #272, #273, #276), signed in:
  1. Profile, then Badges, then "How badge tiers work": five tiers and the goals.
  2. Passport: the December "Bubbles" challenge shows progress without a Join button.
  3. Log two wines for the same night, answer "Which did you like more?", and check the XP toast after saving.
  **Done 2026-12-30** (Matt, build 131).
- [x] **Taste quiz** (2026-12-11, taste quiz PR): Settings, then Taste quiz. Answer White, Dry, Zesty, Sweet and milky coffee; the result should read as dry whites with dry white grapes. An account that took the old quiz shouldn't show "sweet" unless it picked Sweet. **Done 2026-12-30:** Matt finished the quiz on build 131 with other answers (reds and whites, dry), and it saved as dry. The sweet and milky coffee case is held by `scripts/taste-quiz.test.ts`, which passes; the quiz's code is the same in build 131.
- [ ] **Cellar and White theme** (2026-12-12, cellar fixes PRs #289–#292), in the White theme:
  1. Scroll the cellar: no dark shade under the status bar.
  2. Open a wine: Edit, Share and Delete have a clear gap above the tab bar; same for Add to cellar and the Pro sheet's button.
  3. Drag the filter chips up and down: the row only scrolls sideways.
  4. Signed in, tap a wine's heart: no points toast.
  5. Phone in dark mode, app on White, force-quit and reopen: light glass tab bar, terracotta selected tab, no black band. Check with Reduce Transparency on and off.
  **So far 2026-12-30** (Matt, build 131): 1, 3, 4, 5 and the wine details' buttons are right. Seen once: the details sheet too high after fast scrolling (#1044). With Reduce Transparency on, 5 is right too. Left: the gap under Add to cellar and the Pro sheet's button.
- [ ] **Server-side checks (any build)** (2026-12-12, launch checks and security audit PRs; Claude checked 1, 3 and part of 5 on 2026-12-19):
  1. ~~Enter a wrong Pro code six times~~ Passed 2026-12-19 on `redeem-pro` v31, signed in as the free test account (the Pro one's password wasn't in that session): tries 1–5 said "That code is not valid.", try 6 "Too many tries. Try again tomorrow." (429). On a phone, check only that the app shows those messages.
  2. With a friend account, unlock a badge: the friend gets "… earned 🍷 First Pour" in the feed and as a push. Then check your profile, friends list and avatar upload still load.
  3. ~~Guest sign-in~~ Passed: two guests signed in on 2026-12-16 and 2026-12-17 (anonymous users in `auth.users`).
  4. ~~Share a wine and open the link in a private browser window~~ Replaced by the #516 lines in `docs/team/NATIVE_CHECKS.md`: the link showed raw HTML.
  5. Password reset email: tap Forgot password? with your email. An email from Decanti should arrive (check spam the first time) with a 6-digit code. Server side passed 2026-12-19: a reset for the free test account went out through SMTP with no error (`recovery_sent_at` set). **Done 2026-12-30** (Matt, build 131): the email arrived and the code set a new password.
