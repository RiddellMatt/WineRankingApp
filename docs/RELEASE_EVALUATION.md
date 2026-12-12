# Release evaluation: 2026-12-12

A pass over the app before release: security, UI bugs, engagement, features and screen transitions. It covers only what can be fixed in code. Steps that only the owner can do are at the end, and only where they're new. Items already in `docs/SECURITY_AUDIT.md`, `docs/LAUNCH_READINESS.md` and `docs/OWNER_TODO.md` aren't repeated here.

**What I checked:**
- `npx tsc -b`, `npm test` (335 pass), `npm run lint` (0 errors, 14 warnings) and both builds;
- the live Supabase project: advisors, policies, grants, buckets, functions and the 11 deployed edge functions;
- PostHog errors for the last 30 days (one: "Share canceled");
- the app at 375×667 and 430×932 in the Red and White themes, with an automated pass for unlabelled and small controls;
- a read of the edge functions, the save path, navigation motion, sheets and native config.

**What I couldn't check:** the native tab bar, StoreKit, the camera, push and AdMob. They need a device.

**Effort:** S is under an hour, M is half a day, L is a day or more.

---

## 1. Fix before release

| # | Area | Finding | Evidence | Fix | Effort |
|---|---|---|---|---|---|
| 1 | Data loss | **A signed-in person who saves a wine with no signal loses it.** The error says "Saved on this phone, but you're offline", but nothing is written to the phone. Local storage is written only in device-only mode (`App.tsx:1354`). The wine stays in memory until the next refresh or relaunch, and the cloud copy then replaces it. Edits, favourites and deletes are lost the same way. | `persistWine` in `App.tsx:1616–1679`; `saveWines` is called only when `offlineMode` | Keep a per-account copy of the cellar in local storage, plus a queue of unsent changes (upsert or delete by wine id). Send the queue on launch, on `online` and on app resume. Merge it over the fetched cellar until it's sent. Show "Not synced yet" on queued rows. | M–L |
| 2 | Offline launch | **Opening the app with no signal shows the wrong cellar.** When the fetch fails, the app falls back to `loadWines()`, the device-only cellar. For most signed-in people that's empty, or a stale copy from before they signed in. In restaurants and wine cellars, where the app is used most, signal is often poor. | `App.tsx:920–925` | The per-account copy from #1 fixes this as well: on a failed fetch, show that copy. | Included in #1 |
| 3 | Privacy | **Deleting an account leaves the person's wine photos public.** `delete-account` clears `avatars`, `ai-scan-uploads` and `share-cards`, but not `wine-photos`. Wine photos are stored at `{uid}/{wineId}/{file}`, and `removeUserFolder` skips sub-folders, so adding the bucket alone isn't enough. Apple's guideline 5.1.1(v) and GDPR both expect deletion to cover user content. | `supabase/functions/delete-account/index.ts:7, 59–86`; `src/lib/winePhotos.ts:57` | Add `wine-photos` to the bucket list and make `removeUserFolder` recurse into folders (entries with `id === null`). Redeploy `delete-account`. | S |
| 4 | Security | **The security fixes from PR #295 aren't on the live database.** I checked directly. There's no `guard_activity_event`, no `pro_code_attempts` and no `wine_shares`, and `authenticated` can still read `profiles.email` and `signup_device_id`. The buckets still have no size or type limits. Until the migration is applied, findings 1–3 in `SECURITY_AUDIT.md`, including forged pushes to friends, are still open in production. The Pro-code guess limit also fails open, as designed. | SQL against the project: `guard_fn=0`, `tables=0`, `email_sel=true` | Apply `20261127_organic_shares.sql`, `20261212_pro_code_attempts.sql` and `20261213_security_audit_fixes.sql`. I can apply them with the Supabase tools if you say so. | S |

## 2. Security

| # | Severity | Finding | Fix | Effort |
|---|---|---|---|---|
| 5 | Medium | **AI scans can be farmed through guest accounts.** Each anonymous sign-in gets 2 free Gemini scans (`_shared/scanQuota.ts`). A script that keeps creating guests gets unlimited scans at your cost, because there's no overall cap. | Turn on CAPTCHA for anonymous sign-ins (Supabase supports Turnstile and hCaptcha; the token goes through `signInAnonymously`), and check the anonymous sign-in rate limit. As a backstop, add a daily cap in the server's scan reservation across all free and guest scans. When it's hit, return the "busy, try later" error and alert through `captureServerError`. | M |
| 6 | Medium | **`allowNavigation` lets `*.google.com`, `*.googleapis.com` and `*.supabase.co` load inside the app's WebView, with access to the native bridge.** `storage.googleapis.com` and any Supabase project's public storage host anyone's HTML. Google sign-in and Android Apple sign-in already use the system browser (`Browser.open`), so the WebView shouldn't need these. | Remove the list, or narrow it to the exact hosts a device test shows are needed. | S, plus a device test |
| 7 | Low | **Android `allowBackup="true"`** puts the Supabase session (Capacitor Preferences) into Google and adb backups. | Set `android:allowBackup="false"`, or add `dataExtractionRules` that leave out shared prefs. | S |
| 8 | Low | **Any account can take over a push token it knows.** `register-push-token` upserts on `token` alone. Device tokens are hard to obtain, so the risk is low, but the fix is one condition. | Update only when the token's `user_id` matches, or when the caller re-registers the same token after signing in. Or accept the risk and write it down. | S |
| 9 | Low | **The Supabase advisor shows 40 RLS policies that call `auth.uid()` once per row,** and 5 unindexed foreign keys. This isn't a security problem, but every friend-feed query pays for it as the data grows. | One migration that wraps the calls as `(select auth.uid())` and adds the 5 indexes. | S |
| 10 | Low | **Stale `checkout-success` and `checkout-cancel` deep-link hosts** from the Stripe era are still in the Android manifest. The app no longer handles them. | Remove them from `AndroidManifest.xml`, to cut down what deep links accept. | S |

## 3. UI bugs

| # | Screen | Bug | Fix | Effort |
|---|---|---|---|---|
| 11 | All tabs | **Switching tabs loses your place.** The effect at `App.tsx:440` sets `scrollTop = 0` on every view change. If you scroll down the cellar, check Stats and come back, you're at the top. iOS keeps each tab's scroll position. | Save `scrollTop` per tab when leaving and restore it when returning. Keep the reset for pushed pages only. | S |
| 12 | All tabs | **Tapping the current tab does nothing.** On iOS it scrolls to the top, or pops back to the tab's first page. | In the native tab-bar select handler (and the web tab bar): if `id === view`, scroll to top with smooth scrolling, or pop the pushed page with `popPage`. | S |
| 13 | Cellar, at 375×667 | **The list starts about 340pt down an iPhone SE screen.** The nav bar, Tried/Want to try toggle, stats row, a banner, search and the type chips all stack above it, so only two wines fit. | Let the stats row and chips scroll away with the list, keeping search pinned. Or show the year-recap and quiz banners only when the list is short. | M |
| 14 | Cellar | The "Your 2026 in wine" banner subtitle is cut off at 375 wide ("…places, r…"). | Allow two lines, or shorten it to "Your top bottles, grapes and places". | S |
| 15 | Cellar | The stats-row chips ("1 wine", "avg 9", top wine, "1 of 8 free") are buttons only 27pt tall. | Pad them to a 44pt touch area, using negative margin so the layout doesn't change. | S |
| 16 | Stats | The rating histogram bars are 30pt wide touch targets. | Make the touch area the full column with a pseudo-element. | S |
| 17 | Lint | 4 `exhaustive-deps` warnings in `App.tsx` and 9 `only-export-components` warnings. None is a live bug today (I read each effect), but they hide new ones. | Move the shared constants out of component files, and use `cloudUser?.id` in the 4 effects. | S |

## 4. Screen transitions

The motion system is good: tokens, reduced-motion support, sheet exit and drag-to-close, and push and pop on settings and a friend's cellar. These would make it feel native:

| # | Refinement | Why | Effort |
|---|---|---|---|
| 18 | **Keep the old page under the new one during a push.** Today the old page disappears at once and the new one slides over empty background. Use the View Transitions API (`document.startViewTransition`, in iOS 18 WebKit) to snapshot the old page and move it −30% while the new one comes in from the right. Keep today's animation where the API is missing. | The main "website in a frame" tell on every push | M |
| 19 | **Make swipe-back follow the finger.** `BackButton` fires on a threshold today, so the page jumps. Track `touchmove` and translate the content with the finger, then finish or cancel with the same curves. | iPhone users swipe back constantly, so they feel the difference at once | M |
| 20 | **Cross-fade the nav-bar title** when pushing or popping (150ms, `--dur-fast`). It swaps instantly while the content slides. | Small, and very visible | S |
| 21 | **Five sheets have no exit animation or drag-to-close:** `ImportHistorySheet`, `ShareWineCardSheet`, `UploadLocalWinesSheet`, `NotificationsBell` and `RankingPreferenceModal`. Use `useSheetDismiss` like the other ten. | Consistency: some sheets slide away and some vanish | S each |
| 22 | **Tab switches:** keep them instant, as iOS does, but fade in the first load of a lazy tab (ScanHub, Insights), so the blank `view-loading` frame doesn't flash. | Smooths the first open of Add and Stats | S |
| 23 | **Wine card to detail:** grow the tapped card into the detail sheet (View Transitions with a shared `view-transition-name` on the score and title) instead of a plain slide up. | A signature moment for the most-tapped thing in the app | M |

## 5. UI changes that could drive engagement

| # | Idea | Why it should work | Effort |
|---|---|---|---|
| 24 | **"How was it?" follow-up.** When a person saves a menu wine to Want to try or adds it from a scan, schedule a local notification for the next morning: "How was the Barolo? Rate it in 5 seconds". It opens a quick-rate sheet (a slider and Save). Needs `@capacitor/local-notifications`. | Turns a scan into a logged wine, and the third wine is where ranking starts to pay off (Growth #1) | M |
| 25 | **Quick-rate from the wine detail sheet.** Add "Had it again" (log another pour with a new score) next to Edit, instead of going through the full form. | Repeat logging is the cheapest habit to build | S–M |
| 26 | **Streak or weekly rhythm in the cellar header** ("3 weeks in a row"). `tastingRhythm.ts` already works it out; it only shows on the profile. | Puts a visible reason to log on the screen people open most | S |
| 27 | **Rank-change moments.** When a new wine moves into the top 3, say so in the toast ("New #2, ahead of Cloudy Bay"). RankReveal covers #1 only. | More shareable moments | S |
| 28 | **Empty Want to try:** show "Scan a menu to fill this" with a button, instead of an empty list. | Leads people to the headline feature | S |
| 29 | **Friday-evening "Out to dinner?" push** (opt-in). Growth #5 in `LAUNCH_READINESS.md`; not built yet. | One useful nudge a week | M (server cron plus a preference) |

## 6. Feature opportunities

| # | Feature | Notes | Effort |
|---|---|---|---|
| 30 | **"Pick 3 wines you've loved" onboarding** (Growth #1; not built). About 200 common bottles, picked after the quiz, then the rank reveal. | The highest-leverage growth item still open | M–L |
| 31 | **Home-screen widget:** "Your #1" or "Wines this month". Native WidgetKit code. | Good for retention, but not needed for 1.0 | L |
| 32 | **Siri or Shortcuts "Scan wine list"** (App Intent that opens the menu scan). | Gets people to the menu scan faster at the table | M |
| 33 | **Price-paid insights for Pro:** "best value under $30" from `bottle_price` and `glass_price`, which the app already stores. | Makes the Pro Stats page stronger | M |
| 34 | **Export a shareable "My top 10" list page** through `wine-share`, after its migration is applied. | Another way in for new users | M |

## 7. Other

- **Bundle:** the main chunk is 485 kB (154 kB gzipped), and `wishlist-*.js` is 259 kB. Three dynamic imports don't split because the same modules are also imported statically (`nativeTabBar`, `shareWineCardPresent`, `status-bar`), so remove or keep one of each. It's local on device, so this is about parse time, not download.
- **`publishWineShare`** calls `auth.getUser()`, a network round trip, before every share. `getSession()` is enough.
- **Foreground refresh:** `refreshSession()` runs on every app resume even when the token is fresh. This rotates refresh tokens needlessly and can race `autoRefreshToken`. Refresh only within about 5 minutes of `expires_at`.
- **The Auth server is capped at 10 database connections** (advisor). That's fine at launch; switch it to a percentage before you scale the instance.

## Owner steps (new ones only)

1. Say whether I should apply the three migrations in #4 to the live project, or apply them yourself in the SQL editor.
2. Supabase → Authentication → **Attack Protection**: turn on CAPTCHA (Turnstile), and check the anonymous sign-in rate limit, for #5. I'll wire the token into the app.
3. A device test after #6, Google and Apple sign-in on both platforms, and after #18 and #19 on an iPhone.

## Suggested order

1. **Before submission:** #1–4, #3's redeploy, #6, #11, #12, #21.
2. **First update:** #5, #13, #18–20, #24–26, #30.
3. **Later:** the rest.
