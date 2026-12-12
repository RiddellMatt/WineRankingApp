# Home-screen widget (iOS)

DEVELOPMENT_PLAN #31. The widget shows your current #1 wine, its score and your tasting streak. Its SwiftUI code is ready in `ios/DecantiWidget/DecantiWidget.swift`, but it isn't part of the Xcode project yet, because two steps need the Apple Developer account and Xcode on a Mac. Nothing in the current build depends on it.

## Why it isn't switched on yet

- A widget is a separate app extension: a new target in `ios/App/App.xcodeproj` with its own bundle ID (`com.northline.decanti.widget`) and provisioning profile.
- The app and the widget share data through an **App Group** (`group.com.northline.decanti`). Adding the App Group to `App.entitlements` before the App ID has that capability would break the TestFlight signing, so it can't be done from code alone.

## Steps (owner, on a Mac)

1. **Apple Developer → Identifiers**
   - Create the App Group `group.com.northline.decanti`.
   - Edit the App ID `com.northline.decanti`: turn on App Groups and tick that group.
   - Create the App ID `com.northline.decanti.widget` with App Groups on and the same group ticked.
2. **Xcode** (`npx cap open ios`)
   - File → New → Target → Widget Extension. Name it `DecantiWidget`, untick "Include Configuration App Intent" and "Include Live Activity".
   - Delete the Swift file Xcode generates and add `ios/DecantiWidget/DecantiWidget.swift` to the new target instead.
   - In Signing & Capabilities, add **App Groups** with `group.com.northline.decanti` to both the App target and the DecantiWidget target.
   - Set the widget's iOS deployment target to 15.0, like the app.
3. **Codemagic**: add a provisioning profile for `com.northline.decanti.widget` (App Store distribution) next to the app's, so `xcode-project use-profiles` signs both. Then run a TestFlight build.
4. Tell Claude when this is done: the last piece is a few lines of native code that write the widget's keys (below) and reload it, which can then be built and checked.

## Feeding the widget

The app will write these keys to `UserDefaults(suiteName: "group.com.northline.decanti")` whenever the cellar changes, then call `WidgetCenter.shared.reloadAllTimelines()`:

| Key | Value |
|---|---|
| `widget.topName` | Name of the #1 wine |
| `widget.topWinery` | Its winery |
| `widget.topScore` | Its score, like `9.5` |
| `widget.streakWeeks` | Current weekly streak |
| `widget.wineCount` | Tried wines in the cellar |

Tapping the widget opens the cellar; with no rated wines yet it opens the scan.
