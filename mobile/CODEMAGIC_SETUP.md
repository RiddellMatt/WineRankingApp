# Codemagic — iOS TestFlight without a Mac

Decanti uses **Codemagic** cloud Mac builders to produce signed iOS IPAs and upload them to **TestFlight**. You can develop on Windows/Android Studio and still ship to the App Store.

Android Play Store builds are optional in the same `codemagic.yaml` (second workflow).

## What you need

| Item | Cost | Purpose |
|------|------|---------|
| [Apple Developer Program](https://developer.apple.com/programs/) | $99/yr | App Store + TestFlight |
| [Codemagic account](https://codemagic.io/) | Free tier available | Cloud Mac CI |
| App Store Connect app record | — | Bundle ID `com.northline.decanti` |

> **Pro is an in-app purchase.** iOS uses StoreKit and Android uses Google Play Billing, both through RevenueCat. Without the RevenueCat key a build says purchases are unavailable.

## 1. Apple Developer + App Store Connect

1. Enroll in the Apple Developer Program.
2. **Certificates, Identifiers & Profiles → Identifiers** — register App ID `com.northline.decanti`.
3. Enable **Sign in with Apple** on the App ID (required when offering Google sign-in). Full Supabase + Services ID steps: [APPLE_SIGN_IN.md](./APPLE_SIGN_IN.md).
4. **App Store Connect → Apps → +** — create **Decanti** with bundle ID `com.northline.decanti`.
5. Note the numeric **Apple ID** (General → App Information). Update `APP_STORE_APPLE_ID` in `codemagic.yaml`.
6. **TestFlight → Internal Testing** — create a group (e.g. **Internal Testers**) and add testers. Internal groups receive builds automatically; do not list them under `beta_groups` in `codemagic.yaml` (Apple rejects explicit assignment).

## 2. App Store Connect API key (for Codemagic)

1. App Store Connect → **Users and Access → Integrations → App Store Connect API**.
2. Generate a key with **App Manager** access. Download the `.p8` file once.
3. Save **Issuer ID**, **Key ID**, and the `.p8` file.

## 3. Connect the repo to Codemagic

1. Codemagic → **Add application** → connect `RiddellMatt/WineRankingApp`.
2. Codemagic detects `codemagic.yaml` on the default branch after merge.

## 4. Codemagic Team settings

### App Store Connect integration

Team settings → **Team integrations → Developer Portal → Manage keys**:

| Field | Value |
|-------|--------|
| Key name | `decanti_asc` (must match `codemagic.yaml`) |
| Issuer ID | from App Store Connect |
| Key ID | from App Store Connect |
| .p8 file | downloaded API key |

### iOS code signing (automatic)

Team settings → **codemagic.yaml settings → Code signing identities**:

1. **iOS certificates** → **Generate certificate** → type **Apple Distribution**, API key `decanti_asc`.
2. **iOS provisioning profiles** → **Fetch profiles** → select **App Store** profile for `com.northline.decanti`.

Codemagic matches `distribution_type: app_store` and `bundle_identifier` from `codemagic.yaml` — no manual profile references needed in the YAML.

### Environment variable group: `decanti_env`

Team settings → **Environment variables** → group `decanti_env`:

| Variable | Value |
|----------|--------|
| `VITE_SUPABASE_URL` | `https://wqkllahjpusemdpznxfb.supabase.co` |
| `VITE_SUPABASE_ANON_KEY` | your Supabase anon key |

Mark both as **Secure**.

### Supabase redirect URL (native app)

Dashboard → **Authentication → URL Configuration** — ensure this is listed:

```
com.northline.decanti://login-callback
https://decantiwine.com/login-callback.html
```

### Apple's sign-in logo

Every workflow that builds the app starts with `node scripts/fetch-apple-sign-in-logo.mjs`, which downloads Apple's logo from Apple into a git-ignored folder. It needs only Node and curl, on Mac or Linux. The files are licensed and this repo is public, so they are never committed.

- **The fetch step fails:** Apple's server didn't answer (run it again), or the message says the download has changed. Then nothing is saved: read the new licence, look at the new logos, and update `scripts/apple-sign-in-logo.json`. If the licence changed, Matt has to accept it first.
- **The web build says the logo is missing:** the app can't be built into `dist/` without it. Run the command above.

## 5. First iOS build

1. Merge `codemagic.yaml` to `main`. Builds never start on push: neither store workflow has a `triggering` block.
2. Ask Claude for a build (it runs `python3 scripts/codemagic/native_checks.py testflight --branch main`, which passes the spend guard first), or open the **iOS TestFlight** workflow → **Start new build**.
3. On success, the IPA uploads to App Store Connect → **TestFlight**. Before that, `scripts/codemagic/check_ios_links.py` fails the build if the app, or anything inside it, strongly links to a library that the oldest iOS it is offered to doesn't have, such as `SwiftUICore`: iOS would stop it at launch there (#627). It also fails if it can't read the app. The step's log names the library (`native_checks.py fetch <build-id>`). Its list is short on purpose, so a PASS doesn't show that the app starts on an old iPhone.
4. Add yourself as an internal tester in App Store Connect → install via the TestFlight app on iPhone.

Test **Continue with Google** on the TestFlight build (uses the native deep link).

## 6. Optional — Android Play internal track

Only needed if you want Codemagic to upload AABs (you can also build locally in Android Studio).

1. Create a Play Console app with package `com.northline.decanti`.
2. Create a Google Cloud service account with Play Console API access; download JSON credentials.
3. Codemagic → environment group `google_play` → variable `GOOGLE_PLAY_SERVICE_ACCOUNT_CREDENTIALS` (paste JSON, secure).
4. Generate/upload a release keystore under **Code signing identities → Android keystores**, reference name `decanti_keystore`.

Then run the **Android Play internal track** workflow.

## 7. Simulator and emulator checks (`ios-sim-screens`, `android-emu-screens`)

Two hand-started workflows run the app in screenshot mode (`VITE_SCREENSHOT_MODE=1`, `src/lib/screenshotMode.ts`) on a simulated phone and save screenshots, so a change can be checked in the real native engine without a phone. No signing, no upload, nothing reaches TestFlight or Play. Without Supabase keys the app runs on the phone alone with a sample cellar, so nothing touches real data. Two starts have no sample: `first-run` and `welcome`, below.

- **`ios-sim-screens`** (Mac, iOS simulator, `scripts/sim-screenshots.sh`): about 8–12 build minutes on one iPhone (iPhone SE by default); stops at 20 minutes. Codemagic's `xcode: latest` image has only iOS 27 runtimes, which have **no iPhone SE** (build 6b2e05ee33f0fcfcefc6441b fell back to an iPhone 17e, 390×844). Runs of the older screens (`cellar add recap toasts`), `ocr`, `ocr-plain` and `launch` still fall back, and name the device in `screenshots/devices.log` as a `SUBSTITUTE`. Flows, `SIM_TEXT_SIZES` and the sample screens never do: they stop before the app is built. For a real SE add `SIM_RUNTIME=26.5` ("Older iOS", below). The run fails if no device ran or no screenshots were taken.
  - **No deep links on iOS.** On current iOS, `xcrun simctl openurl` with the app's scheme stops at an **"Open in "Decanti"?"** alert, so the link never reaches the app (build 6b25ba8ed60a4609ca48efb5 captured that alert over the cellar instead of the check). Each screen gets its own launch instead: the script writes the screen's name to `Documents/screenshot-start.txt` in the app's data container (`simctl get_app_container`), launches with `simctl launch --terminate-running-process`, and the app opens that screen itself (`src/lib/screenshotEvidence.ts`). A build for an OCR run also bakes in `VITE_SCREENSHOT_START=ocr`, so the check opens even without the file.
  - **Evidence, not just screenshots.** The app logs `DECANTI_SCREEN opened=<screen>` and the `DECANTI_OCR_CHECK` lines to its stdout (captured with `simctl launch --stdout/--stderr`, `NSUnbufferedIO=YES`) and to `Documents/screenshot-log.txt`; the script reads both. Don't count on a Release build (`SIM_CONFIGURATION`) printing to stdout: the first one did (build 6b2e74ddf93469881271b7e0), but Capacitor is meant to log only in debug builds, so there the file is the source that counts. A screen that never logs that it opened fails the run, since its screenshot may show another screen (`launch` only warns).
  - **A crash fails the run and says why.** The app's process must still be running after each screen, and must be the same one before and after each flow, since Maestro would start a dead app again and the flow could pass. If it quit, the run gives the reason: the loader's own words from stderr (`dyld: Library not loaded: ...`) or, failing that, iOS's crash report, kept as `screenshots/<name>-crash.log`. An app behind a system prompt or another app is still running, so that is no failure. No flow restarts the app; one that did would need its own rule in `run_flow`. This doesn't see the web page's own process ending while the app stays up.
- **`android-emu-screens`** (Linux `linux_x2`, Android emulator, `scripts/emu-screenshots.sh`): builds a debug APK, boots the preinstalled `emulator` AVD (also `emulator-35`, `emulator-36`) and sends the same deep links straight to `MainActivity`. Gives up if the emulator hasn't booted within 5 minutes (`BOOT_TIMEOUT`, printing the end of the emulator log); the build stops at 20 minutes. Codemagic offers Linux machines only to teams with billing enabled.
- **Never on push.** No workflow in `codemagic.yaml` has a trigger, the store builds included. When Claude may start them without asking (the per-feature minute budget) is in `CLAUDE.md`.

### Screens and variables

| Variable | Workflow | Default | Notes |
| --- | --- | --- | --- |
| `SIM_SCREENS` | iOS | `cellar add recap toasts` | Any of those, the sample screens below, `ocr` (SIMD core, then plain), `ocr-plain` (plain only) and `launch` (a video of a cold launch, below). `none` runs only the flows. |
| `SIM_TEXT_SIZES` | iOS | off | The phone's text size, by its `simctl` name; several take turns ("Larger text", below). |
| `SIM_FLOWS` | iOS | off | Real taps, by name ("Real taps", below). |
| `SIM_RUNTIME` | iOS | newest | An older iOS, such as `16.4` ("Older iOS", below). |
| `SIM_CONFIGURATION` | iOS | `Debug` (`Release` on `ios-sim-old`) | How the app is built. `Release` is the store's configuration, with no console lines in `app-console.log`; `Debug` has them, and `SIM_STILLS` needs it. |
| `SERVER_PORT`, `REACH_WAIT` | iOS | `8787`, `40` | The stand-in server's port, and seconds for the app to say whether it reached it ("A first run with a server", below). |
| `BOOT_WAIT`, `FLOW_WAIT`, `PHOTO_WAIT` | iOS | `300`, `240`, `90` | Seconds before a simulator that won't boot, a stuck flow, or a photo library that doesn't take a flow's picture, is stopped. |
| `SIM_STILLS` | iOS | off | With `launch` only: stills this many seconds after each launch (`"3 6 9"`; each launch lasts at least until the last one) and a timeline of the app's console ("A crash at launch", below). |
| `OPEN_WAIT` | iOS | `45` | Seconds to wait for a screen to say it opened. A crashed app never does, so lower it for that check. |
| `SIM_APPEARANCES` | iOS | `light dark` | `light` halves an OCR-only run. |
| `SIM_DEVICES` | iOS | `iPhone SE` | `iPhone SE\|Pro Max` adds the large phone (a few more minutes). A missing device is created. If it can't be, flows, text sizes and sample screens stop; the older screens, `ocr` and `launch` skip it, or use the smallest iPhone in place of an SE. |
| `EMU_SCREENS` | Android | `ocr` | The same screen names as iOS. Android passes deep links without asking, so this workflow still uses them. |
| `EMU_AVD` | Android | `emulator` | `emulator-35` or `emulator-36` for a specific Android version. |
| `EMU_APPEARANCES` | Android | `light` | `light dark` for both. |

The profile needs a signed-in account, so it isn't a screen here.

### Sample screens (iOS)

The app's own screens with sample data (`src/screenshot/sampleScreens.ts`, left out of normal builds). Each logs `DECANTI_SCREEN opened=<name>` only once it is on top, after the launch overlay has gone.

| Name | Shows |
| --- | --- |
| `menu` | Menu-scan results: $18 / $72, $48, $64 and $185, "Typical ..." lines, and a wine with no type |
| `menu-save` | The save form for that last wine |
| `pro` | The Pro sheet. This build has no store keys, so it has no prices, plans or trial, only "Purchases are unavailable in this build." |
| `share` | The share sheet |
| `after-save` | What follows saving a wine with no rating |
| `rank` | What follows saving a rated wine: its place in the cellar |
| `wine` | A wine's details |
| `ranking` | The ranking-preference question, unanswered |
| `shop` | The 21+ question before Wine-Searcher opens |
| `badge-tiers` | The badge tiers, without the profile they open from, which needs an account |
| `quiz` | The taste quiz, answered as far as the grape question |

### A first run (`first-run`, iOS)

The start screen `first-run` seeds nothing and answers nothing (`src/screenshot/startCellar.ts`), so the app opens as it does for a new person **with no server**: launch screen, then an empty cellar with its example. It is chosen at launch like any other start, so one build serves both kinds of flow. It is for flows only (`# fresh: yes` reinstalls the app first); `SIM_SCREENS=first-run` is refused, because the screen before it would leave its wines behind.

What a new person of the store app also meets, and this build doesn't show:

- the welcome screen, "Try it first" and the anonymous account it makes on the server, or any other sign-in. The app skips all of it when it has no server; `guest-first-run`, next, has a stand-in for one;
- the Social tab, and anything saved to or loaded from an account;
- the ad consent form, the App Tracking question and the "Time to update" check, which screenshot builds leave out.

### A first run with a server (`guest-first-run`, iOS)

The real first run of someone new (#519, #648): the welcome screen, "Try it first, no account needed", iOS's question about notifications (answered "Don't Allow"), an empty cellar, and a first wine that reaches the server once. The server is a stand-in, `scripts/harness/standIn.mjs`: the browser checks' pretend Supabase as a small HTTP server on the build machine, at `127.0.0.1` only, which is also where the simulator's apps run. Everyone and every key in it is made up. No real key is in the build, and nothing reaches the real project.

- **A build of its own.** A flow with `# server: yes` gets a copy of the simulator app with a second web bundle (`scripts/stand-in-bundle.sh`); Xcode builds once. Every other flow and screen keeps the app without a server, so `first-run` and `guest-first-run` fit one run and neither changes the other. The app has the address only with both `VITE_SCREENSHOT_MODE=1` and `VITE_TEST_SERVER=http://127.0.0.1:<port>` (`src/lib/testServer.ts`). The store build fails if the finished app has that address, its key or a network exception (`check_ios_links.py`). The Android store build has no such check.
- **First, whether the app may talk to it.** Right after the simulator boots, the app asks the server one question and both sides are read: `DECANTI_DATA PASS check=server-reached` from the app, `DECANTI_SERVER_CHECK PASS name=connection` from the server, then one line, `DECANTI_SERVER_REACH PASS|FAIL exception=<key>`. If it fails, that line says how far the question got (nothing arrived, only the web view's permission request, or the answer was kept from the app), iOS's own log lines are in `<device>-server-reached-<key>-system.log`, and the flow is failed unrun, while flows without a server still run. It is tried without an exception, then with `NSAllowsLocalNetworking`, which goes into that run's copy of the app only: Apple's documentation says iOS 10 to 16 need none for an IP address, and iOS 17 and later do. A FAIL line for `exception=none` followed by a PASS is therefore normal there.
- **Then both sides again.** After the taps, the server gives its own verdict, from what it received:

```
DECANTI_SERVER_CHECK PASS name=guest-first-run origin=capacitor://localhost requests=25 preflights=20 guests=1 wines=1 unknown=0 sockets-refused=0
```

One guest made, one wine received once, with its type, and theirs, no request the server doesn't know, nothing asked for without the guest's token, and nobody else's wines read or profile changed. It waits 2 more seconds for a second copy. The same question is asked before the first tap and has to fail then ("Before the first tap" in the step log), so each run also shows the verdict failing on the simulator. The flow fails without that line, and `native_checks.py` prints `NO EVIDENCE`. Every request is in `screenshots/server.log`. A request it doesn't know is new in the app: teach it to `scripts/harness/backend.mjs`.

### A server that misbehaves (`save-no-answer`, `expired-guest`, `relaunch-unreachable`, iOS)

These flows make the stand-in server behave badly and look at what the app does and what reached the server (#648). A flow switches it itself, with a step that fails the flow when the server refuses:

```
- assertTrue: ${http.get(SERVER + '/stand-in/mode?set=hang').ok}
```

| Mode | From then on |
| --- | --- |
| `normal` | It answers |
| `hang` | It takes each request and never answers it. When the mode leaves `hang`, it closes the connections it held: a browser opens only so many to one address, so the app couldn't reach the server again |
| `drop` | It closes the connection without a word |
| `error` | It answers 503 to everything. No flow uses it yet |
| `offline` | It drops everything, as `drop` does, and an app started on `welcome-offline` believes the phone has no connection (below). For layout only |
| `short-token` | It answers, and each session it gives out ends after 100 seconds, or `&seconds=<n>`. supabase-js renews a session with under 90 seconds left, so a shorter one is renewed without a pause |

Three waits, because a flow has no clock: `&until=expired` changes the mode, then answers once every session has run out (120 seconds at most); `&after-saves=<n>` changes it only once `n` tries to save a wine were lost since the mode was last set (60 seconds at most); `&after-seen=<check>` changes it only once the app has logged a PASS for that check (30 seconds at most). Use `after-seen` before the server comes back after a relaunch: Maestro sees the cellar through the launch screen, which stays up about 4 seconds, and the app measures nothing until it goes. What comes in while the server hangs, drops or errs never counts as received. It is in the verdict as `lost-to-<mode>=<n>`, and each change of mode is in `screenshots/server.log`. The other bad modes are not "offline": the phone still thinks it has a connection, so `expired-guest` and `relaunch-unreachable` expect "Couldn't reach your account", and `save-no-answer` expects "hasn't reached your account yet". The app can still say "You're offline" when only the server is out of reach (#858): a FAIL with `line:2:offline` in the evidence log is that bug.

They close the app and open it again (`relaunches:`), and the app counts its own starts, so a line says which start it is about. On iOS 16.4 (2026-12-28, `main` at `eeee2ce`), `save-no-answer` (build 6b32988edb3023a0fa24fd00) and `expired-guest` (6b329db1144a2f078ccf3b8e) passed and `relaunch-unreachable` failed on `line:2:unreachable`. The likely cause, inferred because the simulator log has no times, is that the server came back before the app had measured the message. It now waits for that (`after-seen`, above), and with the wait it passed (build 6b32d0b20d873c1e2ddee3dc, at `28edb7e8`). `expired-guest` has passed both before and after #857 changed its last step (6b329db1144a2f078ccf3b8e on `main`, 6b32d316812c940b9c9157c3 at `28edb7e8`).

### Signed in, with the keyboard up (`friend-not-found`, iOS)

It passed on the iOS 16.4 simulator on 2026-12-28 (build 6b3319a1df99ad1f61111019, iPhone SE, `main` at `4889d621`). It signs in with an email, because a guest has no Friends page, looks up an address nobody uses under Social > Friends, and presses Send on the keyboard (#593). The stand-in takes any email and password and opens one empty account; its verdict wants the made-up ones the flow types, exactly, then one lookup of the one address, and no friend request. The app measures the reply against the tab bar and against the keyboard, whose height iOS gives it (`friend-reply:keyboard-up`, below).

The first run (build 6b3308fb3bb6ddfaccf4b96e, iOS 16.4, iPhone SE) typed the email, then stopped at "next": iOS's slide-to-type introduction, shown once on a simulator that has never typed, lay over the keyboard. In a run with flows, the script now switches it off before the app is first launched and prints what it set (`screenshots/keyboard.log`); the flow also dismisses it if it shows. The second run proved that those settings keep it away and that "next", "go" and "send" can be tapped on the keyboard by name: the reply ended 49 points above the keyboard (`friend-reply:keyboard-up … reply=380-402 keyboard=451`). Still unproven: the step that dismisses the introduction, which didn't show.

### The server out of reach, with the app left open (`friend-request-fails`, `way-in-unreachable`, `unsent-comes-back`, `photo-unreachable`, iOS)

`friend-request-fails` passed on iOS 16.4 and `way-in-unreachable` passed there after a first failure (below); the other two passed there on 2027-01-01. All pass in Chromium against the same stand-in server, where each also fails for every fault put in on purpose. None closes the app.

- `friend-request-fails` (#614): signed in, a friend request the server refuses (500), then one it drops, both sent from the keyboard. The stand-in finds one made-up person, `refused@example.com`, and takes no request for anyone.
- `way-in-unreachable` (#452 A): signed out, "Try it first" and then the email form. Only the largest text size settles it: the size is in the check's name, so a run at another size fails. The form's message is "Couldn't reach Decanti. Check your connection and try again.", not the "You need a connection…" that "Try it first" gives. The flow goes from the email to the password with the keyboard's "next". Its first run (build `6b33b001c8468018db1db3c0`, iOS 16.4, default text size) failed on `email-said`, 94.5px under the keyboard, and that was the app's fault (#890). Fixed since: it passed at the largest text on 2026-12-29 (Codemagic `6b33ed57bb550616d4bd43cc`, 13.2 min). The replay in Chromium also taps the password field after putting the keyboard away, and does both at the default size.
- `unsent-comes-back` (#524): a guest saves a wine with the server dropping requests; the server comes back and the line goes with nothing tapped. Then again, with the app on the home screen when the server comes back.
- `photo-unreachable` (#447): signed in as `photo@example.com`, whom the stand-in gives a profile photo, Remove and Change photo each fail with the message about the connection. Then the server is back, and both work.

### Believing it is offline, and a stand-in store (`offline-welcome`, `offline-badge`, `pro-sheet`, iOS)

**These settle layout and nothing else.** The simulator is online throughout. The stand-in server tells the app that the phone has no connection, and in `pro-sheet` a stand-in answers for the App Store. What iOS itself reports in airplane mode, and what the real store sends, still take a phone. All three passed on iOS 16.4 on 2027-01-01 (#1107). They pass in Chromium against the same stand-in server, where each also fails for every fault put in on purpose.

- **The switch.** Only the start screen `welcome-offline` has it (`src/screenshot/standInPhone.ts`): the app asks the server about three times a second whether it is offline, puts that answer in front of `navigator.onLine`, and sends the event a phone would. It asks once before the first screen is drawn, so the app can also be opened offline. `DECANTI_PHONE pretends to be offline` in the evidence log says when. It is otherwise `welcome`, except that the app may open again with nobody signed in.
- **The store.** `# store: yes` (only with `server: yes`) builds a made-up RevenueCat key into the second web bundle, and only with that key does the app get the made-up store: $59.99 a year with a 14-day trial, $6.99 a month, nothing ever sold. Flows of one run share that bundle, so one with a store can't be mixed with other server flows. The store build fails on that key, as it contains the stand-in server's (`check_ios_links.py`).
- `offline-welcome` (#412): the pill under the four ways in and both legal links, when the connection drops and when the app is opened without one; then, as a guest, the pill above the guide and every button of its six steps. Run it at the default text size and at the largest.
- `offline-badge` (#800): signed in as `wishes@example.com`, whom the stand-in gives two wines to try, a third is saved offline. "Curator unlocked" has to stand above the message and the pill, then lower once the pill has gone. The toasts last 4.5 seconds, and both places have to be measured in that time: a FAIL that only says `badge-toast:came-down` is missing may be a slow simulator.
- `pro-sheet` (#416, #390), largest text only: the size is in the check's name. The app scrolls the sheet itself to measure each part, once online and once offline.

### A file shared with the app (`share-file`, `share-file-closed`, `share-not-offered`, iOS)

A flow asks with `# files: <file> ...` (from `scripts/fixtures/share`): the script puts them in the Files app under On My iPhone (the folder of `group.com.apple.FileProvider.LocalStorage`). The flow then opens each file's share menu in Files and taps Decanti (`mobile/flow-parts/`). With `# share: yes` the app may keep no copy afterwards, anywhere in its data:

```
DECANTI_SHARE_INBOX PASS name=share-file
```

Every file has two wines that name its type, and the app logs `shared-<type>:sheet-<n>`, where `n` counts the times the import has come up since the app started, so an import that opens twice fails the next check. It also fails the run when a file is handed over a second time (`shared-<type>:delivered-again`, remembered across launches), when a handed-over file can't be read (`shared:unopened`), or when a file's import opens again. A second and a half after each delivery it looks in both Inbox folders (`shared-<type>:inbox-empty`), because the next launch clears leftovers away before the script's own look at the end.

Maestro can work Files' share menu: `share-file` and `share-file-closed` passed on an iPhone SE, iOS 26.5 (build 6b38a7cb1ee72bdb60e564d9, 2027-01-02). The `delivered-again` and `inbox-empty` lines were added after it, and neither they nor `share-not-offered` have run on a simulator. After the first share flow that fails, the run goes on to learn what it can (`scripts/sim-share.sh`), and the flow stays failed:

- `DECANTI_SHARE_OPENURL PASS|FAIL`: whether `simctl openurl` with the file reaches the app, with no menu. Not expected to: Decanti is only an alternate for these types.
- `DECANTI_SHARE_STANDIN PASS|FAIL`, per file: a copy in the app's Inbox, and its address handed over by a stand-in for iOS (`screenshot-share.txt`, `src/screenshot/startCellar.ts`). This shows the real file plugin reading and deleting the copy and the import showing it. It never shows that sharing works.

`share-not-offered` looks for Decanti in the share menu of a .txt, a PDF and a photo: along the app row to its end, and behind "More" (`mobile/flow-parts/look-for-decanti.yaml`). A .csv goes first by the same steps and has to show it in both places, or the flow fails: an absence found by steps that can't find Decanti means nothing. The names on the "More" list (`Apps`, `Suggestions`) come from knowledge of iOS, not from a run.

### Measurements (`DECANTI_LAYOUT`, `DECANTI_NATIVE`, `DECANTI_DATA`)

A picture needs eyes, and Maestro calls covered text visible. So in these builds the app measures its own screens (`src/screenshot/evidenceWatch.ts`, left out of normal builds) and logs the answer, once a screen holds still:

```
DECANTI_LAYOUT PASS check=share-open root=24 bar=583
DECANTI_LAYOUT FAIL check=saved-buttons root=24 bar=583: "Done" is 12.0px under the tab bar
```

`bar` is the top edge of Apple's real tab bar. Nothing is logged before that bar has arrived; if it never does, the missing PASS fails the run. A control passes when it is between the status bar and that edge, a touch at its middle and near each edge would land on it, and nothing is painted over it there. The cellar and the menu's results are not measured once the person has left them for a page that is still loading: React keeps them, hidden, until then. The page title tells: hidden under their own title, they fail. Any FAIL fails the flow or the screen. `menu`, `share`, `after-save`, `rank`, `wine`, `shop`, `badge-tiers` and `quiz` also fail without their own PASS. The lines are in `measured.log` for screens and `<flow>-evidence.log` for flows.

| Checks | Measured |
| --- | --- |
| `shared-<type>:sheet-<n>` | A shared file's preview lists exactly its two wines, with the add button clear of the tab bar, and it is the first time the import opens for that file |
| `shared-<type>:delivered`, `:inbox-empty` (`DECANTI_DATA`) | The app took the file in, and shortly after no copy is in its Inbox folders |
| `add-tab-fits` | The Add tab as it opens: the camera button (and under Label "Type it in") is clear of the tab bar, the offline pill and anything else that stays, and it doesn't scroll. Not read with results or a failed scan below, or while a toast or badge is up |
| `form-keyboard:<name, note or place>` | The field being typed in, in the wine form, is whole above the keyboard and not covered. The save button isn't measured: the app hides it while the keyboard is up |
| `rate-it` | Editing a wine, with no keyboard: the whole rating is inside the form's visible part |
| `ranking-open`, `ranking-middle`, `ranking-end`, `ranking-momentum` | The fade is there while choices are below, leaves the first choice clear, and is gone at the last one; it isn't see-through or behind the choices. `ranking-momentum` needs the list to glide at least 20px further than the finger moved, over at least 50 ms, up to the last choice: a run where it never does fails. "Not now" can be tapped |
| `menu-cards`, `menu-buttons`, `menu-prices`, `menu-last` | A score and a price on four of the five sample wines, whole and over nothing else, and the buttons of each open wine whole and apart; the same once all five wines are open; each price on one line, their ends lined up, and the buttons side by side (375 wide, default text, once the four priced wines are open); the last wine's buttons at the end of the list, once it is open |
| `menu-saved:<price>` | Neither the open wine, on the page and on the screen, nor anything in it moved by over half a pixel when the button turned to "Saved to try", and that label is whole |
| `type-form:<wishlist or cellar>:<opened or asked>` | All seven types and the line under them, above the button |
| `share-open`, `share-scrolled`, `share-closed-by-<title or grabber>` | Title and Cancel; the same with the middle scrolled; what the finger was on when the sheet closed |
| `saved-buttons`, `shop-age`, `wine-details`, `badge-tiers`, `quiz-grapes` | Each sheet's title or name, and its buttons |
| `reminders-set:<n>`, `reminders-cancelled:<n>` | The reminders iOS lists as pending: each is for a wine on Want to try, and for the next 10:00 (the day after when that is under 5 hours away), worked out apart from the app's own code. The time is the one the app sent: on iOS `getPending` hands back the app's own schedule, not iOS's trigger |
| `start-empty` | First run only, before the app draws anything: no wines on the phone, and the ranking question unanswered. Nothing is cleared to make it so |
| `empty-cellar` | First run only: "Tried (0)" and "Want to try (0)", the example, and its two main buttons clear of the tab bar (above the default text size, once scrolled to). After an email sign-in it is logged only when the phone has a saved copy of that account's cellar and it is empty: with wines in it, or no copy saved yet, it says nothing |
| `cellar:<n>:<names>` | First run only: the wines the cellar lists, by name from A to Z, are the ones saved on the phone |
| `reopened:<start>:<signed-in or expired>` | Stand-in server only, when the app is opened again: the guest is still on the phone, and whether their session has run out. The welcome screen, shown at any time after that, fails |
| `kept:<start>:<n>:<names>` | Stand-in server only: the wines the cellar shows while `n` changes wait on the phone are the ones the phone has kept, and none stays hidden |
| `line:<start>:<unsent:n, unreachable or offline>`, `line-gone:<start>` | Stand-in server only: which message is above the cellar; and that it went away, with nothing left waiting |
| `saved-here:<name>` | Stand-in server only: with no answer, the form closed within 13 seconds (the app's limit is 12) and said "Saved on this phone." |
| `cut-off:<name>` | Stand-in server only: the app was closed while the form for this wine was still open and saving |
| `email-account` | Stand-in server only: who is signed in is no guest, after an email sign-in on this install. `guest` says they are a guest, and fails when they aren't and no email was used, at any launch |
| `friend-reply:<keyboard-up or keyboard-away>` | "No account found with that email.", word for word, clear of the tab bar, and above the keyboard while iOS says one is up. A keyboard under 150px counts as away, which takes in the thin bar iOS shows with a hardware keyboard |
| `friend-refused:<keyboard-up or keyboard-away>`, `friend-dropped:<the same>` | The same for a friend request the server refused, and for one that never got there: each has its own words |
| `way-in-said:<root>`, `email-said:<keyboard-up or keyboard-away>:<root>` | Stand-in server only: why "Try it first", or the email form, did nothing: word for word, whole, below the status bar and above the keyboard. `<root>` is the text size it was measured at |
| `background:<n>`, `line-gone:<start>:after-background` | Stand-in server only: the app was left for the home screen with `n` changes unsent, and is back; and the line went away after that, with nothing left waiting |
| `photo-said:<remove-failed, change-failed, changed or removed>` | Stand-in server only: what Edit profile said, word for word, on the screen and within 5 seconds of the tap or of the picture being handed over |
| `reopened:<start>:signed-out` | `welcome-offline` only: the app was opened again and nobody is signed in |
| `welcome-offline:<start>` | Stand-in server only: with the offline pill up, the four ways in and both legal links can be tapped; the pill is whole, on the screen and touches none of them |
| `guide-offline:<step>` | The same for each button of the guide, with the pill clear of its card and of the status bar |
| `badge-toast:over-both`, `badge-toast:came-down` | Stand-in server only: "Curator unlocked" above the message, above the pill, all between the status bar and the tab bar; then lower than that, with the pill gone. `over-message` is the same with no pill before it, and no flow needs it. Another badge, such as a guest's "First Pour" in another flow, isn't measured, so `offline-badge` then fails for the lines it never got |
| `pro-top:<how>:<root>` | Stand-in store only: the Pro sheet as it opens: its title, Close, and the prices or the arrow down to them. `<how>` is `online`, `offline`, or `back` for a sheet that was open when the connection came back |
| `pro-parts:<how>:<root>` | Every benefit, trial step, plan, the button, the terms, Restore and the links, each scrolled to: whole there, clear of the header, the tab bar and the pill, with Close in reach. Both prices whole on one line |
| `pro-plans:<how>:<root>` | Both plans in view: whole prices, and Close. Offline the pill may lie over the end of a plan but not over a price |
| `pro-chose:<plan>:<how>:<root>` | Choosing that plan moved neither card by over half a pixel |
| `pro-close:back:<root>` | Close is in reach once the connection is back, wherever the sheet stands |
| `photo-picked` | First run only: the app was handed a picture, with its type and size in pixels |
| `basic-scan` | First run only: "Reading menu… n%" showed, which only the on-device reader says |
| `menu-read` | First run only: the results name the five wines printed on the sample menu (`src/screenshot/scannedMenu.ts`), whole, and no others; the first can be seen, and none is hidden (the later ones may be further down the list) |
| `icon:<launch>:<white or red>` | The icon iOS says the app has at each launch, against the one picked |

### Larger text (`SIM_TEXT_SIZES`, iOS)

Smallest to largest: `extra-small`, `small`, `medium`, `large` (the iPhone's default), `extra-large`, `extra-extra-large`, `extra-extra-extra-large`, `accessibility-medium`, `accessibility-large`, `accessibility-extra-large`, `accessibility-extra-extra-large`, `accessibility-extra-extra-extra-large`. The app stops growing at 1.5 times.

On every screen the app logs `DECANTI_TEXT root=<px>`, the size it is really drawn at: 16 at the default, 24 at most. `screenshots/text-size.log` lists them, and the run fails unless it is above 16 for a size above `large`, 16 for `large`, and below 16 for a smaller one. This covers `launch` too. File names carry the size. `default` can't be listed beside other sizes; use `large`.

### Real taps (`SIM_FLOWS`, iOS)

[Maestro](https://docs.maestro.dev) taps through the running app, by the text and labels VoiceOver would read. The flows are `mobile/flows/*.yaml`; the comment at the top of each names the screen it starts on, and `fresh: yes` reinstalls the app first. They run in the first appearance only, at each text size. Its other lines: `needs:` lists the measurements that have to pass, `resize:` changes the text size with the app open once the taps are done (`needs resized:` is then measured again, and a run already at that size fails), and `relaunches:` says how often a flow opens the app again (`app-icon`, `expired-guest`, `offline-welcome`, `relaunch-unreachable` and `save-no-answer`), `photo:` puts a picture from `scripts/fixtures` in the simulator's photo library first, `server: yes` gives the flow the stand-in server, and `store: yes` a stand-in store with it (both above). Any other restart fails the flow. `scripts/sim-prepare.sh`, the workflow's first step, downloads the pinned Maestro, stops if its checksum isn't the publisher's, and starts it once (it needs Java 17).

A flow that needs to scroll makes short, slow swipes until its target is above the note "Your cellar is saved on this phone only.", which ends the list in a build with no server, then one more. That way momentum can't carry the target past. The proof is the tap that follows and what it does, never "visible" (see the limits below).

Each flow ends in exactly one line, in the step log and `screenshots/flows.log`:

```
DECANTI_FLOW PASS name=menu-taste size=accessibility-extra-extra-extra-large device=iPhone-SE-3rd-generation
```

`size=default` means `SIM_TEXT_SIZES` wasn't set. The build fails on a FAIL or a missing line, with the cause above it, and `native_checks.py` prints `NO EVIDENCE`. The screenshots beside it help to see why; they never count as a pass.

**The runs that settle waiting checks**, on a real iPhone SE. Each fits the 20 minutes after which the workflow stops and may lose its files:

```
# 1. First, as the cheapest proof that the measuring works on a simulator. Largest text: #537. 14.5 minutes (passed, build 6b2ec916cb6e10cd7a61d734).
python3 scripts/codemagic/native_checks.py ios --branch <branch> --var SIM_RUNTIME=26.5 --var SIM_APPEARANCES=light --var SIM_TEXT_SIZES=accessibility-extra-extra-extra-large --var SIM_SCREENS=none --var SIM_FLOWS=menu-no-type --var FLOW_WAIT=330 --out <scratchpad>/run-1
# 2. Largest text: #381, #406/#414/#419. 14.5 minutes (passed, build 6b2eccc0ca25389141c2f737).
python3 scripts/codemagic/native_checks.py ios --branch <branch> --var SIM_RUNTIME=26.5 --var SIM_APPEARANCES=light --var SIM_TEXT_SIZES=accessibility-extra-extra-extra-large --var SIM_SCREENS="badge-tiers quiz" --var SIM_FLOWS="ranking-dialog share-sheet" --var FLOW_WAIT=330 --out <scratchpad>/run-2
# 3. Default text: #405, #348, and the pictures of #406's sheets. About 13 minutes.
python3 scripts/codemagic/native_checks.py ios --branch <branch> --var SIM_RUNTIME=26.5 --var SIM_APPEARANCES=light --var SIM_TEXT_SIZES=large --var SIM_SCREENS="rank after-save share wine shop badge-tiers quiz" --var SIM_FLOWS="menu-prices menu-reminder" --var FLOW_WAIT=330 --out <scratchpad>/run-3
# 4. iOS 16.4, the oldest the app installs on: #640, #704, and #519's launch and label scan. Up to 20 minutes.
python3 scripts/codemagic/native_checks.py ios --branch <branch> --var SIM_RUNTIME=16.4 --var SIM_APPEARANCES=light --var SIM_SCREENS="ocr wine share" --var SIM_FLOWS=app-icon --var FLOW_WAIT=420 --out <scratchpad>/run-4
# 5. Largest text: #388, alone because run 2 had no room for it. About 13 minutes.
python3 scripts/codemagic/native_checks.py ios --branch <branch> --var SIM_RUNTIME=26.5 --var SIM_APPEARANCES=light --var SIM_TEXT_SIZES=accessibility-extra-extra-extra-large --var SIM_SCREENS=none --var SIM_FLOWS=menu-cards --var FLOW_WAIT=330 --out <scratchpad>/run-5
# 6. iOS 16.4: the rest of #519. 11.6 minutes. `menu-scan` passed; `first-run` failed on a fault in its own check, since fixed, and passed in the run below.
python3 scripts/codemagic/native_checks.py ios --branch <branch> --var SIM_RUNTIME=16.4 --var SIM_APPEARANCES=light --var SIM_SCREENS=none --var SIM_FLOWS="first-run menu-scan" --var FLOW_WAIT=300 --out <scratchpad>/run-6
# 7. iOS 16.4: a guest's first run with the stand-in server, and first-run again. 9.8 minutes (both passed, build 6b30b55587113482403b8af9).
python3 scripts/codemagic/native_checks.py ios --branch <branch> --var SIM_RUNTIME=16.4 --var SIM_APPEARANCES=light --var SIM_SCREENS=none --var SIM_FLOWS="guest-first-run first-run" --var FLOW_WAIT=300 --out <scratchpad>/run-7
# 8. iOS 16.4: the server that hangs or drops requests, in two builds. All three flows don't fit one: build
#    6b32988edb3023a0fa24fd00 spent 11 minutes before its first flow and hit the 20-minute limit as expired-guest
#    started (save-no-answer passed, relaunch-unreachable failed).
python3 scripts/codemagic/native_checks.py ios --branch <branch> --var SIM_RUNTIME=16.4 --var SIM_APPEARANCES=light --var SIM_SCREENS=none --var SIM_FLOWS="save-no-answer relaunch-unreachable" --var FLOW_WAIT=420 --out <scratchpad>/run-8
# 9. expired-guest alone: 17.7 minutes (passed, build 6b329db1144a2f078ccf3b8e). It waits about 100 seconds
#    for a session to run out, which is why FLOW_WAIT is longer.
python3 scripts/codemagic/native_checks.py ios --branch <branch> --var SIM_RUNTIME=16.4 --var SIM_APPEARANCES=light --var SIM_SCREENS=none --var SIM_FLOWS=expired-guest --var FLOW_WAIT=420 --out <scratchpad>/run-9
# 10. iOS 16.4: someone signed in, and the keyboard's Send. Failed once, at the slide-to-type introduction
#     (build 6b3308fb3bb6ddfaccf4b96e), since handled; then passed in 19.0 minutes (build 6b3319a1df99ad1f61111019).
python3 scripts/codemagic/native_checks.py ios --branch <branch> --var SIM_RUNTIME=16.4 --var SIM_APPEARANCES=light --var SIM_SCREENS=none --var SIM_FLOWS=friend-not-found --var FLOW_WAIT=300 --out <scratchpad>/run-10
# 11 to 14. iOS 16.4: the server out of reach with the app left open, one flow a build; about 10 to 15 minutes each.
#     friend-request-fails passed (build 6b33653f1c40c6dca8259c33); so did unsent-comes-back (6b37c4476e55298b74f5d721) and photo-unreachable (6b37c7ee9d31dc44887e29a7).
#     way-in-unreachable needs the largest text.
python3 scripts/codemagic/native_checks.py ios --branch <branch> --var SIM_RUNTIME=16.4 --var SIM_APPEARANCES=light --var SIM_SCREENS=none --var SIM_FLOWS=friend-request-fails --var FLOW_WAIT=300 --out <scratchpad>/run-11
python3 scripts/codemagic/native_checks.py ios --branch <branch> --var SIM_RUNTIME=16.4 --var SIM_APPEARANCES=light --var SIM_TEXT_SIZES=accessibility-extra-extra-extra-large --var SIM_SCREENS=none --var SIM_FLOWS=way-in-unreachable --var FLOW_WAIT=300 --out <scratchpad>/run-12
python3 scripts/codemagic/native_checks.py ios --branch <branch> --var SIM_RUNTIME=16.4 --var SIM_APPEARANCES=light --var SIM_SCREENS=none --var SIM_FLOWS=unsent-comes-back --var FLOW_WAIT=420 --out <scratchpad>/run-13
python3 scripts/codemagic/native_checks.py ios --branch <branch> --var SIM_RUNTIME=16.4 --var SIM_APPEARANCES=light --var SIM_SCREENS=none --var SIM_FLOWS=photo-unreachable --var FLOW_WAIT=420 --out <scratchpad>/run-14
# 15 to 18. iOS 16.4: layout while the app believes it is offline, and the Pro sheet with a stand-in store. Passed
#     2027-01-01 (#1107), about 11 to 16 minutes each. offline-welcome runs at both text sizes, one a build; pro-sheet needs the largest.
python3 scripts/codemagic/native_checks.py ios --branch <branch> --var SIM_RUNTIME=16.4 --var SIM_APPEARANCES=light --var SIM_SCREENS=none --var SIM_FLOWS=offline-welcome --var FLOW_WAIT=420 --out <scratchpad>/run-15
python3 scripts/codemagic/native_checks.py ios --branch <branch> --var SIM_RUNTIME=16.4 --var SIM_APPEARANCES=light --var SIM_TEXT_SIZES=accessibility-extra-extra-extra-large --var SIM_SCREENS=none --var SIM_FLOWS=offline-welcome --var FLOW_WAIT=420 --out <scratchpad>/run-16
python3 scripts/codemagic/native_checks.py ios --branch <branch> --var SIM_RUNTIME=16.4 --var SIM_APPEARANCES=light --var SIM_SCREENS=none --var SIM_FLOWS=offline-badge --var FLOW_WAIT=300 --out <scratchpad>/run-17
python3 scripts/codemagic/native_checks.py ios --branch <branch> --var SIM_RUNTIME=16.4 --var SIM_APPEARANCES=light --var SIM_TEXT_SIZES=accessibility-extra-extra-extra-large --var SIM_SCREENS=none --var SIM_FLOWS=pro-sheet --var FLOW_WAIT=420 --out <scratchpad>/run-18
```

```
# 19. Shared files and a first wine: #940, #1016, #939, #1054. 13.9 minutes without share-not-offered (build 6b38a7cb1ee72bdb60e564d9:
#     both share flows passed, first-wine-keyboard failed on its own taps, since fixed). All four are not run yet.
python3 scripts/codemagic/native_checks.py ios --branch <branch> --var SIM_RUNTIME=26.5 --var SIM_APPEARANCES=light --var SIM_SCREENS=none --var SIM_FLOWS="share-file first-wine-keyboard share-file-closed share-not-offered" --var FLOW_WAIT=330 --out <scratchpad>/run-19
```

The other minutes are estimates: a build has cost about 4 to 5 before its first screen, once 10 on a slow machine (6b2ec916) and once 11 (6b32988e), and a flow about 2 (five flows took 15.1, build 6b2e469dde917bfa14402e50; a 16.2 run 12.5, 6b2e8fa5). These flows are longer. Together they pass a batch's 25 minutes, so ask first or run them in separate batches. To run one slow part alone, name only that flow or screen.

What a PASS settles for the checks waiting in `docs/team/native-checks/waiting/`. "Partly" means the rest of the line still needs eyes on the pictures, a phone or an account:

| Flow | Check | Settles | Still open |
| --- | --- | --- | --- |
| `share-file`, `share-file-closed` (passed, iOS 26.5, without the delivery and Inbox lines), `share-not-offered` (`SIM_RUNTIME=26.5`; not run yet) | #940 in the simulator | Shown: each of the four types opens the import with the app running and closed, and none is left at the end. With all three passing now: each is handed over and opened once, each closed launch's copy is gone before the next, and a .txt, a PDF and a photo don't offer Decanti | A Pages or Keynote file; Mail and drive apps (a phone); a file while the app is busy |
| `first-wine-keyboard` (`SIM_RUNTIME=26.5`; failed once on its own taps, since fixed, not run since) | #1016, #939 | Partly, for an iPhone SE at the default text size: the Add tab fits on a Pro or ad-free start; name, note and place stay above the keyboard; "Rate it" opens with the rating in view; a wine saves (#1054) | An ad, larger text, a Face ID iPhone, a label scan, whether the form jumps on the way |
| `menu-taste` | #327 | Partly: the line opens the sliders and a second tap closes them, at the size run | The smooth unfold, and the colour after a tap |
| `share-sheet`, with the `badge-tiers` and `quiz` screens (largest text) | #406, #414, #419 | All but "look as before at the default size" | That clause stays open until someone compares run 3's pictures with the same sheets drawn in Chromium, at 375x667 and the default size, from commit `bf7cab31`, the last one before #445 changed them. The iPhone's own text drawing will differ a little; look for moved or resized parts. The saved wine is a sample, not a real save. Badge tiers open by themselves, not from a profile |
| `after-save` | #406 | Nothing more than `share-sheet` does | |
| `ranking-dialog` (iPhone SE, largest text only) | #381 | In full, once someone has seen the fade in the `top` picture | How the fade looks: it is measured as solid and in front of the choices, not judged. Text sizes past 150%, where the app stops growing. An earlier PASS, in build 6b2e469dde917bfa14402e50, is void: the list never moved (#627) |
| `ranking-skip` | #381 | Partly: "Not now" can be tapped | As above |
| `tab-bar` | #335, #390 | Nothing: those checks are about being offline. It shows that Cellar, Add, Stats and More of the real bar open their pages (there is no Social tab without an account) | All of both checks |
| `menu-reminder` | #348 | The iOS half: iOS asks once, lists a reminder with the right time, and drops it when the wine leaves Want to try | The notification arriving at 10:00: iOS only repeats the time the app sent. Android |
| `menu-no-type` (largest text) | #537 (largest text) | In full | A menu really scanned: this is the sample one |
| `menu-cards` (largest text) | #388 | In full | A menu really scanned: this is the sample one |
| `menu-prices` (`large`, iPhone SE only) | #405 | In full | A menu really scanned, and a movement that is over again within about half a second |
| `app-icon` on `ios-sim-old` (iOS 16.4) | #640, #704 | In full, for iOS 16.4 | Other iOS versions. A quit between two of its own restarts that leaves no crash report |
| `guest-save` on `ios-sim-old` | #519 | Partly: a fresh install starts and a wine is saved, with no account or server. Not a real first run: the cellar starts with sample wines and the ranking question already answered | `first-run` and `menu-scan`, below |
| `first-run` on `ios-sim-old` (iOS 16.4) | #519 | Partly: a fresh install with nothing seeded gets past the launch screen to an empty cellar, and a first wine typed in is saved on the phone | The welcome screen, "Try it first" and the guest account on the server, so also a guest's wine reaching it. That is `guest-first-run`, next |
| `guest-first-run` on `ios-sim-old` (iOS 16.4) | #519 | A new person's first run with a server, as the app sees it: the welcome screen with its four ways in, a guest account made once, an empty cellar, and a first wine saved and sent once, as that guest's | Anything the real server decides: Supabase's sign-up limits, access rules, triggers and functions. The stand-in accepts what the real one might refuse. Also email, Apple and Google sign-in, the notifications socket (refused here), `https`, a slow or lost connection, and the consent, tracking and update screens that screenshot builds leave out |
| `save-no-answer` on `ios-sim-old` (passed, iOS 16.4) | #525, #580 | Partly: with a server that never answers, the form closes in time and says where the wine is; the hung retry and a second wine; closing the app during "Saving…". Each wine reaches the server once | A photo, one or four; removing a wine on a dead connection (#658); a slow connection; the server taking a wine whose answer is then lost; opening the app while the server still hangs; a phone's own network |
| `expired-guest` on `ios-sim-old` (passed, iOS 16.4) | #452 B, #428 | Partly, for a guest: with the session run out and connections dropped, the cellar opens and never the welcome screen; a wine added and one removed are still there after closing the app, and arrive once, from the same guest | Someone signed in with an email or Apple; airplane mode; a Wi-Fi that takes requests and never answers; the rest of both lines |
| `relaunch-unreachable` on `ios-sim-old` (passed, iOS 16.4) | #429, #524 | Partly: opened with the server out of reach, all wines show, and the line goes by itself and the unsent wine arrives once when it is back | Airplane mode and its own message; a second relaunch; the reminder |
| `friend-not-found` on `ios-sim-old` (passed, iOS 16.4) | #593 | In full, for an iPhone SE at the default text size: Send on the keyboard looks the address up once, and the reply is above the keyboard and the tab bar | Another keyboard (its height differs by language and kind), larger text, and what the real server answers, its daily limit included |
| `friend-request-fails` on `ios-sim-old` (passed, iOS 16.4) | #614 | In full, for an iPhone SE at the default text size: a refused request and one that never got there each say so above the keyboard and the tab bar | Another keyboard, larger text, and the real server's refusals |
| `way-in-unreachable` on `ios-sim-old`, largest text (passed 2026-12-29, after #890 was fixed) | #452 A | Partly: both messages are whole on the screen of an iPhone SE, the form's above the keyboard when the person came by "next" | Airplane mode; the password field tapped by hand; VoiceOver reading the message |
| `unsent-comes-back` on `ios-sim-old` | #524 | Partly, for a guest: the line shows, goes by itself with the app open and after the background, and each wine arrives once | A real Wi-Fi with no internet; the background for minutes, when iOS stops the app; VoiceOver; Android |
| `photo-unreachable` on `ios-sim-old` | #447 | Partly: Remove and Change photo each say within 5 seconds that the connection dropped, and both work once it is back, without a restart | Airplane mode, where iOS itself says it is offline; a HEIC or iCloud photo; the real server; Android |
| `offline-welcome` on `ios-sim-old`, default and largest text | #412 | Partly, for an iPhone SE: the pill leaves every way in, both legal links and every button of the guide free, with the simulator's own safe areas | That iOS tells the app it is offline, at launch and when the connection drops: a phone in airplane mode |
| `offline-badge` on `ios-sim-old` | #800 | The layout, for an iPhone SE at the default text size: the badge above the message and the pill, clear of both bars, and down once the pill has gone | A phone really offline; the badge after the message has gone too; whether it slides smoothly |
| `pro-sheet` on `ios-sim-old`, largest text | #416, #390 | Partly, for an iPhone SE: Close, every part of the sheet, whole prices, plans that stay still, and the arrow, online and offline | The store's own prices and trial, "looks as before" at the default size, the ad banner; for #390, a pinned footer, the gap above the tab bar and the Add wine sheet |
| `menu-scan` on `ios-sim-old` (iOS 16.4) | #519 | The basic scan of a menu: the app's own button, the iPhone's photo picker and the on-device reader, ending in the five wines by name | A photo taken with the camera, and a real menu: this one is clean print. A store guest with free AI scans left gets the AI scan first, and the basic one through "Use basic scan" or once they are used up; the reader is the same, those ways to it aren't tried |
| `ocr` on `ios-sim-old` (iOS 16.4) | #519 | Partly: both cores read the sample label | A menu |
| the `pro` screen | #416 | Partly, by looking: the top of the sheet | Prices, plans, trial and Restore |

Limits:

- Maestro sees an element as visible even when the tab bar or a pinned footer covers it, and even when the scrolling box it sits in hides it (#627), so a flow taps things and waits for what the tap should do. "Visible" alone says nothing about overlap, or about having scrolled. `above:` compares only the top edges.
- With several matches, Maestro takes the one nearest to its `above:` or `below:` anchor, even one hidden behind a sheet. In run 1 (build 6b2eb60fb7d2079cc5050512) it tapped a menu card's "Add to cellar" behind the form. Give a tap an anchor that only the right button can be past.
- Chromium scrolls and draws a little differently from iOS. It missed #628, where iOS 26.5 opened the wine form scrolled past its first types, so only a simulator run settles a check.
- `ranking-dialog` fails by design where the list hardly scrolls: it needs the heading to leave the top of the screen, which only an iPhone SE at the largest text size gives. Use `ranking-skip` elsewhere.
- A new simulator covers its first keyboard with the slide-to-type introduction. In a run with flows, the script marks it as shown and turns slide-to-type off (two `defaults write` lines, not documented by Apple) before any launch. A flow that taps a keyboard key also dismisses it, as `friend-not-found` does; a failed flow whose hierarchy file has `UIContinuousPathIntroductionView` says so in its cause.
- The app is a web page inside the app shell, and Maestro's documentation doesn't cover that on iOS. The labels do work there: seven of the flows have passed on an iPhone SE with iOS 26.5 (#623).
- `menu-scan` picks the photo by its date. The picture says June 15, 2021, which finds it with or without a year in the label; the simulator's own should be from March, August and October of 2018 or earlier. That iOS goes by the date in the picture is an assumption; if it goes by the day of the run, a label with the year still matches. It passed on iOS 16.4, picker included. The `source` and `picker` pictures show how far it got.
- When a flow's step misses, `<device>-flow-<flow>-hierarchy.log` has everything Maestro could see then, one part per missed step, optional steps included. A flow stopped by `FLOW_WAIT` has only the steps that missed before: Maestro 2.14.0 writes nothing for the one it was stuck on. For that there is the picture taken after the stop, `<device>-flow-<flow>.png`. The cause printed above the `DECANTI_FLOW` line says whether the file is there.
- `node scripts/render-first-run.mjs` replays the first-run flows, those with a server that misbehaves and those that sign in or type (with a pretend keyboard) in Chromium (`--flow <name>` for one, `--jobs <number>` for how many cases run at once: 8 on 4 processors, about 10 minutes for all of them) with the real reader and the same stand-in server, then breaks each piece of evidence once and shows the flow failing for it. It also has `first-run` and `menu-scan` leave a page for one that is slow to load, and saves a wine from the sample menu, which must pass. `node scripts/generate-sample-menu.mjs` redraws the menu.
- `menu-reminder` runs as if someone were signed in, because without an account the app never cancels a reminder.
- The app runs on the phone alone here, except in the flows with `server: yes`: no account, purchases, ads, camera or airplane mode. What stands in for the store or for being offline (above) shows layout only.

### The on-device OCR check (`ocr`, `ocr-plain`)

The `ocr` screen (opened at launch on iOS, by the `screenshot/ocr` deep link on Android and in Chromium) is a test-only screen (`src/screenshot/OcrCheckScreen.tsx`) that runs the basic label scan's OCR on a sample label bundled with screenshot builds only: first with the SIMD core, then with the plain (non-SIMD) core that older iPhones use. It shows PASS or FAIL, the text read and the time taken for each. `ocr-plain` runs the plain core alone. Each core also logs one line, for example:

```
DECANTI_OCR_CHECK PASS core=simd ms=1840 text=RIVERSTONE ESTATE Cabernet Sauvignon Napa Valley 2019 750 ml 13.5% alc/vol
```

Both workflows collect those lines in `screenshots/ocr-check.log` (iOS from the app's stdout and its evidence file, Android from logcat). The build fails if a line says FAIL, or if an OCR screen didn't log a PASS for each of its cores (`ocr`: `simd` and `plain`). Screenshots alone don't count. Normal builds leave out the screen and the sample image.

To run only the OCR checks:

- iOS: workflow `ios-sim-screens`, variables `SIM_SCREENS=ocr` and `SIM_APPEARANCES=light`. The build step then also sets `VITE_SCREENSHOT_START=ocr`.
- Android: workflow `android-emu-screens` with no variables (its default is `EMU_SCREENS=ocr`).

To try the launch path locally: `VITE_SCREENSHOT_MODE=1 VITE_SCREENSHOT_START=ocr npx vite build --mode mobile`, serve `dist/` and open it in Chromium. The check opens by itself and logs both lines.

### A recorded cold launch (`launch`, iOS)

`SIM_SCREENS=launch` records two cold launches per appearance, from the home screen until the cellar shows: `<device>-<appearance>-launch.mp4` right after a reinstall (so the theme is Automatic) and `<device>-<appearance>-launch-again.mp4` of the same install. Beside each video are `-early.png` (a still taken just after the launch), a last screenshot, and `-system.log` (the launch pictures iOS stored, and what it logged about drawing them). Light and dark together should take about 7 build minutes. The build fails if a video wasn't saved. The build doesn't judge the video; do that afterwards (needs `ffmpeg`, `numpy` and Pillow):

```
python3 scripts/codemagic/native_checks.py ios --branch <branch> --var SIM_SCREENS=launch --var SIM_APPEARANCES="light dark" --out <scratchpad>/native-checks
python3 scripts/launch_frames.py <the video> --points <width in points> --out <scratchpad>/frames
```

`--points` is 375 for an iPhone SE and 390 for an iPhone 16e; the wordmark's expected size and position come from it and the launch screen storyboard, so it must be right. The launch starts where the zoom from the icon ends: the first frame with no home screen at a side edge. From there until the overlay fades it checks every frame (background colour, bands, wordmark size, position and strength, status bar text), then for all-dark, all-white or all-black frames. The zoom is reported on its own `LAUNCH_ZOOM` line (the card's colour, and in how many of the large enough frames the wordmark is seen); a card of another colour, black included, or with no wordmark fails, as does a recording where no zoom can be told from the home screen. A `TIMES:` line means the recorder gave some frames the same time; every frame is still judged, in stored order. It ends with `LAUNCH_FRAMES PASS` or `LAUNCH_FRAMES FAIL` (exit 1) and saves each faulty frame; the script's header lists what it can't judge. Its tests in `npm test` are skipped, with a `LAUNCH-FRAME TESTS DID NOT RUN` line, where those tools are missing; set `LAUNCH_FRAMES_REQUIRED=1` to fail instead. Unzip the artifacts first if Codemagic handed over a zip, and look at the saved frames as well.

If the launch screen is black:

- **Black in every recording:** iOS couldn't draw the storyboard. The step log's warnings and `-system.log` give the reason: `-67056` means the app bundle isn't sealed, and `over limit (25000000)` means a picture that is too large once decoded.
- **Black only in `-launch`:** iOS hadn't finished drawing it when the app first opened.
- **Right in both, black on a phone after an update:** an old picture iOS kept. The simulator run always starts from a fresh install, so it can't show this.

The simulator build skips code signing, which leaves the bundle unsealed. The first recorded run was black (build 6b2b3b8968fa6364bb27ae6d), and [another project](https://github.com/WXYC/wxyc-ios-64/issues/1137) traced the same symptom to iOS refusing to draw an unsealed app's launch storyboard; the next run here, with the app sealed, drew the launch screen in light and dark (build 6b2b3fb832e83c6f1ac1253e), which supports that cause without proving it, since the black run kept no system log. So the script seals the app with an ad-hoc signature (`codesign --sign -`) before installing it. TestFlight and store builds are always sealed.

### A crash at launch (`SIM_STILLS`, iOS)

Checks that "Something went wrong" isn't left behind the wordmark (#570). The shipped app has no crash switch, so put one line on a throwaway branch and never merge it. The line crashes in light appearance only, so one build holds both the crash and its control: a normal launch of the same build, on the same simulator and build machine, in dark.

```
git worktree add -b claude/throwaway-launch-crash <scratchpad>/wt-crash <branch to check>
cd <scratchpad>/wt-crash
perl -pi -e 's/^export default function App\(\) \{$/$&\n  if (!window.matchMedia("(prefers-color-scheme: dark)").matches) throw new Error("Launch crash check, thrown on purpose")/' src/App.tsx
git diff --stat   # must say: src/App.tsx | 1 +
git commit -am "Throwaway, never merge: crash at launch in light" && git push -u origin claude/throwaway-launch-crash
python3 scripts/codemagic/native_checks.py ios --branch claude/throwaway-launch-crash --var SIM_SCREENS=launch --var SIM_APPEARANCES="light dark" --var SIM_STILLS="3 6 9 12 15 18 21 24 27 30 33 36 39 42 45 48 51 54 57 60" --var OPEN_WAIT=15 --out <scratchpad>/launch-crash
```

Expect about 11 to 13 Mac minutes (an estimate from the 7.8-minute run of two launches; the workflow stops at 20). The four launches each take stills for a minute, about 6 minutes of the total. A warning that the cellar never opened is expected for the two light launches, not for the dark ones. A `NO TIMELINE` warning means that launch can't be judged.

Each launch saves `-t3s.png` and so on, and `-timeline.log`, in seconds since `simctl launch`. The step log prints its main lines. Write down for all four launches when `WebView loaded` and the first `SplashScreen hide` came, and:

- **light (crash):** the total from launch to the crash page, which is when the first still showing it started (good to about 3 seconds);
- **dark (control):** when `DECANTI_SCREEN opened=cellar` came.

Then judge each light launch. Time the crash page from `WebView loaded`, then compare the stills with the two `SplashScreen hide` lines:

- **The first still that starts 3 seconds or more after `WebView loaded` shows the crash page:** the hide passes. If no still starts between 3 and 6 seconds after it (the page loaded too late, or a still overran), the timing isn't shown: look at the video too, and run again.
- **The wordmark is in a still that starts after the second hide:** the hide didn't work, a fault in the app or the plugin.
- **The wordmark is up only until the first hide, but that comes long after `WebView loaded`:** the page was slow to reach the crash. Look there, not at the hide.

A passing hide can still follow a long frozen logo, so compare with the control, fresh install with fresh install and second launch with second launch:

- **The crash launch's `WebView loaded` or first hide is more than about 5 seconds later than the control's:** not a pass. The crashing app may be holding up its page. The crash launches run first, on a colder simulator, so run again before blaming the app.
- **Both are slow (say, more than 10 seconds to `WebView loaded`):** report the total and leave the time unjudged. The control rules out a delay that only a crash causes; it can't tell a slow simulator from an app that is always slow to start. That needs a phone.

### Starting a run and reading the results through the API

Claude reaches `api.codemagic.io` from a cloud session (the proxy adds the token; elsewhere set `CODEMAGIC_API_TOKEN`). `scripts/codemagic/native_checks.py` starts a run, waits, prints the minutes used, the log of any failed step and the OCR lines, and downloads the artifacts. It prints `NO EVIDENCE` and the end of the screenshot step's log, and exits 1 even if Codemagic marked it finished, for a build with no screenshots and no OCR lines, an OCR run without a PASS line for each core, or a flow without its PASS line. It keeps polling through 404s and 5xx replies for 2 minutes after starting a build, because Codemagic can answer 404 for a build it has only just accepted:

```
python3 scripts/codemagic/native_checks.py ios --branch <branch> --out <scratchpad>/native-checks
python3 scripts/codemagic/native_checks.py android --branch <branch> --out <scratchpad>/native-checks
python3 scripts/codemagic/native_checks.py fetch <build-id> --out <scratchpad>/native-checks
```

With no `--var`, both run only the OCR check. `--var KEY=VALUE` (repeatable) replaces those defaults, for example `--var SIM_SCREENS="cellar recap" --var SIM_APPEARANCES="light dark"`.

The same by hand:

1. Start: `POST https://api.codemagic.io/builds` with `{"appId": "6ae5ffe8ea2713a70aff0b67", "workflowId": "android-emu-screens", "branch": "<branch>", "environment": {"variables": {"EMU_SCREENS": "ocr"}}}`. The reply holds `buildId`.
2. Poll: `GET /builds/<buildId>` (a 404 in the first minute or two just means it isn't listed yet) until `build.status` is `finished`, `failed`, `canceled` or `timeout`. `startedAt` and `finishedAt` give the minutes used. A step's plain-text log is at `GET /builds/<buildId>/step/<action _id>` (from `build.buildActions`; script steps have no `logUrl`).
3. Artifacts: each entry in `build.artefacts` has a `name` and a `url` on `api.codemagic.io/artifacts/...`; `GET` it with the same `x-auth-token` header to download it.

In the Codemagic UI: app → Start new build → the workflow and branch → add the variables under Environment variables. Results are in the build's artifacts (`screenshots/`).

### Older iOS (`ios-sim-old`, `SIM_RUNTIME`)

The app needs iOS 16.4 or later (#652, #704), the first with WebAssembly SIMD. `ios-sim-old` is the same run on iOS 16.4: it downloads that simulator, runs the OCR check on both cores (`ocr`) and, after a fresh install, adds a wine with real taps (`guest-save`). On an iOS below 16.4 (the app no longer installs there) use `ocr-plain`; the run also needs `DECANTI_OCR_ENGINE simd=false` in `ocr-check.log`.

It is a **Release** build (`SIM_CONFIGURATION`), like the store's. The first run on 16.2 was a Debug build and crashed at launch, because its `App.debug.dylib` linked to `SwiftUICore`, which iOS 16.2 doesn't have (build 6b2e4a4de3aa42ddb0adf8cb, #627). TestFlight build 129 doesn't link to it. The run also puts this build through the store's check and saves what it says in `screenshots/links.log`; the launch is the real test, so a FAIL there doesn't stop it. It still differs from the store build: it is made for the simulator, by Xcode 26.6 rather than the newest, signed ad hoc, and in screenshot mode.

```
python3 scripts/codemagic/native_checks.py ios --branch <branch> --var SIM_RUNTIME=16.4 --out <scratchpad>/old-ios
```

- `SIM_RUNTIME` sends `native_checks.py` to `ios-sim-old`, which stays on Xcode 26.6: [Apple's table](https://developer.apple.com/support/xcode/) gives Xcode 27 simulators for iOS 17 and later only, and Xcode 26 for iOS 15 and later. Setting it on `ios-sim-screens` works only for the versions its Xcode has.
- If that iOS can't be installed, the run fails and says so. It never uses another version instead.
- **A real iPhone SE** for today's app: add `--var SIM_RUNTIME=26.5` (the commands under "Real taps"). That iOS comes with the Xcode 26.6 image, so nothing is downloaded. [Codemagic's page for the image](https://docs.codemagic.io/specs-macos/xcode-26-6/) lists no SE among its ready-made simulators, so the script creates one (this worked in build 6b2e104ac76bd38c6c9eca39). For the app's console lines, add `--var SIM_CONFIGURATION=Debug`.
- `SIM_FLOWS=none` turns off the workflow's own `guest-save`, and `SIM_SCREENS=none` its OCR check.
- `xcodebuild` is reported to offer iOS 16.0 and later. The app doesn't install below 16.4, so nothing older is needed. The 16.2 results below are from when it did.
- **`guest-save` passes on iOS 16.2** (build 6b2e8fa55f21346f0a8a57dd). The run before it was stopped by "You have changed the icon for Decanti", an alert the app itself caused at launch (#640). After "Done" the app asks for an App Store review, so the flow taps "Not Now" when it appears.
- On iOS 16.2 a Release build passes both `guest-save` and `ocr-plain` (the same build, 12.5 minutes, with `FLOW_WAIT=330`). The first step, with the iOS download, took 2 to 5 minutes; the workflow stops at 20.

## 8. Recommended release order

1. Complete this Codemagic setup → TestFlight internal builds.
2. **Pro:** RevenueCat / StoreKit on iOS (`mobile/REVENUECAT_SETUP.md`).
3. **Android:** Play internal testing (local Android Studio or Codemagic workflow).

## Troubleshooting

| Problem | Fix |
|---------|-----|
| Build fails at signing | Regenerate/fetch Distribution cert + App Store profile in Codemagic |
| `get-latest-app-store-build-number` fails | Set correct `APP_STORE_APPLE_ID` in `codemagic.yaml` |
| Google sign-in fails on TestFlight | Confirm Supabase redirect URL + Google OAuth test users |
| Codemagic post-process **422 export compliance** | App Store Connect → TestFlight → build → **Provide Export Compliance** (standard HTTPS only). Rebuilds with `ITSAppUsesNonExemptEncryption` in `Info.plist` declare this automatically. Keep `submit_to_testflight: false` until you need **External** TestFlight beta review. |
| `unknown variable group(s): google_play` | Either merge a `codemagic.yaml` without `google_play` (build AAB only) or create personal **Environment variables** group `google_play` with `GOOGLE_PLAY_SERVICE_ACCOUNT_CREDENTIALS` |
| Blank app / no backend | Check `decanti_env` group has both `VITE_*` variables |
| Subscribe says purchases are unavailable | The build has no RevenueCat key. Add `VITE_REVENUECAT_IOS_API_KEY` / `VITE_REVENUECAT_ANDROID_API_KEY` to `decanti_env` |

See also: `mobile/STORE_RELEASE.md`, `mobile/RELEASE_CHECKLIST.md`.
