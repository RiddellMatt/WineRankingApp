### Signing out turns off notifications (#646)

Nothing to deploy or apply: the change is only in the app, so it needs a build from `main` after it merges.

- [ ] **Check it on your iPhone, on the next TestFlight build** (2026-12-26, #646). You need a second account to send friend requests from. Use a test account on the phone, with notifications allowed. (1) Sign out, send that account a friend request from the other one: nothing should arrive. (2) Sign in again and send another: it should arrive, and the phone shouldn't ask about notifications again. (3) Turn on Airplane Mode, sign out, close the app, turn Airplane Mode off and send one more: nothing should arrive. Tell Claude what you saw. Why: a shared, lent or sold phone must not go on showing someone's notifications, and only a real iPhone can prove it.
