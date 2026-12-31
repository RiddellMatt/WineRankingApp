# Native checks queue

Things a browser can't prove, waiting for one batched native run (simulator, emulator or device). Rules: `claude-roles/company/OPERATING_MODEL.md`, "Native checks: batch them"; Decanti's budget: `CLAUDE.md`. QA and the UX tester add a check when a pull request leaves something native unverified. The CEO runs the batch and moves the checks to Done.

To add one, create a file in `docs/team/native-checks/waiting/` named `<date>-<issue>-<few words>.md` holding one line, on the pull request's own branch and before the gate runs (a missing line held #447 at `gate:board`). To finish one, tick it, add the evidence and `git mv` it to `docs/team/native-checks/done/`.

Format: `- [ ] <platform> · #<PR or issue> · <what to check> · if wrong: <what breaks for users> · added <date>`

Run a batch when any of these is true: before every App Store submission or Play build (always); 3 or 4 items are waiting, or the oldest is about a week old; a change touches how the app loads files or code, or its native plugins, and a failure would hit a core path for all users.
