### Point the scheduled tasks at their instruction files (2026-12-27)

- [ ] **After [claude-roles #113](https://github.com/RiddellMatt/claude-roles/pull/113) merges, paste two messages** (2026-12-27, from that pull request). About 3 minutes. Don't paste them before it merges: the file wouldn't exist yet.
  1. Open #113 and find "After merging, in this order". It has both messages, ready to copy.
  2. Paste the first into the [check-ins launcher](https://claude.ai/code/session_018BtSFTjbHxpbQvFa3wbLFL).
  3. Paste the second into the [shift launcher](https://claude.ai/code/session_018BtSFTfQXM6736RMqxFJuT).
  4. Tell Claude. It reads all five tasks back, then replaces the rules in claude-roles #52 with a link to the files.
  Why: only those chats, or you, can edit the tasks. After this, only a task's time and on/off state live there; everything else is a pull request you approve. It also turns on the standup's wasted-token warning.
