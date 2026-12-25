# Build spend override

The build guard (`scripts/codemagic/spend_guard.py`) stops a Codemagic build when another is running, too many started in a day, or the month's estimated spend is near its limit. Matt can override one stop by typing his passcode in chat.

- **No passcode is written here or anywhere else in the repo.** Matt keeps it in his password manager. If he forgets it, he sets a new one.
- **The guard holds only a salted, slow hash of it** (`OVERRIDE_HASH`). While that is empty, no override is accepted. The passcode used before is refused.
- **For Claude:** use it only when Matt types it in chat for a stop he has just been told about. Pass it as `DECANTI_SPEND_OVERRIDE` for that one command. Never reuse it for a later build, and never write it in a file, commit, issue, pull request or message.

## Setting a new passcode

1. Matt has his password manager make and save a new one, at least 16 characters. The hash is public, so an easy passcode could be guessed from it.
2. On his own computer, in a terminal in this repo, he runs `python3 scripts/codemagic/spend_guard.py newhash` and types it twice. Nothing shows as he types, and the passcode isn't saved.
3. It prints one `OVERRIDE_HASH = "…"` line. That line is safe to share; the passcode isn't.
4. The line replaces the one in `scripts/codemagic/spend_guard.py`, in a pull request Matt merges.
