### Friends feed: no double entries (#802)

Added 2026-12-28 by the engineer (issue #802). If two phones send the same badge or journey at the same moment, friends could see it twice and be told twice. It hasn't happened yet. The fix is one small migration; it needs no app build.

- [x] **OK the double-entry migration** (2026-12-28, #802), once its pull request has merged. Tell Claude in chat, "apply the double-entry migration", and stay in the chat while it runs, about 2 minutes. Claude does the rest:
  1. Runs the read-only check written at the top of `20270110_activity_guard_lock.sql`. If the live function isn't the one the file expects, Claude stops and tells you.
  2. Applies the file. It replaces one function and changes no stored data.
  3. Runs the check again, then tries a badge entry as the test account and takes it back, so nothing is stored or sent (check 2 at the top of `20270106_activity_guard_tier_rank_grant.sql`). It must show no error: one row, "First Pour", or no row if that badge is already in the test account's feed.

  It can go before or after the notice limits (#614), read-mark (#817) and report alert (#617) migrations, or in the same sitting. The undo is at the end of the file.
  Why: a repeated entry or notice makes the friends feed look broken. It isn't urgent.
  Done 2026-12-28: you said "Yes, apply the double-entry migration" in chat, after hearing the #848 detail. The header check gave the expected value before and after. The badge entry as the test account went through the new function with no error (one row, "First Pour") and was taken back, so nothing was stored or sent. Two requests at the same moment were not tried on production; the tests cover that.
