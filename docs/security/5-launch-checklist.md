# 5. Launch checklist: security and privacy

State on 2026-12-30. Release steps are in [launch readiness](../LAUNCH_READINESS.md) and are not repeated here.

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
| #592 | Capacitor update | Done: on phones since TestFlight build 131 (2026-12-29), where launch, signing out and in, "Find a bottle" and the privacy policy worked on an iPhone. Reset and invite links weren't part of that look. The Android look is still in the native check queue |
| #593 | Friends' profile fields and lookup limit | Done 2026-12-30: both migrations are live, `find-friend` is deployed and the app change is in build 131 |
| #608 | Wine photo addresses | Done: migration live since 2026-12-26 (`wine_photo_urls_own_storage`) |
| #597 | AI scan billing tier; Google's terms also bear on countries ([Data rules](3-data-rules.md#who-receives-it)) | Done 2026-12-26: a paid tier with a $25 prepaid cap. The countries question is settled for launch: United States only (2026-12-29) |
| #595 | Secret scanning and dependency alerts | Done 2026-12-29: secret scanning, push protection and Dependabot alerts are on; the first secret scan found nothing |
| #609 | Development tools' audit findings | 16 alerts read on 2026-12-29: none is in the app or the server functions. The updates are still to do |
| #463, #589, #590 | Signing in and out | #589 done; #463 and #590 are open (`p2`) |
| #552, #550 | Shared links: taking one back, saying it is public | #550 done (the app says a link is public); #552 is open (`p2`) |
| #610 | Default display name for new accounts | Done: migration live since 2026-12-26, push function deployed, old names changed |
| #582 | Ad privacy choices | Works; one small wait on a slow connection is left (`p3`) |
| #603 | A paying member the server has missed | Done, merged; smaller leftovers in #797 |
| #613 | Badge levels follow blocks ([Login rules](2-login-rules.md#who-can-see-what)) | Done 2026-12-27: merged (PR #772) and its migration is live (`badge-levels-blocks` test; the live rule read back) |
| #614 | Limits on notices one person sends another ([Security rules](1-security-rules.md#limits-on-repeated-tries)) | Done: migration live since 2026-12-28 (`notification_limits`), push function deployed |
| #615 | Account deletion: revoke Sign in with Apple tokens | Done 2026-12-30: a real iPhone deleted an account made with Apple on build 131, and the server had no Apple warning. To confirm on a phone: Decanti is gone from Settings → Sign in with Apple |
| #616 | Say in the app that AI scan photos go to Google, and ask before the first one | Done: a real scan worked on build 131 (2026-12-29), and the policy is public |
| #617 | User reports: an alert and a written review process ([Reports](../REPORTS.md)) | The alert is live since 2026-12-29 and its test email arrived (`report-alert-database` test). What to report, how fast and how long to keep files: settled 2026-12-30 from the federal law. Still open: the private place for such files (#828), required before launch. It is built (`evidence-database` test); what is left is in the [to-do list](../OWNER_TODO.md) |
| #619 | Push tokens saved without an install secret ([Threat map](4-threat-map.md)) | Migration applied 2026-12-27 (4 without a secret before, 0 after). Count again right before the store submission: it must be 0. If it isn't, an old build is still in use, and that phone needs the update |
| #620 | iPhone: see the issue | Not started |
| #621 | Account deletion: the sign-in log keeps entries after the account is gone ([Data rules](3-data-rules.md#what-deleting-an-account-removes)) | Done 2026-12-27: Matt switched off the database copy and the clean-up migration was applied (1,491 entries to 0). Our database keeps none; Supabase's own logs still do. Count again after the next account deletion, and right before the store submission: it must be 0. If it isn't, the copy is on again |
| #817 | Notices: the app can change only the read mark | Done: migration live since 2026-12-28 (`notification-read-mark` tests) |
| #618, #694 | [Security audit](../SECURITY_AUDIT.md) finding 8 | Done, live since 2026-12-26 |
| Privacy mismatches | [The list](6-privacy-mismatches.md#mismatches-for-matt), 13 items | 12 fixed in words (#642), the Gemini one by #616. Matt published the App Privacy answers on 2026-12-29 |
| #931 | Signing up | Decided 2026-12-29; needs building and testing first |
| Photos aren't in the backups | [Data rules](3-data-rules.md#what-is-kept-and-for-how-long) | Known gap; 8 files on 2026-12-29 |

Left before the public release: the private place for reported files (#828), and the last phone check for #615 (Decanti gone from the Sign in with Apple list). Matt decided on 2026-12-30 to use the federal reporting law as the answer to the #617 questions, without a lawyer. #615 and #617 are possible App Review risks.

## Outside penetration test

None has been done. The [2026-12-13 audit](../SECURITY_AUDIT.md) and these pages are our own review, done by Claude. They don't replace a test by an independent company.

- **Decision:** Matt's.
- **Recommendation:** after launch, once there are real users and revenue. Do it sooner if the app starts to hold more sensitive data or a partner asks for one.

## Sign-off

I have read these five pages and the privacy mismatches, and accept what is still open for launch.

Name: ______________________  Date: ______________

Open items accepted: ______________________________
