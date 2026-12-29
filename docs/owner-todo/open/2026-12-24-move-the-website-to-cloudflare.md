### Make the repo private

- [ ] **Make the repo private** (2026-12-24, from [claude-roles #3](https://github.com/RiddellMatt/claude-roles/issues/3)). Do it with Claude just before Decanti's release, not sooner (Matt, 2026-12-26): it costs money each month, and matters more once real customers' data is in the app.
  - GitHub's test runs are free only while the repo is public. Private repos get machines half the size, so each run costs more. At the pace of the week of 2026-12-22, the regular checks come to roughly $80 to $145 a month; at a quarter of that pace, $10 to $30 (estimates, 2026-12-29; they replace the earlier $40).
  - The full harness on GitHub (PR #906) turns itself off when the repo goes private, and sessions run it themselves again. To keep it on, set the repository variable `HARNESS_ON_GITHUB` to `on`: about $90 a month more at that pace, about $20 at a quarter of it.
  - It needs a card on GitHub, and a $50 monthly budget there as a cap. Without a card, or once the budget is used up, the runs stop, and so do website updates.
  - Codemagic and Claude's GitHub app need to keep their access.
  Why: anyone can read the database layout and server functions while it's public.
