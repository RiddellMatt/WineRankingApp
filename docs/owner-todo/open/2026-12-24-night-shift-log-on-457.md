### Night shift, 2026-12-24 (log on #457)

Added 2026-12-24 by the night shift. Updated 2026-12-24 by the next night shift: #576 and the #564 pull requests have merged since.

- [ ] **OK one simulator run for #570.** PR #576 is merged (2026-12-24): it adds timed stills to the launch check so the #570 question (did the crash page take 15 to 20 seconds, or was the build machine slow?) can be answered. The run is about 11 to 13 Mac minutes; the month's 250 free minutes are nearly used (248), so it would cost about $1.20. Until then #495's launch-crash check is unproven, not failed.
- [ ] **#564: say how to test it on a phone.** The wording is settled (your choice A, merged in #601), and all three gaps are merged. Still yours: how should the phone check make the server miss a Sandbox purchase, or is that accepted as untested? Three phone checks wait on it.
- [ ] **Close #511** if you agree: it was already fixed on `main` by #544 (Product's note is on the issue).
- [ ] **Rank #574** (saving a scanned wine keeps no grape or region, so the saved wine's likely score differs from the card's). Found tonight; not ranked.
- [ ] **Delete the branch `claude/throwaway-launch-crash-495`** or tell Claude to. It crashes the app on purpose for the simulator check and must never be merged; it has no pull request.
