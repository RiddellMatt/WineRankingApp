### Night shift, 2026-12-24 (log on #457)

Added 2026-12-24 by the night shift. Three pull requests and one spec are waiting; nothing was merged, built for TestFlight, deployed or migrated.

- [ ] **Decide PR #577 (#557, `gate:board`).** A grape counts only for its own type on saved wines too, so a saved wine's likely score can change after the update with no notice. Recommended: yes. Why: the menu card and the saved wine disagreed for the same bottle.
- [ ] **Look at PR #578 (#542 part A).** A full free cellar with an unsent change still shows a wine at large text. It restyles the free-limit banner on short screens, which is why it comes to you. Read the gate comment on the pull request for its label and reason.
- [ ] **Merge PR #576 (`gate:auto`), then OK one simulator run.** It adds timed stills to the launch check so the #570 question (did the crash page take 15 to 20 seconds, or was the build machine slow?) can be answered. The run is about 11 to 13 Mac minutes; the month's 250 free minutes are nearly used (248), so it would cost about $1.20. Until then #495's launch-crash check is unproven, not failed.
- [ ] **#564: pick the AI-scan wording and say how to test it.** Product recommends "Pro isn't linked yet" / "AI scans start once your account has it. Close Decanti, open it again, then try the scan." Also: how should the phone check make the server miss a Sandbox purchase, or is that accepted as untested? The spec is on the issue; the build waits for #575, #578 and #579 to merge, because it changes the same files.
- [ ] **Close #511** if you agree: it was already fixed on `main` by #544 (Product's note is on the issue).
- [ ] **Rank #574** (saving a scanned wine keeps no grape or region, so the saved wine's likely score differs from the card's). Found tonight; not ranked.
- [ ] **Delete the branch `claude/throwaway-launch-crash-495`** or tell Claude to. It crashes the app on purpose for the simulator check and must never be merged; it has no pull request.
