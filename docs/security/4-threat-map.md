# 4. Threat map

Checked 2026-12-24. What the proof words mean: [README](README.md). Limits and their numbers are in [Security rules](1-security-rules.md). "Tested" means an automated test or a dated try. None of this was an outside test.

| Way in | Risk | What protects it | How it was tested | Open |
|---|---|---|---|---|
| **Sign-in** | Guessed passwords, many fake accounts | Leaked passwords refused; new guests limited per internet address; Google and Apple outside the app | Code: `auth-entry`, `auth-way-in`, `oauth-cancel` and `password-reset` tests. Record: sign-in limits read 2026-12-29; no CAPTCHA | #463, #615, #931 |
| **Friend lookup and requests** | Learning about people who aren't friends | Must be signed in; blocks hide both sides from lookup; only the receiver can accept. Built, not live yet (#614): a limit on requests waiting and on their notices | Live: rules read. The new rules' test is in PR #607. Code: `notification-limits-database` test | #593, #614, #617 |
| **Photo uploads** | Huge or harmful files, writing over others' files | Images only, size limits, own folder only, photos redrawn on the phone | Code: `avatar-upload`, `profiles-avatar-url` and `share-cards-bucket` tests. Live: bucket settings | #608 |
| **AI scans** | Running up cost, reading others' photos | Sign-in needed; allowance held before Google is called; daily limits; photo private and deleted | Code: `scan-reservation` and `scan-photo-cleanup` tests | #597, #616 |
| **Public share links** | Leaking who shared, unsafe text on the page | Random ID; no account ID in the answer; values shown as text, not HTML | Code: `share-links` and `site-render` tests | #550, #552 |
| **Purchase webhook** | Free Pro through a fake purchase message | Refuses calls without the shared secret, and all calls if it isn't set | Code: [`revenuecat-webhook`](../../supabase/functions/revenuecat-webhook/index.ts) read; no automated test of the check. Live: `verify_jwt` is off on purpose. Live: a call from RevenueCat was accepted on 2026-12-29, so its secret matches | None |
| **Pro status from the app** | Marking yourself as Pro | The database puts Pro fields back; the server asks RevenueCat itself | Code: `profiles-update-policy` test, [`sync-revenuecat-entitlement`](../../supabase/functions/sync-revenuecat-entitlement/index.ts). Live: trigger on | None |
| **Promo codes** | Guessing, or one code used by everyone | Wrong tries limited; each code can have a cap and end date; one use per account | Code: `server-guards` test. Record: limit tried live 2026-12-19 | None |
| **Push** | Made-up messages, taking over a phone's notices | Sender needs a secret; text comes from a stored notice, not the request; an install secret guards a token. Built, not live yet (#614): limits on notices from one person, and short, one-line names and wine names. Live since 2026-12-26 (#694): the database reads the secret from Supabase Vault on each call. Tokens saved by builds from before #302 (2026-12-12) have no install secret, so it didn't guard those: 4 of 6 on 2026-12-27. A migration removed them that day (#619): 0 without a secret, 2 with | Code: `push-token-claim`, `push-message`, `push-secret-database`, `push-token-cleanup` and `notification-limits-database` tests. Live: tokens counted 2026-12-27. Record: test call with the secret 2026-12-12 | #614, #618 and #694 (audit finding 8; done), #619 |
| **Timed functions** (trial reminders, dinner notes, photo clean-up) | Strangers starting them | Each refuses calls without the secret | Code: `scan-photo-cleanup` test for the clean-up; the other two were read. Live: every run so far started without error | None |
| **Functions the app calls** | Acting as someone else | The account comes from the sign-in, never from the request | Code: [`auth.ts`](../../supabase/functions/_shared/auth.ts). Live: sign-in setting matches [`config.toml`](../../supabase/config.toml) on all 14 on 2026-12-24; `dispatch-notification-push` has matched its new entry since version 27, 2026-12-26 (#694) | None |
| **Website** | Changed pages, spying on the connection | No sign-in or forms; two pages (`reset-password.html`, `login-callback.html`) pass password-reset and sign-in links to the app; HTTPS forced | Code: `site-render` test. Record: HTTPS checked 2026-12-24 | None |
| **The phone** | Reading a session or cellar from a lost phone or backup | The phone's own lock and app storage; no Android backup; no outside pages in the app. iPhone: open in #620 | Code: `AndroidManifest.xml`, `capacitor.config.ts`. Not checked: on a real device | #592, #620 |
| **Our code and build tools** | A bad package, a leaked key | Locked versions, checks on pull requests, review before merge | Code: workflows. Live: GitHub's own scanning is off | #592, #595, #609 |

"None" means no open issue is known, not that there is no risk.

Two retired functions are still deployed. Both only answer "gone" (Live), and deleting them is on Matt's [to-do list](../OWNER_TODO.md).

Not looked at: Supabase's, Apple's, Google's, RevenueCat's and PostHog's own security, and who has access to Matt's accounts with them.
