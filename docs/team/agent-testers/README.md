# Agent testers trial

A trial of [`pierridotite/mobile-agent-testers`](https://github.com/pierridotite/mobile-agent-testers) (MIT): a Claude agent taps through the real iOS app on a simulated iPhone and writes a bug report with screenshots. Approved by Matt on 2026-12-22 as a two-iPhone trial. Nothing here runs until Matt does the set-up below.

## Why

Our Codemagic simulator run only takes scripted screenshots. Several lines in `docs/team/NATIVE_CHECKS.md` need someone to tap through the app at a large text size in the real iOS web view. This trial finds out whether an agent can do that well enough to tick them.

## How it fits together

- The tool runs from **its own repo**, made from its template. It checks this repo out, builds it and runs the phones on GitHub's Mac runners. No workflow is added to this repo.
- This repo holds Decanti's side of it:
  - `scripts/agent-testers/build-ios.sh`: builds the app for the simulator, the same way as `ios-sim-screens` in `codemagic.yaml`. The tool's build job installs Node 20 and our Capacitor CLI needs 22, so the script switches to the Node 22 in the runner's tool cache. If it finds none, it stops before installing anything and says so in the build log ("If the build fails", below).
  - `personas.json`: the two simulated iPhones (iPhone SE at a very large text size; iPhone 16 at the default).
  - `CHECKS.md`: what the agents should walk through.
- The build has **no Supabase or PostHog keys**, so the app runs on the phone alone with a sample cellar. No test-account password, no real account, no purchases, no analytics. The script also refuses to run next to a `.env` file that Vite would read, such as `.env.local` on your Mac.

## Cost

- **GitHub runners:** free, because both repos are public. Keep the testers repo public: on a private repo Mac minutes count ten times.
- **Claude:** the tool's README measures a median of $0.27 a phone (90th percentile $0.48) on Sonnet, counted against the Claude plan. The set-up caps each phone at $2 (Matt, 2026-12-22): a phone that hits its cap stops before it writes its report. Our checks allow up to 60 actions, twice the tool's usual 30, so expect more than that median.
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
   gh variable set MAX_BUDGET_USD --body 2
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

## If the build fails

`collect.sh` fetches the testers' reports only. The reason for a failed build is in the encrypted build log:

```bash
gh run download <run id> -n build-log-ios -D buildlog
pass=$(openssl pkeyutl -decrypt -inkey ~/.mobile-agent-testers/RiddellMatt_decanti-testers.pem \
  -pkeyopt rsa_padding_mode:oaep -in buildlog/build-log-ios.key.bin)
printf '%s\n' "$pass" | openssl enc -d -aes-256-cbc -pbkdf2 -in buildlog/build-log-ios.tgz.enc -pass stdin | tar xz -C buildlog
tail -40 buildlog/results/build-ios.log
```

## Not yet confirmed

No run has happened yet.

- The build script has run only with a stand-in for `xcodebuild` (on Linux). The Xcode step is copied from the Codemagic workflow, which passes.
- The Node 22 switch relies on GitHub's `macos-15` image, whose published list had Node 22 in the tool cache on 2026-12-22.
- The same list had the iPhone SE. If an image lacks it, the tool picks another iPhone and prints which one.

## What this run can and can't reach

| Queue line | In this run? |
| --- | --- |
| #406, #414, #419 (share sheet, after-save buttons, Shop age check, wine details, badge tiers, the quiz's grape question, all at large text) | Yes |
| #381 (ranking-preference dialog at large text) | No: the sample cellar answers that question. It needs the second run below. |
| #388, #327 (menu-scan results) | No: needs a scan |
| #416 (Pro sheet) | No: needs store prices |
| Offline, photo picker, purchases, TestFlight analytics | No: a real phone |

## Second run: the ranking dialog (#381)

This run uses a `guest` build, which starts with nothing saved. It does not show the welcome or sign-in screen (that needs Supabase): it opens on an empty cellar with an example wine and a taste quiz card. It needs its own brief, because the first run's checks expect a sample cellar and add only one wine, and the dialog shows only after the third rated wine.

In the testers repo, copy `AGENT_BRIEF.md` to `briefs/decanti-guest.md`, replace its `## What to check` section with the text below, then commit and push:

```markdown
## What to check in Decanti

This build runs on the phone alone and starts with nothing saved: an empty cellar with an example wine. Ignore the part of your goal about wines already saved. Use up to 60 actions, not 30.

1. On the cellar, tap "Not now" on the taste quiz card. Do not take the quiz: it asks the ranking question itself, and the dialog then never shows.
2. Add three wines. For each: Add, "Type it in", give a name, tap the type "Red", drag the rating above zero, "Add to cellar", then "Done" on the screen that follows.
3. After the third, a dialog headed "Personalize your rankings" opens. Screenshot it before touching it: is at least one choice shown in full and not covered by the fade at the bottom?
4. Scroll inside the dialog to the last choice: does the fade go once it is in view, and can "Not now" be read and tapped at every point?

For each problem say: what you did, what you expected, what happened, and the screenshot number. If the dialog did not open, say so instead of guessing.
```

Then start it with one phone:

```bash
gh workflow run agent-testers.yml \
  -f source_repo=RiddellMatt/WineRankingApp -f ref=main \
  -f app_dir=. -f app_id=com.northline.decanti \
  -f ios_personas=decanti-large-text \
  -f android_personas=none \
  -f ios_build='DECANTI_TESTERS_MODE=guest bash scripts/agent-testers/build-ios.sh' \
  -f ios_app_path=build/sim/Build/Products/Debug-iphonesimulator/App.app \
  -f brief=briefs/decanti-guest.md \
  -f model=sonnet
```

## Deciding whether to keep it

Two runs at most. Keep it if the reports let us tick the #406, #414, #419 line, or find one real problem Chromium missed, with fewer than half the findings being noise. The tool's own README says findings can be wrong, so each one is checked against the screenshots before it becomes an issue or a tick. Otherwise delete this folder, the script and the testers repo.
