# Render harness

Opens the real app in Chromium with Supabase answered on this machine, so no role has to build its own fake backend (#424). It builds the mobile bundle fresh on every run (about 2 seconds, in `dist-harness/`, never `dist/`). Needs Playwright installed globally; it isn't in `package.json`.

No request leaves the machine: real keys in `.env.local` are ignored, and a request nothing answers is named and fails the run (exit code 1), even if the script itself says it passed.

**Apple's logo:** run `node scripts/fetch-apple-sign-in-logo.mjs` once in a new checkout or worktree. The logo is licensed, so it isn't in this public repo. Without it every run warns and the Apple button says "LOGO MISSING": don't judge that button until it's fetched. Keep renders that show it out of the repo.

## Screenshots

`node scripts/harness/shot.mjs` captures the cellar and prints where it saved the PNG and the page's text, so two runs can be compared with `diff`. `--help` lists the flags.

| Flag | Values | Default |
|---|---|---|
| `--account` | `guest` (3 wines), `free` (every free limit reached), `pro` (24 wines), `signed-out` (the welcome screen; "Try it first" makes an empty guest) | `free` |
| `--theme` | `red`, `white`; stops if the page isn't in that theme | `red` |
| `--size` | `375x667`, `430x932` | `375x667` |
| `--text` | text size in percent, 87.5 to 150 (the app's range) | `100` |
| `--offline` | a cold start without signal | off |
| `--tabbar ios` | the iOS tab bar and its 83px inset | off |
| `--toast` | an app toast, held up until dismissed | off |
| `--paywall` | the Pro sheet with its price footer (guest or free) | off |
| `--out` | the PNG to write | a new temp folder each run |

## Your own checks

```js
import { openApp, openPaywall, showToast } from '/path/to/repo/scripts/harness/index.mjs'

const page = await openApp({ account: 'pro', theme: 'white', size: '375x667', textScale: 150, tabBar: 'ios' })
await page.getByRole('navigation', { name: 'Tab bar' }).getByRole('button', { name: 'Add' }).click()
// ...any Playwright check...
await page.close() // the script ends once every page is closed
```

- **Covered by the tab bar:** a control can be on screen and still sit under the bar. `isUnderTabBar(locator)` says whether it does, and `assertClearOfTabBar(locator)` throws with how far. Both look at the page as it is scrolled now, and need `tabBar: 'ios'`:

  ```js
  const restore = page.getByRole('button', { name: 'Restore purchases' })
  await assertClearOfTabBar(restore) // or: if (await isUnderTabBar(restore)) ...
  ```

- **Controls near the bottom, or anything new that is sticky or solid:** check by pixels (hidden against shown) and by hit tests, with a toast and the Pro sheet's footer. Each alone missed a fault (#443, #410).
- **Waiting:** wait for the thing being checked, never for a set time; a busier machine breaks the timed ones (PR #906).
- **Text past the app's range:** `openApp` refuses it. A stress test can pass `textBeyondPhone: true`, but what it shows can't happen on a phone.
- **Going offline partway:** `await page.context().setOffline(true)`, and `false` to reconnect. The fake backend follows.
- **Signed out:** `openApp({ account: 'signed-out' })` waits for the welcome screen. Anonymous sign-up is answered; a reset email isn't, and a form sign-up only with the routes below. Apple and Google end in "work in the Decanti app", because this is a browser (but see `phone` below).
- **Email sign-up and a guest's save by email** (#931): `const mail = confirmEmail()` from `scripts/harness/confirmEmail.mjs`, then `openApp({ account: 'signed-out', routes: mail.routes })`. For a guest pass `user: createBackend({ account: 'guest' }).session().user`. `on: false` is "Confirm email" switched off, `mail.code(address)` the last code sent, `mail.minute()` lets another be sent (`mail.wait(20)` is 20 seconds), `taken` lists addresses with an account, and `mail.next` sets one answer. It follows the rules in Supabase's own code; it isn't the live project.
- **A session that ran out:** `await expireSession(page)`, then `page.reload()`. Offline, or with the sign-in server failing through `routes`, that reload opens the account's saved cellar with nothing sent for it (#452). The saved session is put in the storage once, on the first load, so a relaunch finds what the app left there.
- **What the app sends for an account:** every request to its tables, photos, functions or `/auth/v1/user` is checked. One with the public key or a token that ran out is named and fails the run, offline too (#452). `isAccountData(url)` says whether a request is one of these.
- **A second person:** `openApp({ account: 'guest', emailAccount: 'pro' })` makes any email and password open someone else's account, with their own id (`SECOND_USER_ID` in `backend.mjs`) and wines.
- **A toast over another screen:** call `showToast(page)` on the cellar, then go to the screen. It works under an open sheet too.
- **Before the first AI scan:** accounts here have allowed AI scans, so a scan runs at once. `openApp({ aiScan: 'unset' })` asks first, as for a new account, and `'off'` is someone who said no (#616). The `emailAccount` person has not been asked.
- **Analytics events:** `openApp({ events: true })` swaps in `scripts/harness/posthog.ts`: analytics is on, nothing is sent, and `window.harnessEvents` lists each `{ name, props }` captured since the page loaded, to count what a tap records.
- **A store that says yes:** `openApp({ store: true })` swaps in `scripts/harness/store.ts`: restoring from the Pro sheet succeeds and linking it to the account doesn't. The launch's store check can't be asked, unless the page has a `harnessReconcile` function (`page.exposeFunction`) that answers `'confirmed'` (or true), `'unconfirmed'` (subscribed, but the server doesn't have it) or `'inactive'`. It isn't RevenueCat, so it proves only what the app does with the answer. To buy, add `phone: 'ios'`. With `window.harnessStoreHold = true` in the page, a purchase or restore stays open until `window.harnessStoreEnd()`, `harnessStoreEnd('message')` to fail it, or `harnessStoreEnd(null)` to close it without buying. Give the page a `harnessStoreLink` function to link the purchase to the account (mark the profile Pro in it); `withImport` in `check-helpers.mjs` does both, with a database that keeps the free cap (#877): its `add(n)` puts one of the file's wines in the cellar as another phone would, and `before` sees each request for the wines first. `window.harnessStoreCalls` lists the purchases and restores made since the page loaded.
- **The iPhone's own tab bar:** `tabBar: 'ios', nativeTabs: true` swaps in `scripts/harness/tabBar.ts` for `src/lib/nativeTabBar.ts`: the app draws no dock, the bar highlights the tapped tab by itself, and only the app can put it back. Use it for what a tab tap does; `.tabs-dock` isn't there.
- **A phone's sign-in browser:** `openApp({ phone: 'ios' })`, or `'android'`, swaps in `scripts/harness/phone.ts`: the app thinks it runs on that phone, and Apple and Google go through a stand-in browser that opens nothing (#458). Then:

  ```js
  await openedInBrowser(page) // the addresses opened so far
  await closeBrowser(page) // the person closes it: the app hears `browserFinished`
  await finishSignIn(page) // the redirect opens the app; also after closeBrowser, as a late one
  await finishSignIn(page, { error: 'Identity is already linked to another user' })
  ```

  The installed build is 100; `build: '99'` changes it, and `null` makes it unreadable. The file that says which builds are too old allows any: answer `GET https://decantiwine.com/app-version.json` in `routes` to show "Time to update" (#454). A link that leaves the app, such as its store button, is noted in `openedInBrowser` and opens nothing.

  `shareFile(page, { name, buffer })` hands the app a file from another app, as iOS does (#940): a copy with a `file://` address, told through `appUrlOpen`. `{ cold: true }` starts the app with it (`getLaunchUrl` then gives it too, as on a phone), `{ gone: true }` makes it unreadable, and `sharedCopies(page)` lists the copies not deleted yet. Only these files go through the stand-in; the rest of Filesystem is the browser's.

  `privacyOptions: 'REQUIRED'` (or `'UNKNOWN'`; the default is `'NOT_REQUIRED'`) is what Google's SDK says about Ad privacy choices, and shows that row in More. Its form is a stand-in: `window.harnessPhone.privacyForms` counts how often it was opened, and `endPrivacyForm()` closes it, or fails it with an error message (#558).

  `ads: 'eea'` or `'other'` makes the phone a fresh install that runs ads, in or outside the EEA. None are drawn: `window.harnessPhone.adCalls` lists the consent forms, tracking prompts and banners the app asked for. Google's consent check takes 400 ms (#558).

  Saving a guest keeps their id; any other sign-in opens the `emailAccount` person, so pass one. Apple takes the browser way, as on Android and older iOS builds, unless you pass `appleSheet: true`: then `window.harnessPhone.appleSheets` lists what each sheet was asked for, and `endAppleSheet(answer)` ends the one that is up, or closes it without an answer (#615). `appleLogin: true` gives the account an Apple login, `googleLogin: true` a Google one. The rest of the phone stays the browser's: no ads, push or native tab bar, and a "Keyboard plugin is not implemented" page error on each load. It proves what the app does with these events, not when a real phone sends them.
- **Your own data:** `routes` answers single requests. A scan has no default answer, so give it one:

  ```js
  routes: {
    'POST /functions/v1/scan-menu': { wines: [{ name: 'Plain Creek Pinot Noir', vintage: '2021', price: '$48' }], remaining: 3 },
    'GET /rest/v1/profiles': (request) => ({ status: 500, body: { message: 'down' } }), // return null to drop the connection, undefined for the usual answer
  }
  ```

  For another host, use the full URL as the key. `scripts/render-menu-cards.mjs` is a worked example. To change the rows of the stand-in's own wines answer, use `withRows(answer, rows)` from `backend.mjs`: the app checks the rows against the answer's count (#900).
- **Pictures of only the app:** `tabBar: 'ios-empty'` lays the app out for the iOS tab bar but draws no stand-in, and `pixelRatio` sets the pixels per CSS px. The store screenshots use both, at their own sizes (`docs/store/SCREENSHOTS.md`). `pageErrors(page)` and `unansweredRequests()` say what has gone wrong so far.
- **An unmocked request:** if the app now uses a new table, function or column, add it to `scripts/harness/backend.mjs`. The one other service answered there is the place search, which finds nothing; for places, answer `GET https://photon.komoot.io/api/` in `routes`.

`npm run harness:check` proves each state and prints a `HARNESS_CHECK PASS` line per check; `npm run harness:check -- plan toast` runs just the checks with "plan" or "toast" in their file name or title. Each check is a file in `scripts/harness/checks/`; what they share is in `scripts/harness/check-helpers.mjs`. Run it after changing the harness, or anything it leans on (the cellar's toast and paywall buttons, the offline banner, the Pro sheet, the ways in on the welcome screen, the browser sign-in, opening without a connection). A full run takes about 14 minutes, four checks at a time (`--jobs <n>` changes that). While you work, run only the checks your change touches: the full run is done once per pull request, by the main session, before the gate.

### On GitHub

The full run can happen on GitHub's machines instead (`.github/workflows/harness.yml`), so a session can carry on meanwhile. Once the pull request's commit is final, run this as a background command. It adds the label `run:harness`, waits, and ends with the result, which wakes the session:

```bash
P=<number>; R=repos/RiddellMatt/WineRankingApp; T=$(date -u -d '1 minute ago' +%FT%TZ)
H=$(gh api $R/pulls/$P --jq .head.sha); gh api $R/issues/$P/labels -f 'labels[]=run:harness' --silent
for i in $(seq 80); do s=$(gh api "$R/actions/workflows/harness.yml/runs?head_sha=$H" --jq "[.workflow_runs[]|select(.created_at>=\"$T\" and .status==\"completed\" and .conclusion!=\"skipped\")][0]|select(.)|.conclusion+\" \"+.html_url"); [ -n "$s" ] && break; sleep 30; done
echo "harness: ${s:-no result after 40 minutes, look at it}"
```

Don't add the label alone and wait for a pull request notice: on 2026-12-31, two runs that started after CI had passed, and passed too, sent none, and one shift sat idle for an hour.

It tests the pull request merged with `main`, in eight parts. For another run, take the label off first.

The result is the check named `harness` on the commit. Adding any other label later leaves skipped `harness` and `part` entries beside it: read the newest one that wasn't skipped. A failure is treated like any other: run that check alone here, and on `main`.

**The switch** is the repository variable `HARNESS_ON_GITHUB` (on GitHub: Settings, Secrets and variables, Actions, Variables). Only Matt can change it.

| Value | On GitHub |
|---|---|
| not set | On while the repo is public, when it is free. Turns itself off when the repo goes private |
| `on` | Always on. Costs money in a private repo |
| `off` | Always off |

When it is off, the label only leaves skipped entries, which cost nothing. The main session then runs `npm run harness:check` itself, as before.

When you add a check:

- **Move the page's clock; don't wait in real time or set a tight time limit.** `use-another-account-asks-first` first waited for real: it took 3.5 minutes and failed on a busy machine while the app was right (#470). Moving the clock cut it to 42 seconds.
- **Break the code on purpose once** and see the check fail.
- **Give it its own file** in `scripts/harness/checks/`, named for what it proves, exporting `name` and `check`. No numbers: two pull requests used to pick the same one and conflict. Put a helper in `check-helpers.mjs` only when a second check needs it.

## Known differences from a phone

A pass here isn't a pass on a phone. Say so in reports.

- **Pro sheet:** prices are the fallbacks in `src/config.ts`. There is no 14-day trial text, trial timeline or store name, so the real sheet is taller for someone who can start a trial. Nothing can be bought (but see `store: true` above): for a free account, buying and restoring end in an error; for a guest, both open the "Save your account" sheet, as on a phone.
- **Engine:** Chromium, not the iPhone's WebKit. No status bar or notch inset, keyboard (`pretendKeyboard(page)` in `check-helpers.mjs` covers the bottom 260 px while a field has the focus), haptics, ads, push, camera or native share sheet. On a phone, free accounts also lose room to the ad banner.
- **Tab bar:** a plain, opaque stand-in, on top of everything and with working tabs, not Apple's glass. It has no icons, so Stats shows no lock. It is 83px, the height on a Face ID iPhone. An iPhone SE (375×667) has no home indicator, so its real bar is 49px and the stand-in is stricter there. Without `--tabbar ios` you see the Android and web dock.
- **Motion:** runs with reduced motion on, so it can't see a bug inside an animation. When a change waits on, or can be interrupted by, a slide or a swipe back, add a case with motion on (#649).
- **Clock and ids:** every run starts at noon in New York on 17 June 2026, then ticks. The December recap doesn't show.
- **Offline cold start:** the app is opened once online, then again without signal, so the cellar shows the copy saved on the phone. With `--offline` the sign-in token is fresh; call `expireSession` for one that ran out, as on a phone an hour later.
- **Account:** the ranking question is answered and the taste quiz card skipped, so neither covers the cellar. There are no friends or activity; `checks/friend-lookup-limit.mjs` shows how to add some through `routes`.
- **Server rules:** the fake backend accepts any save, and gives at most 1,000 wines per request, as Supabase does by default (#900). It doesn't enforce the free cap, row-level security or scan quotas.

## The switch in the Pro sheet

The store footer can't show in a browser, so `ProPaywallSheet.tsx` has a compile-time switch, `__HARNESS__`, that is true only for `vite build --mode harness`. It changes what the sheet draws and nothing about buying. `scripts/render-harness.test.ts` builds both bundles and fails if any of it reaches the mobile one. The stand-in store and phone aren't in `src/` at all: `vite.config.ts` swaps them in only for `--mode harness` with `HARNESS_STORE=1` or `HARNESS_PHONE=1`, which `openApp` sets, and the same test checks that the phone reaches neither the mobile nor the website bundle with both set. It proves the marker is absent from the mobile bundle as built by the repo's scripts, not that no other command or setting could build it in.
