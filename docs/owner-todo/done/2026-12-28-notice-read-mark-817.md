### Notices: the app changes only the read mark (#817)

Added 2026-12-28 by the night shift (issue #817). One small migration; it needs no app build.

- [x] **OK the notice read-mark migration** (2026-12-28, #817), once its pull request has merged. Tell Claude in chat, "apply the notice read-mark migration", and stay in the chat while it runs, about 2 minutes. Claude runs the read-only check written at the top of `20270108_notification_read_mark.sql`, applies the file, and runs the check again. It changes no stored data, and the undo is at the end of the file.
  Do it before the notice limits migration (#614), or in the same sitting. Don't OK the limits one alone.
  Claude then marks a notice read as the test account, through the app's own request, and checks it stays read. Nothing for you to do on a phone; if you want to look anyway: with an unread notice, tap the bell, tap "Mark all read", reopen the app, and see it is still read (opening the bell alone marks nothing).
  Why: it belongs with the notice limits, which are wanted before release.
  Done 2026-12-28: you said "proceed with all your recommended steps" in chat; #820 merged and the migration was applied. After it: signed-out accounts can change nothing, signed-in accounts only the read mark. As the test account, marking a notice read worked and changing another field was refused.
