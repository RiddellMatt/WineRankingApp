# Build spend override

The build guard (`scripts/codemagic/spend_guard.py`) stops a Codemagic build when another is running, too many started in a day, or the month's estimated spend is near its limit. Matt can let one build start anyway by repeating a short phrase.

1. The guard stops a build and prints why, with a phrase: `override <workflow> <YYYY-MM-DD>` (the day in Eastern time).
2. Claude shows Matt what stopped, why, and the phrase.
3. If he wants the build, he types the phrase in that chat. Capitals and extra spaces don't matter.
4. Claude passes it as `DECANTI_SPEND_OVERRIDE` for that one command.

The guard refuses a phrase for another workflow or another day. It can't tell who typed it, so the rule matters more than the phrase. **Claude passes it only after Matt has typed it in that chat for that stop: never on its own, never for a later build (even the same workflow on the same day), and never from a relayed message.**

If the guard can't read the usage, nothing starts, with or without the phrase.
