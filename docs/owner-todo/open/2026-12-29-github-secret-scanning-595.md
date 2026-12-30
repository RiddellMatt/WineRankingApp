### GitHub secret scanning (#595)

- [ ] **Turn on GitHub's secret scanning and dependency alerts** (2026-12-29, issue #595). At a computer; about 3 minutes, free for a public repo.
  1. Open the `WineRankingApp` repo on GitHub, then Settings, then the code security page in the left menu ("Advanced Security" or "Code security").
  2. Turn on "Dependabot alerts". Leave "Dependabot security updates" off, or it opens pull requests by itself.
  3. Turn on secret scanning ("Secret Protection"), then "Push protection" under it.
  4. Tell Claude it's done. A session checks the settings and goes through any alert.
  Why: the repo is public, and all of these were still off on 2026-12-29. A key committed by mistake would be visible at once, and nothing would warn us.
