### Launch stops waiting for a silent store (#564 gap 3, PR #587)

Added 2026-12-24 by the day shift (10:10am ET; log on #457).

- [x] **Decide PR #587, after #585.** Merged by Matt 2026-12-24. When the store is slow or silent at launch, Profile, the quiz card and the ranking question stop waiting after 5 seconds. The limit never changes anyone's plan. It also stops a guest's "Guest" being saved over a real account's name. It is built on #585, so merge that one first. Read the gate's comment on the pull request for its label and what you'd be accepting. Why: on weak signal Profile sat on "Loading profile…" and Edit profile could save the email's first part over a real name.
- [ ] **Say whether a failed name load should get its own message.** After a failed profile read while online, Edit profile fades the name field and says nothing. The UX tester suggests "Couldn't load your name." with Try again. That is new wording, so it waits for you; it would be a small follow-up pull request.
