### Taste quiz: "What brings you to Decanti?"

- [ ] **Check the new first quiz question on a TestFlight build** (2026-12-15, user-intent question, PR #311)
  1. On a build from after PR #311: Settings → Taste quiz. The first screen should ask "What brings you to Decanti?" with four answers, and one tap should move on to "What do you usually reach for?" (2 of 11).
  2. In PostHog → People, find your Supabase user id: the person should have `user_intent` set to the answer you tapped, and there should be a `user_intent_set` event.
  3. Once real users arrive, ask Claude to add the "Retention by kind of user" chart (`docs/ANALYTICS.md`, dashboard 15) to the launch dashboard.
  Why: the answer only reaches PostHog from the real app, and the retention split is the reason the question exists.
