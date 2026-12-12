# Development plan: release prep

From `docs/RELEASE_EVALUATION.md` (the `#` numbers below are its item numbers). Phase 1 is the bug and security fixes to ship before release. Phase 2 is new features and enhancements for the first updates. Steps only the owner can do are in `docs/OWNER_TODO.md`.

**Status:** ✅ done in this branch · ⏳ needs an owner step (deploy, migration, device test) · ⬜ not started

## Phase 1: bug and security fixes

| # | Item | Status |
|---|---|---|
| 1, 2 | Offline saves and launch: per-account cellar copy on the phone, plus a queue of unsynced changes that sends on launch, reconnect and resume | ✅ |
| 3 | `delete-account` removes wine photos, including sub-folders | ✅ ⏳ redeploy |
| 4 | Apply the share-link, Pro-code limit and security-audit migrations to the live project | ⏳ owner |
| 5 | Daily cap on free and guest AI scans across all accounts | ✅ ⏳ migration and redeploy |
| 5 | CAPTCHA on anonymous sign-ins | ⏳ owner setting, then app wiring |
| 6 | Remove `allowNavigation` from the Capacitor config | ✅ ⏳ device test |
| 7 | Android `allowBackup="false"` | ✅ |
| 9 | RLS policies call `auth.uid()` once per query; index the 5 foreign keys | ✅ ⏳ migration |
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
| 21 | Drag-to-close and slide-out exit on the remaining sheets | see below |
| 20 | Nav-bar title cross-fade on push and pop | see below |
| 18 | Keep the previous page visible under a push | see below |
| 19 | Interactive swipe-back that follows the finger | see below |
| 22 | Fade in a lazy tab's first load | see below |
| 26 | Weekly streak in the cellar header | see below |
| 27 | "New #2 / #3" rank toasts | see below |
| 28 | Empty Want to try leads to the menu scan | see below |
| 25 | "Had it again" on the wine detail | see below |
| 13 | Shorter cellar header on small phones | see below |
| 24 | "How was it?" local notification after saving a menu wine | later: needs a native plugin and a device test |
| 29 | Friday-evening "Out to dinner?" push | later: server schedule and a preference |
| 30 | "Pick 3 wines you've loved" onboarding | later: needs the bottle list and design |
| 23 | Wine card grows into the detail sheet | later |
| 31, 32 | Home-screen widget, Siri shortcut | later: native Swift |
| 33, 34 | Value insights for Pro, shareable top-10 page | later |
