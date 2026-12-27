### Push token clean-up (#619)

Added 2026-12-27 by the day shift (issue #619). Older builds saved push tokens without the install secret that protects them: 4 of 6 on 2026-12-27. One database migration deletes those rows, and each phone saves its own again. No app build is needed.

- [ ] **OK the clean-up migration** (2026-12-27, #619). Tell Claude in chat, "apply the push token clean-up", on any day but Friday: on a Friday a phone could get a second dinner notice. Claude counts the tokens, applies `20270104_push_tokens_without_install_secret.sql` and counts again. The deleted rows can't be restored, and a phone whose row is deleted gets no notices until its next start. Why: every saved token should be protected on release day.
- [ ] **Then start the app once on your iPhone** (2026-12-27, #619). After Claude says it's applied: swipe Decanti away in the app switcher, open it again signed in, with notifications allowed, and tell Claude. Claude checks that the count of protected tokens went up. Only bringing it back from the background may not be enough. Why: it brings your notices back, and only a real phone can prove it.
