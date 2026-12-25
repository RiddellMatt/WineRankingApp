# Analytics

Decanti sends product events to [PostHog](https://posthog.com). Analytics stay off until `VITE_POSTHOG_KEY` is set, and anyone can opt out in **Settings → Edit profile → Privacy**. Code: `src/lib/analytics.ts`.

## Setup (about 10 minutes)

1. Create a free PostHog Cloud account (US or EU region). The free tier covers 1M events a month.
2. **Project settings → Project API key** — copy the `phc_…` key. It is public and safe in the app.
3. **Project settings → IP data capture** — turn on **Discard client IP data**.
4. Add `VITE_POSTHOG_KEY` in two places:
   - `.env.local` for local testing
   - Codemagic `decanti_env` group (iOS and Android builds)
5. EU project only: also set `VITE_POSTHOG_HOST=https://eu.i.posthog.com` in the same places.
6. **Trial results (server).** Trial starts, cancellations and trial-to-paid happen in the App Store, so the `revenuecat-webhook` function sends them. Add the same `phc_…` key as a Supabase function secret: **Supabase → Edge Functions → Secrets → `POSTHOG_KEY`** (and `POSTHOG_HOST` for an EU project). Then redeploy `revenuecat-webhook`. Without the secret these events are simply not sent.
7. **Error tracking** — open it once in PostHog so crashes have somewhere to land. The app sends uncaught errors and render crashes (message and stack trace) with `capture_exceptions`, and the opt-out stops these too. Edge functions send their failures as `$exception` with `platform = server` and `function` (the function's name) through `captureServerError` in `supabase/functions/_shared/posthog.ts`. They carry no user id or person profile, so they're sent whatever the opt-out. They need the `POSTHOG_KEY` secret too. Two alerts email you: **Error spike** (more than 3 errors of any kind in an hour) and **Edge function failed** (any server error in an hour).

## Events

| Event | When | Properties |
|-------|------|------------|
| `app_opened` | App starts | Every event also carries `platform`, `app_env` (`dev` or `release`), `app_version` and `app_build` (store version and build number; `web` on the website) |
| `update_required_shown` | "Time to update" covers a build that is too old (#454). Once per app run | |
| `update_store_tapped` | "Update Decanti" is tapped on that screen | |
| `signed_up` | First session of a new account, any sign-in method. Sent once per account: the app claims it server-side (`claim_signup_event`, #396) and sends it only if it wins, so a second device, the phone's clock or a late first session can't double-count or lose it. Accounts over 7 days old by the server's clock never send it | `method`, `referred` (an invite code was used) |
| `signed_in` | An existing account signs in on this device (not app restarts), including a new account whose `signed_up` another device or an earlier session already sent | `method` |
| `password_reset_requested` | "Forgot password?" sends a reset email | |
| `password_reset_code_verified` | The code from the reset email is accepted in the app | |
| `password_reset_completed` | A new password is saved from a reset link or code | |
| `confirmation_email_resent` | "Resend confirmation email" sends a new sign-up link | |
| `wine_added` | A new tasted or wishlist wine is saved, or a wishlist wine is marked tasted | `status`, `tried_count`, `rated`, `pro`, `method` (`manual`, `label_scan`, `from_wishlist`, `menu` for menu and shelf scans, `friend`) |
| `pour_logged` | **Had it again** on a wine's details logs another pour, dated today | `times` (times tried, after this one), `source` (`details`) |
| `free_limit_reached` | A free account hits the cellar or wishlist cap | `kind` |
| `paywall_viewed` | Anything opens the subscription screen | `source` |
| `checkout_started` | Yearly or monthly is tapped | `plan`, `store`, `source`, `trial` |
| `purchase_completed` | Store purchase finishes | `plan`, `store`, `source` |
| `purchase_failed` | The store returns an error (not a cancel) | `plan`, `store`, `reason` |
| `purchase_restored` | Restore purchases finds Pro | `store` |
| `promo_redeemed` | A promo code unlocks Pro | |
| `menu_scan_completed` | AI menu scan returns | `pro`, `wines_found`, `free_remaining` |
| `menu_scan_failed` | AI menu scan errors | `reason` (`pro_required`, `quota_exceeded`, …) |
| `shelf_scan_completed` | AI shop-shelf scan returns | `pro`, `wines_found` (this photo), `more_photos` (added to an earlier shelf photo), `free_remaining` |
| `shelf_scan_failed` | AI shop-shelf scan errors | `reason` |
| `label_scan_completed` | AI label scan returns | `pro` |
| `scan_fallback_basic` | Someone taps "Use basic scan" after an AI scan failed offline or on the network, or was refused to a member whose Pro the server has missed (menu only) (#334, #564) | `kind` (`menu`, `label`) |
| `wine_shared` | A share card is published | `context` (card format) |
| `invite_shared` | An invite link is shared | |
| `friend_request_sent` | A friend request is sent | |
| `friend_added` | A friend request is accepted (counted on the accepting side) | `friends` (count after accepting) |
| `push_opened` | A push notification is tapped | `kind` (`reaction`, `friend_request`, `friend_accepted`, `friend_badge_unlock`, `friend_journey_complete`, `wine_with_friend`, `referral_qualified`, `referral_joined`, `trial_reminder`; `friends` or `account` for pushes sent before the server update) |
| `review_prompt_shown` | The app asks the store for the rating sheet (Apple may still not show it) | `rated_count` |
| `trial_started` | *Server.* A free trial starts in the store | `store` |
| `trial_cancelled` | *Server.* Auto-renew is turned off during a trial | `store` |
| `trial_uncancelled` | *Server.* Auto-renew is turned back on during a trial | `store` |
| `trial_converted` | *Server.* The first paid period after a trial | `store` |
| `taste_quiz_started` | The taste quiz opens | `retake` |
| `taste_quiz_step` | A quiz question is answered | `step` (`ranking` for the last question, when asked) |
| `taste_quiz_skipped` | The quiz is closed before the end | `step` (where they left) |
| `taste_quiz_completed` | The quiz is finished and saved | `retake`, `grapes_rated` |
| `taste_quiz_shared` | The taste result is shared | |
| `user_intent_set` | The quiz's first question is answered or changed: why they use Decanti. Also sets the `user_intent` person property, which is set again from the saved answer on each launch | `intent` (`remember`, `collection`, `learn`, `social`), `retake`, `position` (1–4, where the answer sat: the order is shuffled each time the quiz opens, so a skew by `position` would mean order still biases answers) |
| `ranking_preference_set` | Someone picks taste, value or both for ranking | `preference` (`taste_first`, `balanced`, `value_first`), `source` (`quiz`, `prompt` for quiz skippers after 3 rated wines, `settings`) |
| `ranking_preference_prompt_shown` | The "Personalize your rankings" question opens (after 3 rated wines, for anyone who hasn't answered). Once per session | `rated_count`, `reasked` (`true` when it is back after a "Not now" a week or more ago) |
| `ranking_preference_prompt_dismissed` | "Not now" on that question. Saves nothing; it comes back at most once every 7 days on that device until answered (#376) | `rated_count` |
| `year_recap_opened` | "Your year in wine" opens | `source` (`profile`, `cellar_banner`), `year` |
| `year_recap_shared` | The year card is shared | `format` (`story`, `post`) |
| `history_import_opened` | The Vivino / CellarTracker import opens | `source` (`settings`, `empty_cellar`) |
| `history_import_previewed` | A file was read | `source` (`vivino`, `cellartracker`, `spreadsheet`), `wines`, `unrated`, `duplicates` |
| `history_import_failed` | A file couldn't be used | `reason` (`empty`, `not_csv`, `no_name_column`, `no_rating_column`, `numbers_file`, `pick_columns`, `no_wines`, `too_big`, `unreadable`) |
| `history_import_completed` | Imported wines were saved | `source`, `imported`, `held_back`, `pro` |

`source` values: `cellar_full`, `cellar_limit_banner`, `wishlist_full`, `wishlist_limit_banner`, `wishlist_from_menu`, `menu_scan`, `insights`, `export`, `import`, `history_import`, `label_scan`, `shelf_scan`, `tasting_tags`, `predicted_score`, `checkout_return`, `settings`, `other`.

Server events carry `platform = server`. They follow the same opt-out: the app copies the Settings switch to the account (`analytics_opt_out` in the user's metadata), and the server skips anyone who turned it off.

People are identified by their Supabase user id. No email, wine text, photos, autocapture, or session recordings are sent. The one thing derived from an email is a boolean: Decanti's test accounts get `$internal_or_test_user = true` (see below); the email stays on the device.

## Keep your own testing out

The **Decanti launch** dashboard has *Filter out internal and test users* on for every tile. It drops:

- events from dev builds and the preview server (`app_env = dev`), and
- anyone in the **Internal / Test users** cohort (person property `$internal_or_test_user = true`).

**Test accounts are tagged automatically (#397).** When the signed-in email matches `testdecanti@gmail.com`, `testdecanti+<anything>@gmail.com` or `testdecanti.<number>@gmail.com` (any letter case; pattern `^testdecanti(\+[^@]*|\.\d+)?@gmail\.com$`), the app adds `$internal_or_test_user: true` to the identify call, before `signed_up` is sent, on sign-up, sign-in and session restore. So a new test account needs no PostHog step: use a `testdecanti+<suffix>@gmail.com` address. The check is done on the device; only the boolean is sent, and nothing changes for any other address. Guest accounts are not tagged and count once each.

**Any other tester still needs the tag by hand.** For yourself on a personal address, or a TestFlight tester who isn't on a `testdecanti` address: once the account exists, open the person in PostHog (**People**, search the Supabase user id) and set `$internal_or_test_user` to `true`. Tag them before they sign up where you can: the project stores person properties on each event, so an event sent before the tag may still show the person as untagged.

## Dashboards to build first

1. **Activation funnel:** `signed_up` → `wine_added` (tried_count = 1) → `wine_added` (tried_count = 3) → `wine_added` (tried_count = 8).
2. **Revenue funnel:** `paywall_viewed` → `checkout_started` → `purchase_completed`, broken down by `source`. This shows which limit or feature sells Pro.
3. **Menu scan value:** `menu_scan_completed` where `pro = false`, then `paywall_viewed` with `source = menu_scan`, then `purchase_completed`.
4. **Retention:** PostHog's retention insight on `app_opened`, weekly.
5. **Virality:** count of `wine_shared` and `invite_shared` per week, next to `signed_up`.
6. **Onboarding:** `taste_quiz_started` → `taste_quiz_completed` → first tasted `wine_added`, within 7 days, plus `taste_quiz_skipped` by `step` to see which question people quit on.
7. **Ranking choice:** `ranking_preference_set` by `source`, to check the quiz now catches most people. Dismiss rate: `ranking_preference_prompt_dismissed` against `ranking_preference_prompt_shown`, next to `ranking_preference_set` with `source = prompt`.
8. **Scan failures:** `menu_scan_failed` and `shelf_scan_failed` by `reason`.
9. **Free limit to purchase:** `free_limit_reached` → `paywall_viewed` → `purchase_completed`, by `kind`.
10. **Releases:** weekly users of `app_opened` by `app_version`.
11. **Trial to paid:** `trial_started` → `trial_converted`, with `trial_cancelled` alongside. Needs the `POSTHOG_KEY` function secret.
12. **Invites:** `invite_shared` per week next to `signed_up` where `referred = true`, then `friend_added`.
13. **Pushes that bring people back:** `push_opened` by `kind`, per week.
14. **How wines get added:** `wine_added` by `method`.
15. **Retention by kind of user:** PostHog's retention insight on `app_opened`, broken down by the person property `user_intent`. Do the same with the activation funnel and with `free_limit_reached` → `purchase_completed` to see which kind of user hits the wall and which pays. People who skipped the quiz have no `user_intent`: compare them too.

The first ten are on the **Decanti launch** dashboard in PostHog. Add 11–15 once the events arrive.

## Store privacy labels

When analytics are on, declare in **App Store Connect → App Privacy**: *Usage Data → Product Interaction* and *Diagnostics → Crash Data*, linked to the user, used for *Analytics* and *App Functionality*, **not** used for tracking. In **Google Play → Data safety**: *App activity → App interactions* and *App info and performance → Crash logs*, collected, not shared, used for *Analytics*, optional (users can turn it off).
