### Turn off Cloudflare's visitor stats, then make the repo private

- [ ] **Turn off Web Analytics for decantiwine.com in Cloudflare** (2026-12-26, from the website move, #736). About 2 minutes. Find decantiwine.com under Web Analytics, open its settings and disable it. Tell Claude, who checks that the script is gone.
  Why: Cloudflare switched it on by itself. It adds a measuring script to every page, the sign-in page included, and the privacy policy doesn't mention it.
- [ ] **Make the repo private** (2026-12-24, from [claude-roles #3](https://github.com/RiddellMatt/claude-roles/issues/3)). Go through it with Claude, not before the test runs are trimmed or paid for.
  - GitHub's test runs are free only while the repo is public. The week of 2026-12-19 used roughly 2,300 minutes; a private repo on the free plan gets about 2,000 a month, then about $0.006 a minute. With no card on file the runs stop, and so do website updates.
  - Codemagic and Claude's GitHub app need to keep their access.
  Why: anyone can read the database layout and server functions while it's public.
