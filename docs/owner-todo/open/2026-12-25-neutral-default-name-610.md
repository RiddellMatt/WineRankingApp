### A neutral name for accounts created without one (#610)

Three steps after the pull request for #610 is merged. Claude does each one; you say OK or stay in the chat. The app and the database can go in either order.

- [ ] **OK the migration `20261228_neutral_default_name.sql`** (2026-12-25, issue #610). Reply "apply the default name migration" and stay in the chat, about 2 minutes. Claude first checks that production still has the two sign-up functions this one replaces, then applies it and checks that no existing profile changed. Why: until it is applied, new accounts without a name still get the old default. Do it before public release.
- [ ] **Let Claude deploy `dispatch-notification-push`** (2026-12-25, issue #610). Nothing for you to do: the session that merges the pull request deploys it, checks it and ticks this. Why: a push from someone without a name then says "Someone".
- [ ] **Change the profiles that still have the old default, once** (2026-12-25, issue #610; you said yes in chat that day). After the migration, with you in the chat: reply "change the old default names". Claude counts them, shows you the exact change, runs it after your OK and counts again. Anyone who picked that same name on purpose is changed too, and can rename in Edit profile. Why: the card in the app only reaches people who update and open it.
