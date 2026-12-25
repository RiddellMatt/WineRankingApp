### Wake a shift when you comment on GitHub (2026-12-24)

- [ ] **Merge [#599](https://github.com/RiddellMatt/WineRankingApp/pull/599) if you want this, then do the one-time setup** (2026-12-24, from your "draft fixes 3 and 4" in the launcher's chat). About 10 minutes at a computer. Nothing fires until both secrets exist.
  1. First, say "merge #599" in a chat. GitHub runs comment workflows only from the default branch, so nothing below works until it is merged.
  2. Open https://claude.ai/code/routines and edit the scheduled task **Decanti day shift (Haiku launcher)**. If the task has been renamed or replaced again, use whichever enabled Decanti day-shift task is in the list.
  3. Under Trigger, press **+**, choose **API**, then **Generate token**. Copy the token (it is shown once) and the fire URL shown beside it (`https://api.anthropic.com/v1/claude_code/routines/trig_.../fire`).
  4. In GitHub, open WineRankingApp, Settings, Secrets and variables, Actions, and add two repository secrets: `SHIFT_FIRE_URL` (the URL) and `SHIFT_FIRE_TOKEN` (the token). Never paste the token into a chat or an issue.
  5. Test once: type a short comment on any issue, wait about four minutes, and check that the launcher woke and a shift answered the comment. Tell Claude what happened.
  Why: on 2026-12-24 your four answers on GitHub waited about two hours for a session. With this, the wait is about four minutes.
  Not proven until step 5: whether firing this task by API wakes the launcher chat the way its schedule does, or starts a separate session. If it starts a separate one, the task's prompt needs a line for that; say so and a session will draft it.
  To switch it off: delete the two secrets, or open WineRankingApp's Actions tab, pick **Wake a shift when Matt comments** and choose **Disable workflow**.
