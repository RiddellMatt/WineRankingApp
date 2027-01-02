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
7. **Error tracking** — open it once in PostHog so crashes have somewhere to land. The app sends uncaught errors and render crashes (message and stack trace) with `capture_exceptions`, and the opt-out stops these too. When the app fails on a scan's answer (#936), it sends one handled error with `source = scan_results`: the error's kind, where in the code it was thrown, and how many wines were read and failed (`wines`, `wines_failed`). The original message is never sent, because it can quote the menu (`src/lib/scanErrorReport.ts`). Edge functions send their failures as `$exception` with `platform = server` and `function` (the function's name) through `captureServerError` in `supabase/functions/_shared/posthog.ts`. They carry no user id or person profile, so they're sent whatever the opt-out. They need the `POSTHOG_KEY` secret too. Two alerts email you: **Error spike** (more than 3 errors of any kind in an hour) and **Edge function failed** (any server error in an hour).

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
| `email_code_sent` | A 6-digit code to confirm an email address was asked for, a new one included (#931). Only while "Confirm email" is on in Supabase. A sign-up with an address that already has an account counts too: Supabase sends nothing then, and doesn't tell the app | `flow` (`signup`, or `guest_save` for a guest saving their account) |
| `email_code_verified` | That code is accepted. For a sign-up, `signed_up` follows; a guest's was sent when they became one | `flow` |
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
| `menu_scan_failed` | AI menu scan errors | `reason` (`pro_required`, `quota_exceeded`, …; `app_error` when the server answered and the app then failed, or couldn't read the answer) |
| `shelf_scan_completed` | AI shop-shelf scan returns | `pro`, `wines_found` (this photo), `more_photos` (added to an earlier shelf photo), `free_remaining` |
| `shelf_scan_failed` | AI shop-shelf scan errors | `reason` |
| `label_scan_completed` | AI label scan returns | `pro` |
| `ai_scan_consent` | Someone allows or turns down sending scan photos to Google, on the sheet before the first AI scan or with the switch in Edit profile (#616). Closing the sheet sends nothing | `choice` (`allow`, `decline`), `from` (`sheet`, `settings`), `kind` (`menu`, `shelf`, `label`; absent from settings) |
| `scan_returned` | The app asked for a free scan it couldn't show not to count, and was answered (#957). Not sent offline, for Pro, or for a retry that fails again | `kind` (`menu`, `shelf`, `label`), `reason` (as in the failure: `app_error`, `network_error`, `offline`, `error` when a gateway answered), `result` (`returned`; `already`: it didn't count anyway; `none`: the server doesn't know the scan; `cap`: no give-backs left, so it counts; `failed`: no answer, asked again later), `late` (true from a retry). No ids |
| `scan_fallback_basic` | Someone taps "Use basic scan" after an AI scan failed offline or on the network, or was refused for want of Pro: no free scans left, or a member whose Pro the server has missed (menu only), or, with no free scans left, after a scan the app couldn't show (#334, #564, #775, #957) | `kind` (`menu`, `label`) |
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
| `history_import_opened` | The Import your wines sheet opens | `source` (`settings`, `empty_cellar`, `shared_file`: another app handed over a file, #940; not when the sheet was open already) |
| `history_import_previewed` | A file was read | `source` (`vivino`, `cellartracker`, `spreadsheet`), `wines` (rated), `unrated`, `duplicates` (rated or not) |
| `history_import_failed` | A file couldn't be used | `reason` (`empty`, `not_csv`, `no_name_column`, `numbers_file`, `pick_columns`, `no_wines`, `too_big`, `unreadable`, `unopened`: a shared file the app couldn't open) |
| `history_import_completed` | Imported wines were saved | `source`, `imported`, `held_back`, `pro` |

`source` values: `cellar_full`, `cellar_limit_banner`, `wishlist_full`, `wishlist_limit_banner`, `wishlist_from_menu`, `menu_scan`, `insights`, `export`, `import`, `history_import`, `label_scan`, `shelf_scan`, `tasting_tags`, `predicted_score`, `checkout_return`, `settings`, `other`.

Server events carry `platform = server`. They follow the same opt-out: the app copies the Settings switch to the account (`analytics_opt_out` in the user's metadata), and the server skips anyone who turned it off.

People are identified by their Supabase user id. No email, wine text, photos, autocapture, or session recordings are sent. The one thing derived from an email is a boolean: Decanti's test accounts get `$internal_or_test_user = true` (see below); the email stays on the device.

## Where an install came from

Asked for at the first launch, before anyone could turn usage sharing off, then kept on the phone and saved as **person properties** (`src/lib/installSource.ts`, #538). To see any funnel or event by source, break it down by the person property `install_source`. That covers `signed_up` and `purchase_completed`, and the server's `trial_started`, because the project copies person properties onto each event as it arrives. `signed_up` never waits for the answer. If the store hasn't answered by then, the event says `organic_or_unknown`, and the person (so every later event) gets the real source when it arrives. To count sign-ups by the source known today, use `pdi.person.properties.install_source` in SQL.

| Property | What it holds |
|---|---|
| `install_source` | `apple_search_ads` · `google_ads` · `campaign_link` (a Play link with a campaign name, below) · `organic_or_unknown` (everything else, and the first install while there is no answer yet) · `apple_ads_test` (Apple's made-up answer on a phone in Developer Mode: leave it out) |
| `install_campaign` | Apple: the campaign's number, as in Apple Ads. Android: the campaign name |
| `install_ad_group` | Apple: the ad group's number. Android: `utm_content` |
| `install_keyword` | Apple: the keyword's number, `none` when Search Match chose the ad. Android: `utm_term` |

- **All four are always written together,** with `none` for a detail the store didn't give. PostHog applies `$set_once` to each property on its own, so a gap could otherwise be filled by another install's answer.
- **Apple gives numbers, not names.** RevenueCat's charts show the names, once its Apple Ads integration is on.
- **Don't target Apple ads by age or gender.** Apple then answers "no ad" for every install from that ad group, and they count as `organic_or_unknown` ([Apple](https://developer.apple.com/documentation/adservices/aaattribution/attributiontoken())).
- **An iPhone install from one of our own links is `organic_or_unknown` here.** Apple doesn't tell the app; it reports those links in App Store Connect (below).
- **The first install wins.** That is the one that sends the account's `signed_up`. A second phone or a reinstall doesn't change it. If it has no answer yet (no signal, say), the account is `organic_or_unknown` until a later launch of that install gets one, for up to 10 launches. It stays `organic_or_unknown` if the person signs out or reinstalls before then.
- **Accounts whose `signed_up` didn't come from an app install with this feature** (older accounts, or a sign-up on the website) get the first answer any of their phones has, if Apple or Google still has one (Google keeps it for 90 days). Until then `install_source` is empty.
- **It is also empty** for an account made with usage sharing off (turned on again, a later launch fills it once the store has answered), and while the account's sign-up claim is still undecided (offline, or no profile row yet).
- With usage sharing off when the app opens, nothing is read or sent, to RevenueCat either. Turned off later, PostHog gets nothing more at once; Apple's and RevenueCat's part stops at the next launch.
- No tracking prompt is involved. Apple's token doesn't need one ([RevenueCat](https://www.revenuecat.com/docs/integrations/attribution/apple-search-ads), "does not require user consent"), and Apple says the answer "does not provide information that identifies a user or device" ([Apple Ads](https://ads.apple.com/app-store/help/reporting/0028-apple-ads-attribution-api)).

### Names for campaign links

Every link we put somewhere (website, press, QR code, Instagram bio) gets a name: **`channel_place`**, or `channel_place_detail` when there is more than one.

- Lowercase letters, digits and underscores, 30 characters at most (Apple's limit).
- Channels: `web`, `instagram`, `tiktok`, `reddit`, `press`, `email`, `qr`. Add one here before using it.
- One name per place, the same on both stores. Never reuse a name for something else, and never put a person's name in one.
- Examples: `instagram_bio`, `web_home`, `web_shared_wine`, `press_garden_gun`, `qr_tasting_jan27`.

| Store | Link |
|---|---|
| App Store | `https://apps.apple.com/app/apple-store/id6829230183?pt=<provider>&ct=instagram_bio&mt=8` |
| Google Play | `https://play.google.com/store/apps/details?id=com.northline.decanti&referrer=utm_source%3Dinstagram%26utm_campaign%3Dinstagram_bio` |

`pt` is our provider number, the same in every link. App Store Connect shows it the first time a campaign link is made (Analytics → Acquisition → Campaigns), which works only once the app has downloads.

### Installs by link and by source, from App Store Connect

For the weekly brief. It costs about a minute of Mac build time, so put it in the same file as that week's other `asc-ops` requests:

```json
[{"report": "installs", "app": "6829230183", "days": 7}]
```

`python3 scripts/asc/run.py <file>` prints first-time downloads and redownloads, without updates:

- **By source type** (App Store search, browse, web referrer, app referrer): the last 7 finished days. Apple finishes a day two days later, and search ads count as search.
- **By campaign link:** the newest finished week, which Apple publishes the Friday after it ends. Apple leaves out rows under 5 people and shifts the others by a few, so a small campaign can be missing. That is not zero.

It needs a one-time request to Apple first, which is a write and needs Matt's approval; until then the read says so and shows it. Apple stops making the files if nobody reads them for a long time.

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
8. **Scan failures:** `menu_scan_failed` and `shelf_scan_failed` by `reason`, next to `scan_returned` by `reason` and `result`. Any `cap` means the limit or a repeating fault needs a look.
9. **Free limit to purchase:** `free_limit_reached` → `paywall_viewed` → `purchase_completed`, by `kind`.
10. **Releases:** weekly users of `app_opened` by `app_version`.
11. **Trial to paid:** `trial_started` → `trial_converted`, with `trial_cancelled` alongside. Needs the `POSTHOG_KEY` function secret.
12. **Invites:** `invite_shared` per week next to `signed_up` where `referred = true`, then `friend_added`.
13. **Pushes that bring people back:** `push_opened` by `kind`, per week.
14. **How wines get added:** `wine_added` by `method`.
15. **Retention by kind of user:** PostHog's retention insight on `app_opened`, broken down by the person property `user_intent`. Do the same with the activation funnel and with `free_limit_reached` → `purchase_completed` to see which kind of user hits the wall and which pays. People who skipped the quiz have no `user_intent`: compare them too.
16. **What an ad or link brings:** `signed_up` → `trial_started` → `trial_converted`, broken down by the person property `install_source`, then by `install_campaign`. Leave out `apple_ads_test`. **The ad and link numbers in this funnel are a minimum:** a funnel takes its breakdown from its first step by default, and `signed_up` says `organic_or_unknown` when someone signed up before the store answered, so they show as that through the whole funnel. To count sign-ups by the source known today, use the person property named under [Where an install came from](#where-an-install-came-from) in a SQL insight.

The first ten are on the **Decanti launch** dashboard in PostHog. Add 11–16 once the events arrive.

## Store privacy labels

When analytics are on, declare in **App Store Connect → App Privacy**: *Usage Data → Product Interaction* and *Diagnostics → Crash Data*, linked to the user, used for *Analytics*, **not** used for tracking. For the install source, *Identifiers and Usage Data → Advertising Data* also gets the purpose *Analytics* (#538). In **Google Play → Data safety**: *App activity → App interactions* and *App info and performance → Crash logs*, collected, not shared, used for *Analytics*, optional (users can turn it off).
