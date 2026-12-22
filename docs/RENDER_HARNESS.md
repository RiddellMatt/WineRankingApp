# Render harness

Opens the real app in Chromium with Supabase answered on this machine, so no role has to build its own fake backend (#424). It builds the mobile bundle fresh on every run (about 2 seconds, in `dist-harness/`, never `dist/`). Needs Playwright installed globally; it isn't in `package.json`.

No request leaves the machine: real keys in `.env.local` are ignored, and a request nothing answers is named and fails the run (exit code 1), even if the script itself says it passed.

## Screenshots

`node scripts/harness/shot.mjs` captures the cellar and prints the file's path. It saves the page's text beside the PNG, so two runs can be compared with `diff`.

| Flag | Values | Default |
|---|---|---|
| `--account` | `guest` (3 wines), `free` (every free limit reached), `pro` (24 wines) | `free` |
| `--theme` | `red`, `white`; stops if the page isn't in that theme | `red` |
| `--size` | `375x667`, `430x932` | `375x667` |
| `--text` | text size in percent; the phone stops at 150 | `100` |
| `--offline` | a cold start without signal | off |
| `--tabbar ios` | the iOS tab bar and its 83px inset | off |
| `--toast` | an app toast, held up until dismissed | off |
| `--paywall` | the Pro sheet with its price footer (guest or free) | off |
| `--out` | the PNG to write | a temp folder |

## Your own checks

```js
import { openApp, openPaywall, showToast } from '/path/to/repo/scripts/harness/index.mjs'

const page = await openApp({ account: 'pro', theme: 'white', size: '375x667', textScale: 150, tabBar: 'ios' })
await page.getByRole('navigation', { name: 'Tab bar' }).getByRole('button', { name: 'Add' }).click()
// ...any Playwright check...
await page.close() // the script ends once every page is closed
```

- **Going offline partway:** `await page.context().setOffline(true)`, and `false` to reconnect. The fake backend follows.
- **A toast over another screen:** call `showToast(page)` on the cellar, then go to the screen. It works under an open sheet too.
- **Your own data:** `routes` answers single requests. A scan has no default answer, so give it one:

  ```js
  routes: {
    'POST /functions/v1/scan-menu': { wines: [{ name: 'Plain Creek Pinot Noir', vintage: '2021', price: '$48' }], remaining: 3 },
    'GET /rest/v1/profiles': (request) => ({ status: 500, body: { message: 'down' } }), // return null to drop the connection
  }
  ```

  For another host, use the full URL as the key. `scripts/render-menu-cards.mjs` is a worked example.
- **An unmocked request:** if the app now uses a new table, function or column, add it to `scripts/harness/backend.mjs`.

`npm run harness:check` proves each state and prints a `HARNESS_CHECK PASS` line per check. Run it after changing the harness, or anything it leans on (the cellar's toast and paywall buttons, the offline banner, the Pro sheet).

## Known differences from a phone

A pass here isn't a pass on a phone. Say so in reports.

- **Pro sheet:** prices are the fallbacks in `src/config.ts`. There is no 14-day trial text, trial timeline or store name, so the real sheet is taller for someone who can start a trial. Buying and restoring always end in an error.
- **Engine:** Chromium, not the iPhone's WebKit. No status bar or notch inset, keyboard, haptics, ads, push, camera or native share sheet.
- **Tab bar:** a plain stand-in at the right height, on top of everything and with working tabs, not Apple's glass. At 375×667 it is stricter than the real phone: an iPhone SE has no home indicator, so its bar is 49px, not 83px. Without `--tabbar ios` you see the Android and web dock.
- **Motion:** runs with reduced motion on.
- **Clock and ids:** every run starts at noon in New York on 17 June 2026, then ticks. The December recap doesn't show.
- **Offline cold start:** today the cellar opens empty, because the app overwrites the phone's copy of it at launch. That is the app, not the harness. To see wines offline, open online and then call `setOffline(true)`.
- **Account:** the ranking question is answered and the taste quiz card skipped, so neither covers the cellar. There are no friends or activity.
- **Server rules:** the fake backend accepts any save. It doesn't enforce the free cap, row-level security or scan quotas.

## The switch in the Pro sheet

The store footer can't show in a browser, so `ProPaywallSheet.tsx` has a compile-time switch, `__HARNESS__`, that is true only for `vite build --mode harness`. It changes what the sheet draws and nothing about buying. `scripts/render-harness.test.ts` builds both bundles and fails if any of it reaches the mobile one.
