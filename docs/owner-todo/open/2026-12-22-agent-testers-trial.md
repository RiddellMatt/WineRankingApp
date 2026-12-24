### Agent testers trial

- [ ] **Set up the testers repo and start the first run** (2026-12-22, the agent-testers pull request). About 10 minutes on your Mac; the exact commands are in `docs/team/agent-testers/README.md`, "Set-up".
  1. Make `decanti-testers` from the tool's template and run its `setup.sh` (read it first), giving it a token from `claude setup-token`.
  2. Set the spend cap per phone to $2, your call on 2026-12-22: `gh variable set MAX_BUDGET_USD --body 2`. That is up to $4 for a two-phone run. A phone that hits its cap stops before it writes its report, which is why $1 was too tight for 60 actions.
  3. Tell Claude the repo exists, so it can add Decanti's two phones and checks to it.
  4. Start the run with the `gh workflow run` command, then run `scripts/collect.sh <run id>` and send Claude the `runs/<run id>/` folder.
  Why: Claude can't create the repo, add its secrets or read the encrypted reports, and the run is what shows whether simulated iPhones can clear the large-text lines in the native checks queue.
