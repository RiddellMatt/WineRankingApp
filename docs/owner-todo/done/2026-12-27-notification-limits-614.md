### Limits on notices between people (#614)

Added 2026-12-27 by the engineer (issue #614). You approved the limits on 2026-12-27. The database part is one migration, and it needs no app build.

- [x] **OK the notice limits migration** (2026-12-27, #614), once its pull request has merged. Tell Claude in chat, "apply the notice limits migration", and stay in the chat while it runs, about 2 minutes. Claude applies `20270107_notification_limits.sql`, then runs the two read-only checks written at the top of that file: 2 triggers, both on, and 3 functions the app can't call. It changes no stored data, and the undo is at the end of the file.
  Do the notice read-mark migration (#817, `20270108_notification_read_mark.sql`) first, or in the same sitting. Don't OK this one alone.
  Afterwards a repeat notice about the same thing within 24 hours isn't sent, including when someone only changes their reaction, and nobody can have more than 50 friend requests waiting.
  Why: App Review expects protection from unwanted contact, and until this runs only friend lookups are limited.
  Done 2026-12-28: you said "proceed with all your recommended steps" in chat; #815 merged and the migration was applied. Both triggers are on, the app can't call the three functions, and `dispatch-notification-push` version 30 is live. Not proven: a real push with a long or blocked name on a phone.
