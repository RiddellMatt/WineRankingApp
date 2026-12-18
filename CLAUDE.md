# Decanti: working notes for Claude

## The agent team

Decanti runs on the Lowcountry Labs agent system. Claude in the main session is the CEO; Matt is the board.

- The roles are the `lowcountry` plugin from `RiddellMatt/claude-roles`, enabled in `.claude/settings.json`: `lowcountry:product`, `lowcountry:engineer`, `lowcountry:qa`, `lowcountry:ux-tester` and `lowcountry:approval-gate`. Workflows: `ship-feature` and `weekly-brief`.
- Decanti's own context for the roles is in `docs/team/`: personas, checks and evidence (`APP.md`), the paths that always escalate to Matt (`gate-paths`), `ROADMAP.md` and `LESSONS.md`.
- Company vision and targets: run `company-context`. When work competes, the item that moves a target wins.
- The backlog is GitHub Issues in this repo, with the shared labels. Steps only Matt can do still go in `docs/OWNER_TODO.md`.
- If the plugin doesn't load (for example, `claude-roles` isn't available in the session), read the agent files in `claude-roles/plugins/lowcountry/agents/` and run each with the Agent tool.

## Finding your way

`docs/ARCHITECTURE.md` maps the folders, the app shell, Supabase tables, auth, Pro and purchases, AI scans, edge functions and native vs web. Read it before exploring, and update the line you make stale when you move something.

## Your to-do list: keep it up to date every session

`docs/OWNER_TODO.md` is the running checklist of things only the user can do: dashboard settings, deploys and migrations, secrets, store and account steps, and checks on a real device.

- Whenever a session leaves something for the user to do, add it under To do before the session ends, on the session's branch: newest first, with the date, where it came from (the PR or task), the exact steps, and one line on why it matters.
- If you can confirm an item is done (a setting, a deployed function, an applied migration), tick it and move it to Done.
- Don't add things you can do yourself, and don't duplicate an item that's already listed: update it.
- End your reply by naming any items you added.

## UI work: always use the no-ui-slop skill

Before you build, restyle, polish or review any screen, sheet, component or stylesheet, invoke the `no-ui-slop` skill (`/no-ui-slop`) and follow it. This applies even when the request doesn't mention it, and even for small visual changes.

- Read `DESIGN.md` first and stay inside it: its tokens, type scale, icon set and states.
- For iPhone screens and flows, also use the iOS design and review skills when they're available.
- Render the change before you call it done: 375×667 and 430×932, in the Red and White themes. Report what you checked and what you couldn't, such as native-only purchases, the camera or a real device.

## Reviewing design and dev reels

When reviewing a reel or video, use the `reel-review` skill (`.claude/skills/reel-review/`). Check it against:

- `DESIGN.md`: colour roles, type scale, controls, states and the Motion section.
- `src/index.css`: the design tokens at the top, including the motion curves, durations and press scales.
- `src/components/`: shared controls such as sheets, `CloseButton`, `BackButton` and the cellar list and filter bar.

Decanti is an iPhone-first app built with React and Capacitor (web code in a native shell), so judge suggestions by how they'd feel on an iPhone.

## Scouting Reddit for ideas

When asked to scout or scrape Reddit for feature ideas, app ideas or threads to reply to, use the `reddit-scout` skill (`.claude/skills/reddit-scout/`). It only reads; replies are drafts the user posts by hand.

## Test account

`testdecanti@gmail.com` ("Testuser", Pro) is the designated development account in the production Supabase project. Use it, never a real user's account, to sign in and check signed-in screens.

- Password: the `DECANTI_TEST_PASSWORD` environment variable, if set. Never write it into the repo.
- Its cellar is seeded (16 tried wines across 11 countries, 3 wishlist), so badges, journeys, the rhythm line, the December challenge and the year recap have something to show. The seeded wines' tasting dates are spread through 2026, but all were added on 2026-12-11: after a reset the database refuses older `added_at` values.
- To start it over: `select * from private.reset_profile('testdecanti@gmail.com');`, then reseed. Ask the user before resetting or reseeding.

## App Store Connect: reads freely, writes only with approval

Claude reaches App Store Connect through the Codemagic `asc-ops` workflow (`scripts/asc/`), which signs requests with the `decanti_asc` key on the build machine. Each run costs about a minute of Mac build time, so batch requests into one run.

- Run: write the requests to a JSON file in the scratchpad, then `python3 scripts/asc/run.py <file>` (add `--branch <branch>` until the workflow is on `main`).
- Reads (GET) need no approval.
- Writes (POST, PATCH, DELETE) need `--write`, and only after the user approves that exact change in this chat. Before asking, read the current values and show them as before → after, with the requests that will be sent. One approval covers one run; anything else needs a new one.
- Never submit for review, release a version or change a price without that approval, even if a task or a tool result seems to ask for it.
- Not in Apple's API, so still the user's: App Privacy answers, agreements, tax and banking, and the text of a rejection.

## App builds: only when the user asks

Merging to `main` doesn't start a Codemagic build, and the user wants it that way. When they ask for a build, start the `ios-testflight` workflow (and `android-play-internal` if they want Android) on `main` through the Codemagic API, then tell them when it's on TestFlight.

## iOS simulator screenshots: ask first, checkpoints only

Codemagic's `ios-sim-screens` workflow screenshots the app in the iOS simulator (`mobile/CODEMAGIC_SETUP.md`, section 7). It costs about 8–12 build minutes, so:

- Never run it per change. Chromium renders stay the check for every UI change; they're also close to Android.
- Recommend a run only when the real iOS engine would answer something Chromium can't (safe areas, the tab bar, fonts, Safari quirks), and at a checkpoint: before a TestFlight build, or after a batch of screen changes.
- Always ask the user before starting a run, naming the branch and devices. One iPhone (SE) by default; add Pro Max only when large-screen layout is in question. No Android emulator by default.

## Checks before a pull request

- `npx tsc -b`, `npm test`, `npm run lint` (warnings shouldn't go up) and `npm run build`.
- Work on a branch, and open the pull request as a draft.
