# Development plan: release prep

From `docs/RELEASE_EVALUATION.md` (the `#` numbers below are its item numbers). Phase 1 is the bug and security fixes to ship before release. Phase 2 is new features and enhancements for the first updates. Steps only the owner can do are in `docs/OWNER_TODO.md`.

**Status:** ✅ done in this branch · ⏳ needs an owner step (deploy, migration, device test) · ⬜ not started

## Phase 1: bug and security fixes

| # | Item | Status |
|---|---|---|
| 1, 2 | Offline saves and launch: per-account cellar copy on the phone, plus a queue of unsynced changes that sends on launch, reconnect and resume | ✅ |
| 3 | `delete-account` removes wine photos, including sub-folders | ✅ |
| 4 | Apply the share-link, Pro-code limit and security-audit migrations to the live project | ✅ applied 2026-12-12 |
| 5 | Daily cap on free and guest AI scans across all accounts | ✅ |
| 5 | CAPTCHA on anonymous sign-ins | ⏳ owner setting, then app wiring |
| 6 | Remove `allowNavigation` from the Capacitor config | ✅ ⏳ device test |
| 7 | Android `allowBackup="false"` | ✅ |
| 8 | Push tokens: another account can take over a saved token only with that install's secret (`_shared/pushTokenClaim.ts`) | ✅ ⏳ migration and redeploy after merge |
| 9 | RLS policies call `auth.uid()` once per query; index the 5 foreign keys | ✅ |
| 10 | Remove the Stripe-era deep-link hosts | ✅ |
| 11 | Each tab keeps its scroll position | ✅ |
| 12 | Tapping the current tab scrolls to the top, or goes back to the tab's first page | ✅ |
| 14 | Year-recap banner text fits at 375 wide | ✅ |
| 15, 16 | 44pt touch areas on the cellar stats chips and Stats histogram bars | Not needed: both already reach 44pt (an invisible `::after` layer on the chips; the bars sit edge to edge and are 44pt tall). The evaluation measured the visible box only |
| 17 | Lint warnings in `App.tsx`: the 4 effects key on the account id on purpose and now say so. The 9 fast-refresh warnings only affect development reloads and are left | ✅ |
| Other | Share links use the stored session; resume refreshes the session only near expiry | ✅ |

## Phase 2: features and enhancements

| # | Item | Status |
|---|---|---|
| 18 | The previous page stays visible under a push and shifts a little to the left (View Transitions, iOS 18+; older iOS keeps the slide-in) | ✅ ⏳ device check |
| 20 | Nav-bar title, avatar and Back cross-fade on push and pop | ✅ |
| 21 | Drag-to-close and slide-down exit on the share card, import and upload sheets. The ranking-preference choice is required, so it has no close, and Notifications is a dropdown, not a sheet | ✅ |
| 26 | A streak of 2+ weeks shows in the cellar summary, in place of the average (which is on Stats). The summary stays on one line; the top wine's name gives way first | ✅ |
| 27 | Rank reveal says "New #2 of 9 in your cellar" when a wine moves onto the podium, as well as for a new #1 | ✅ |
| 28 | An empty Want to try leads to the wine-list scan | ✅ |
| 25 | "Had it again" on a wine's details logs a pour dated today, without the form (`pour_logged` event) | ✅ |
| 19 | Swipe-back that follows the finger | Later: needs the old page's picture during the drag, which View Transitions can't scrub. Best done and tuned on a device |
| 22 | Fade in a lazy tab's first load | Later: small, and only visible on a slow first open |
| 13 | Shorter cellar header on small phones | Later: the summary now stays on one line, which helps. Collapsing the filter row on scroll needs a design pass |
| 24 | "How was it?" local notification after saving a menu wine | Later: needs `@capacitor/local-notifications`, a permission moment and a device test |
| 29 | Friday-evening "Out to dinner?" push | Later: server schedule and a preference |
| 30 | "Pick 3 wines you've loved" onboarding | Later: needs the bottle list and design |
| 23 | Wine card grows into the detail sheet | Later |
| 31, 32 | Home-screen widget, Siri shortcut | Later: native Swift |
| 33, 34 | Value insights for Pro, shareable top-10 page | Later |
