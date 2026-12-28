# 5. Launch checklist: security and privacy

State on 2026-12-24. Release steps are in [launch readiness](../LAUNCH_READINESS.md) and are not repeated here.

## In place

| Protection | Proof |
|---|---|
| The database decides who sees and changes each row | [Security rules](1-security-rules.md#what-the-server-accepts-and-refuses) |
| Pro, invites and limits can't be changed from the app | [Security rules](1-security-rules.md#what-the-server-accepts-and-refuses) |
| Uploads are limited by type, size and folder | [Security rules](1-security-rules.md#what-the-server-accepts-and-refuses) |
| Tries are limited for promo codes, AI scans and new guests | [Security rules](1-security-rules.md#limits-on-repeated-tries) |
| No secrets in the code | [Security rules](1-security-rules.md#keys-and-secrets) |
| Leaked passwords are refused | [Login rules](2-login-rules.md#signing-in) |
| Signing out ends every session | [Login rules](2-login-rules.md#sessions) |
| Strangers and blocked people can't see a cellar | [Login rules](2-login-rules.md#who-can-see-what) |
| Scan photos are deleted after the scan | [Data rules](3-data-rules.md#what-is-kept-and-for-how-long) |
| People can delete their account in the app | [Data rules](3-data-rules.md#what-deleting-an-account-removes) |
| Purchase, push and timed functions refuse calls without their secret | [Threat map](4-threat-map.md) |

## Still open

| Issue | About | State |
|---|---|---|
| #592 | Capacitor update | Merged as PR #606 on 2026-12-25; no store build yet, and its native check has not run |
| #593 | Friends' profile fields and lookup limit | Built as PR #607, not merged; two migrations not applied |
| #608 | Wine photo addresses | Not started |
| #597 | AI scan billing tier; Google's terms also bear on countries ([Data rules](3-data-rules.md#who-receives-it)) | Matt's decision |
| #595 | Secret scanning and dependency alerts | Not started |
| #609 | Development tools' audit findings | Not started |
| #463, #589, #590 | Signing in and out | Not started |
| #552, #550 | Shared links: taking one back, saying it is public | Not started |
| #610 | Default display name for new accounts | Built, not merged; its migration is not applied and the push function is not deployed |
| #582 | Ad privacy choices | Not started |
| #603 | A paying member the server has missed | Not started |
| #613 | Badge levels follow blocks ([Login rules](2-login-rules.md#who-can-see-what)) | Done 2026-12-27: merged (PR #772) and its migration is live (`badge-levels-blocks` test; the live rule read back) |
| #614 | Limits on notices one person sends another ([Security rules](1-security-rules.md#limits-on-repeated-tries)) | Built 2026-12-27. Its migration waits for Matt's OK, and the push function is deployed after the merge |
| #615 | Account deletion: revoke Sign in with Apple tokens | Built; the secrets are set and the function is live (2026-12-26). Needs an iPhone build and one check on an iPhone ([to-do list](../OWNER_TODO.md)) |
| #616 | Say in the app that AI scan photos go to Google, and ask before the first one | Merged 2026-12-26 with Matt's OK on the wording (#639); the policy is public. Phones get the question with the next build |
| #617 | User reports: an alert and a written review process ([Reports](../REPORTS.md)) | Built 2026-12-28 (`report-alert-database` test). Waits for the Resend key, Matt's OK on the migration and one test email |
| #619 | Push tokens saved without an install secret ([Threat map](4-threat-map.md)) | Migration applied 2026-12-27 (4 without a secret before, 0 after). Count again right before the store submission: it must be 0. If it isn't, an old build is still in use, and that phone needs the update |
| #620 | iPhone: see the issue | Not started |
| #621 | Account deletion: the sign-in log keeps entries after the account is gone ([Data rules](3-data-rules.md#what-deleting-an-account-removes)) | Done 2026-12-27: Matt switched off the database copy and the clean-up migration was applied (1,491 entries to 0). Our database keeps none; Supabase's own logs still do. Count again after the next account deletion, and right before the store submission: it must be 0. If it isn't, the copy is on again |
| #817 | Notices: the app can change only the read mark | Built 2026-12-28 (`notification-read-mark` tests); its migration waits for Matt's OK, before or together with #614's |
| #618, #694 | [Security audit](../SECURITY_AUDIT.md) finding 8 | Done, live since 2026-12-26 |
| Privacy mismatches | [The list](6-privacy-mismatches.md#mismatches-for-matt), 13 items | 12 fixed in words (#642), the Gemini one by #616. Matt still enters the App Privacy answers |
| Dashboard settings nobody could read | [To-do list](../OWNER_TODO.md), "Security documents" | Matt's check |

Recommended before the public release: #592, both steps of #593, and the privacy mismatches, because the App Privacy answers are given at submission. #615 and #617 are possible App Review risks, and so is #616 until it is in the submitted build.

## Outside penetration test

None has been done. The [2026-12-13 audit](../SECURITY_AUDIT.md) and these pages are our own review, done by Claude. They don't replace a test by an independent company.

- **Decision:** Matt's.
- **Recommendation:** after launch, once there are real users and revenue. Do it sooner if the app starts to hold more sensitive data or a partner asks for one.

## Sign-off

I have read these five pages and the privacy mismatches, and accept what is still open for launch.

Name: ______________________  Date: ______________

Open items accepted: ______________________________
