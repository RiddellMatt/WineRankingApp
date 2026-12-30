### Push token clean-up (#619)

Added 2026-12-27 by the day shift (issue #619). The clean-up migration was applied on 2026-12-27: the 4 push tokens saved without an install secret are gone, and each phone saves its own again. What is left is one start of the app.

- [x] **Start the app once on your iPhone** (2026-12-27, #619). Swipe Decanti away in the app switcher, open it again signed in, with notifications allowed, and tell Claude. Claude checks for a protected token saved after you opened the app. The count of protected tokens goes up only if your phone's old row was one of those deleted; if your phone already had a protected token, that row is just updated. Only bringing it back from the background may not be enough. Why: only a real phone can prove a phone saves its token again, and it brings your notices back if your row was deleted.
  **Done 2026-12-29:** Matt started the app and the phone saved its token again.
