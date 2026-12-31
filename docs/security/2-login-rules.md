# 2. Login rules

Checked 2026-12-24, and brought up to date 2026-12-30. What the proof words mean: [README](README.md). How sign-in is built: [architecture map](../ARCHITECTURE.md), Auth.

## Signing in

| Rule | Proof |
|---|---|
| Three ways to sign in: email and password, Google, Apple. All three are in use. | Code: [`AuthContext.tsx`](../../src/context/AuthContext.tsx). Live: account records |
| "Try it first" makes a guest account with no email. Saving it later keeps the same account and wines. | Code: `AuthContext.tsx` (`signInAnonymously`, `linkIdentity`), `guest-mode.test.ts` |
| A guest has the same data rules as anyone else, but can't send friend requests and gets 2 free AI scans instead of 5. | Live: policies. Code: `scanQuota.ts`, `guest-mode.test.ts` |
| A new password needs at least 8 characters. Signing in takes any length, so older, shorter passwords still work. | Code: [`passwordRule.ts`](../../src/lib/passwordRule.ts), `auth-entry.test.ts` |
| The server's own shortest password is 8 characters too. | Record: read in the Supabase dashboard on 2026-12-29 |
| Passwords known from other sites' leaks are refused. | Live: Supabase's advisor no longer warns that this is off. Record: turned on by 2026-12-12 |
| A password reset uses a 6-digit code or a link sent by email. | Code: [`passwordReset.ts`](../../src/lib/passwordReset.ts), `password-reset.test.ts` |
| A reset code works for 1 hour. | Record: Matt read the Supabase dashboard on 2026-12-29 |
| Changing an account's email address needs confirming. | Record: Matt read the Supabase dashboard on 2026-12-29. Also open: #931 |
| Google, and Apple on Android, open in the phone's browser, not inside the app. Apple on iPhone uses Apple's own sheet. | Code: [`mobileOAuth.ts`](../../src/lib/mobileOAuth.ts), [`appleSignIn.ts`](../../src/lib/appleSignIn.ts) |
| There is no second sign-in step (two-factor) for users. | Code: none in `src/`. Live: no account has one |

## Sessions

| Rule | Proof |
|---|---|
| A session is kept in the app's own storage on the phone and renews by itself, so people stay signed in until they sign out or the server ends it. | Code: [`capacitorAuthStorage.ts`](../../src/lib/capacitorAuthStorage.ts), [`savedSession.ts`](../../src/lib/savedSession.ts) |
| No session has a fixed end date today. | Live: `auth.sessions` |
| Each pass lasts 1 hour before it renews. There is no limit on idle time, and a renewal key used twice is caught. | Record: Matt read the Supabase dashboard on 2026-12-29 |
| Signing out ends the session on every device. If the phone is offline it leaves the phone at once and the server is told later. | Code: `endSession(everywhere = true)` in `AuthContext.tsx`, `savedSession.ts`, `auth-sign-out.test.ts` |
| Android doesn't put the session in backups. | Code: `allowBackup="false"` in [`AndroidManifest.xml`](../../android/app/src/main/AndroidManifest.xml) |
| Deleting the account ends all its sessions. | Code and live: `delete-account` signs out everywhere before it removes the account; the deployed copy matches |

Open around signing in and out: #463, #590, #931, and one phone check for #615 (Decanti gone from the Sign in with Apple list).

## Who can see what

From the live access rules on 2026-12-24. "Friend" means an accepted request. A declined request gives the same access as a stranger's.

| | Owner | Friend | Pending request | Stranger | Blocked, either way | Signed out |
|---|---|---|---|---|---|---|
| Profile | Yes | Name, photo and taste quiz result | Name and photo | No, except name and photo by exact email | No | No |
| Wines: ratings, notes, places, prices | Yes | Yes, view only | No | No | No | No |
| Journeys and activity | Yes | Yes | No | No | No | No |
| Reactions on someone's wines or milestones | No, see below | Yes | No | No | No | No |
| Badge levels | Yes | Yes | No | No | No | No |
| Notifications, scan counts, trial, push tokens, blocks, reports sent | Own only | No | No | No | No | No |
| A shared wine or top 10 | Yes | With the link | With the link | With the link | With the link | With the link |
| A profile or wine photo file | Yes | With its address | With its address | With its address | With its address | With its address |

Proof for the table: Live, policies on `profiles`, `wines`, `activity_events`, `activity_reactions`, `activity_milestone_reactions`, `user_journey_completions`, `user_badge_tiers`, `notifications`, `label_scan_usage`, `menu_scan_usage`, `pro_trials`, `push_device_tokens`, `user_blocks` and `user_reports`, with the functions `can_view_profile`, `are_friends` and `users_are_blocked`; storage bucket settings. The rules were read, not tried with six accounts.

In the reactions row, "Owner" is the person whose wine or milestone it is, and "Friend" is that person's friend. The owner can't read the reaction itself; a wine's owner gets a notice instead. Whoever left a reaction can always read their own, unless one of the two has blocked the other (Live: the `SELECT` policies on both reaction tables; trigger `activity_reactions_notify`).

Who can leave or change a reaction: only an accepted friend, with no block either way, and only on that person's own wine or milestone. That one rule covers changes too (#692, live since 2026-12-26). After the friendship ends, people can still remove their old reaction (Code: `reaction-write-rules-database` test).

Badge levels follow blocks like the rows above them since #613 (Live: the migration `20270103_badge_levels_follow_blocks.sql` was applied on 2026-12-27, and the rule read back the same as the one for journeys. Code: `badge-levels-blocks` test, which tries that row as each kind of person). The same test fails if any read rule for friends stops checking blocks.

Live since 2026-12-30 (#593): a signed-in test account could read one profile row, its own, and was refused the older email lookup. Friends and pending requests get a name and photo through `friend_profiles()`, and accepted friends the taste quiz result too. Code: `friend-profile-access.test.ts`.

When a friend tags someone in a wine, that friend's other friends can see the tagged person's name (Live: `tagged_friend_names`).
