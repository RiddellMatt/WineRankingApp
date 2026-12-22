# Agent testers trial

A trial of [`pierridotite/mobile-agent-testers`](https://github.com/pierridotite/mobile-agent-testers) (MIT): a Claude agent taps through the real iOS app on a simulated iPhone and writes a bug report with screenshots. Approved by Matt on 2026-12-22 as a two-iPhone trial. Nothing here runs until Matt does the set-up below.

## Why

Our Codemagic simulator run only takes scripted screenshots. Several lines in `docs/team/NATIVE_CHECKS.md` need someone to tap through the app at a large text size in the real iOS web view. This trial finds out whether an agent can do that well enough to tick them.

## How it fits together

- The tool runs from **its own repo**, made from its template. It checks this repo out, builds it and runs the phones on GitHub's Mac runners. No workflow is added to this repo.
- This repo holds Decanti's side of it:
  - `scripts/agent-testers/build-ios.sh`: builds the app for the simulator, the same way as `ios-sim-screens` in `codemagic.yaml`.
  - `personas.json`: the two simulated iPhones (iPhone SE at a very large text size; iPhone 16 at the default).
  - `CHECKS.md`: what the agents should walk through.
- The build has **no Supabase keys**, so the app runs on the phone alone with a sample cellar. No test-account password, no real account, no purchases.

## Cost

- **GitHub runners:** free, because both repos are public. Keep the testers repo public: on a private repo Mac minutes count ten times.
- **Claude:** the tool's README measures a median of $0.27 a phone (90th percentile $0.48) on Sonnet, counted against the Claude plan. The set-up caps each phone at $1.
- **Codemagic:** none.

## What is public

Actions logs on a public repo are public. The tool encrypts the app build, build logs, reports and screenshots with a key that stays on Matt's Mac; public logs show counts and statuses. The Claude token is a GitHub secret in the testers repo.

## Set-up (Matt, about 10 minutes, on a Mac with `gh` signed in)

1. Make the testers repo and run its set-up. Read `setup.sh` first: it is someone else's script.
   ```bash
   gh repo create decanti-testers --public --template pierridotite/mobile-agent-testers --clone
   cd decanti-testers
   ./setup.sh
   ```
   When it asks, choose the Claude subscription token and paste the output of `claude setup-token`. It makes a key pair (private key in `~/.mobile-agent-testers/`), sets the `ARTIFACT_PASSPHRASE` and `CLAUDE_CODE_OAUTH_TOKEN` secrets, and pushes `results_public.pem`.
2. Cap the spend per phone:
   ```bash
   gh variable set MAX_BUDGET_USD --body 1
   ```
3. Add Decanti's two phones and checks to the testers repo. Either tell Claude the repo exists (it can attach `RiddellMatt/decanti-testers` and do this step), or by hand:
   - add the two entries from this folder's `personas.json` to the testers repo's `personas.json`;
   - replace the `## What to check` section of its `AGENT_BRIEF.md` with this folder's `CHECKS.md`;
   - commit and push.
4. Start the run:
   ```bash
   gh workflow run agent-testers.yml \
     -f source_repo=RiddellMatt/WineRankingApp -f ref=main \
     -f app_dir=. -f app_id=com.northline.decanti \
     -f ios_personas=decanti-large-text,decanti-default \
     -f android_personas=none \
     -f ios_build='bash scripts/agent-testers/build-ios.sh' \
     -f ios_app_path=build/sim/Build/Products/Debug-iphonesimulator/App.app \
     -f model=sonnet
   ```
   `ref=main` works once this pull request is merged; before that, use its branch name.
5. When it finishes (`gh run list --workflow agent-testers.yml`), fetch the reports and send the `runs/<run id>/` folder to Claude:
   ```bash
   bash scripts/collect.sh <run id>
   ```

## Not yet confirmed

These come from the tool's docs, not from a run. The first run settles them.

- `android_personas=none` turns Android off. The docs show `none` only as the default for web; if the run rejects it, tell Claude.
- A custom `ios_build` runs from the root of the checked-out app.
- The build script has run only as far as the web bundle (on Linux). The Xcode step is copied from the Codemagic workflow, which passes.
- The simulator has no iPhone SE on some runner images; the tool then picks another iPhone and prints which one.

## What this run can and can't reach

| Queue line | In this run? |
| --- | --- |
| #406, #414, #419 (share sheet, after-save buttons, Shop age check, wine details, badge tiers at large text) | Yes |
| #381 (ranking-preference dialog at large text) | No: the sample cellar answers that question. A second run with `ios_build='DECANTI_TESTERS_MODE=guest bash scripts/agent-testers/build-ios.sh'` starts from a true first launch and can reach it. |
| #388, #327 (menu-scan results) | No: needs a scan |
| #416 (Pro sheet) | No: needs store prices |
| Offline, photo picker, purchases, TestFlight analytics | No: a real phone |

## Deciding whether to keep it

Two runs at most. Keep it if the reports let us tick the #406, #414, #419 line, or find one real problem Chromium missed, with fewer than half the findings being noise. The tool's own README says findings can be wrong, so each one is checked against the screenshots before it becomes an issue or a tick. Otherwise delete this folder, the script and the testers repo.
