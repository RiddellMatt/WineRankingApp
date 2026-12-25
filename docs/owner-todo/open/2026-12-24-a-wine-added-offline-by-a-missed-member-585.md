### A wine added offline by a member the server missed (#564 gap 1, PR #585)

Added 2026-12-24 by the day shift (10:10am ET; log on #457).

- [x] **Decide PR #585.** Merged by Matt 2026-12-24. A paying member whose purchase the server has missed no longer loses a 21st wine added offline: it stays on the phone with the unsent line and is sent once the purchase is linked. Read the gate's comment on the pull request for its label and the choices you'd be accepting; QA's one list of them is in its round 3 report there. Why: today the wine, its notes and its photo are thrown away after the app has already given points for it.
- [ ] **Say how a phone check should make the server miss a Sandbox purchase** (open since #525; also asked under the night shift's #564 item below). Until then the phone check for this change, queued in `docs/team/NATIVE_CHECKS.md`, can't be run, and it ships tested in Chromium only.
