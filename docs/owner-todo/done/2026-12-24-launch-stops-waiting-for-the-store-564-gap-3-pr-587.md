### Launch stops waiting for a silent store (#564 gap 3, PR #587)

Added 2026-12-24 by the day shift (10:10am ET; log on #457).

- [x] **Say whether a failed name load should get its own message.** After a failed profile read while online, Edit profile fades the name field and says nothing. The UX tester suggests "Couldn't load your name." with Try again. That is new wording, so it waits for you; it would be a small follow-up pull request. Answered by Matt in chat, 2026-12-25: yes, with that wording (#643).
