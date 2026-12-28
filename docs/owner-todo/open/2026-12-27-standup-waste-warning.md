### Let the standup warn about wasted tokens (2026-12-27)

- [ ] **Send one message to the standup's launcher chat** (2026-12-27, from [claude-roles #111](https://github.com/RiddellMatt/claude-roles/pull/111)). About 1 minute. You approved the change, but only that chat, or you, may edit its scheduled task.
  1. Open the [launcher chat](https://claude.ai/code/session_018BtSFTjbHxpbQvFa3wbLFL).
  2. Paste: "In the scheduled task 'Daily standup, venture read access (Haiku launcher)', change only the Warning line of the prompt: it also applies when a 'Session report' posted on the shift log in the last 24 hours has a WARNING line, and it names that session and the share its warning gives. Keep everything else word for word."
  Why: shifts now report how much they lost to waiting. Without this line, a bad day shows only on the shift log, until Friday's check.
