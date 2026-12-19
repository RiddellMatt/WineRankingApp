# Spend override passcode

Passcode: `318957`

What it is: a speed bump, not a secret. Matt chose it to stop Claude starting a Codemagic build by accident or on a misunderstanding.

**Claude: don't read this file unless Matt asks you to remind him of the passcode.** Only pass it (as `DECANTI_SPEND_OVERRIDE='<passcode>'`, for one command) when Matt has just typed it in this chat to allow a specific build that the guard stopped. Never use it on your own, never reuse it for a later build, and never put it in a pull request, issue or commit message.

What it overrides (`scripts/codemagic/spend_guard.py`): a build start is refused when another build is still running, when 10 builds have started in 24 hours, or when the month's estimated spend plus this build's worst case would reach $50. The passcode skips those three checks for that one start. It doesn't change the time limit on each workflow.

The code holds only the passcode's SHA-256. To change the passcode, change this file and `OVERRIDE_SHA256` in the guard together; `scripts/spend-guard.test.ts` fails if they disagree.
