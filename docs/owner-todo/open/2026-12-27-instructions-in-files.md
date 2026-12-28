### Point the standup and shift tasks at their new instruction files (2026-12-27)

- [ ] **After [claude-roles #112](https://github.com/RiddellMatt/claude-roles/pull/112) merges, paste two messages** (2026-12-27, from that pull request). About 3 minutes. Don't paste them before it merges: the files wouldn't exist yet.
  1. Open #112 and find "After merging, in this order". It has both messages, ready to copy.
  2. Paste the first into the [check-ins launcher](https://claude.ai/code/session_018BtSFTjbHxpbQvFa3wbLFL).
  3. Paste the second into the [shift launcher](https://claude.ai/code/session_018BtSFTfQXM6736RMqxFJuT).
  4. Tell Claude. It reads both tasks back, then replaces the rules in claude-roles #52 with a link to the new file.
  Why: only those chats, or you, can edit the tasks. After this, a change to the instructions is a pull request you approve. It also turns on the standup's wasted-token warning, so it replaces the earlier message for that.
