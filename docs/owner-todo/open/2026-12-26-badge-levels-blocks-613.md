### Badge levels and blocks (#613)

Added 2026-12-26 by the night shift (issue #613). One database rule changes, so that a block covers badge levels too. No app build is needed.

- [ ] **Reply "apply the badge levels migration", and stay in the chat** (2026-12-26, #613). About 5 minutes. Claude applies `20270103_badge_levels_follow_blocks.sql`, then runs the read-only check written at the top of that file: 1 row, all true. If anything else comes back, Claude runs the undo at the end of the file and tells you. Claude then updates pages 2, 4 and 5 in `docs/security/` to say it is live. Why: a block should do what people expect before strangers can sign up, and the repo is public, so apply it soon.
