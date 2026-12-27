### Badge levels and blocks (#613)

Added 2026-12-26 by the night shift (issue #613). One database rule changes, so that a block covers badge levels too. No app build is needed.

- [x] **Apply the badge levels migration** (2026-12-26, #613, PR #772). Done 2026-12-27 with Matt's OK in chat ("I approve all of these."): `20270103_badge_levels_follow_blocks.sql` is live, and the read-only check gave 1 row, all true. Pages 2, 4 and 5 in `docs/security/` say so.
