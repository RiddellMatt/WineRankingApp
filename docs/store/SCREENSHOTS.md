# Store screenshots

How the App Store and Google Play screenshots are made (#514). The finished set is committed in `docs/store/screenshots/`: five for each iPhone size, five for Play and the Play feature graphic. Never edit those files by hand; change the code and run the command. Uploading them is a separate step that needs Matt's approval.

## Rebuild the set

Commit first, then `npm run store:screenshots`. It needs Playwright installed globally, like the render harness it uses (`docs/RENDER_HARNESS.md`), and takes about two minutes. It writes:

- `store-captures/`, which git ignores: 30 raw captures of the real app (`<ios-6.9|ios-6.3|play>/<red|white>/<01-menu-scan … 05-passport>.png`), `captures.json`, and two pictures to look at: `contact-sheet.png` (the raw captures) and `final-sheet.png` (the finished set).
- `docs/store/screenshots/`: the 16 finished images and `manifest.json`, which records for each file the commit it was made from, its theme, size and caption, and the alt text for Play.

It prints one `PASS` or `FAIL` line per file. One failed check lists every problem, exits with 1 and leaves the last finished set alone.

- `-- --set <folder>` writes the finished set somewhere else, which also works with uncommitted changes. `-- --out <folder>` moves the captures.
- `-- --compose-only` makes the finished set again from captures that are already there and from this commit.

Then commit the images. `npm test` checks the committed files and fails if a caption, theme or alt text in the code is newer than they are. It can't tell that a screen of the app changed: run the command again on the release commit and look at the difference.

Two runs from one commit on one machine give the same bytes. Another machine can differ slightly: flags and emoji come from its own fonts, and text edges from its Chromium.

## What each file does

| File | Holds |
|---|---|
| `scripts/store/fixture.mjs` | The invented account, friends, wines and wine list. A new name must be searched first and added to `INVENTED` |
| `scripts/store/shots.mjs` | The sizes, the five screens, their captions and alt text, and what must show on each |
| `scripts/store/direction.mjs` | The look: direction B, "Terracotta Label" (Matt, 2026-12-23), with every position and size |
| `scripts/store/capture.mjs` | Opens the app, checks each screen and saves it |
| `scripts/store/compose.mjs` | Puts each capture under its caption and checks the result. It never opens the app |
| `scripts/store/captures.mjs`, `folders.mjs` | Checks files and reads the captures back; git and folder helpers |
| `scripts/store/sabotage.mjs` | Proves the checks catch hidden, half-covered and cut text, and a button's border sliced by the bottom edge |

## What is checked

**On each capture:** what carries the caption is whole, uncovered, not cut short and really painted (its text is made transparent for a second shot, and at least four fifths of each letter's own rows and columns must change). No line, chip or button is cut at the header, a sheet's footer or a side, none in the picture ends in "…", and no card leaves a line under the header. What carries the caption includes the likely scores on shot 1. No toast, error, loading, empty or promo state, no page error or unanswered request, and no other app's name, Decanti price or "You lead".

**On each finished image:** exact size, 8-bit RGB without alpha, under 8 MB. The caption is the approved text, on at most two lines, at least 6.4% of the width (a note under it 2.8%, measured on its own: seen, 4.5:1 and wholly on its label), at 4.5:1 or more against every pixel behind it, and 4% or more from every edge. The label is at most 20% of the image. What carries the caption and the Pro markers are inside the picture, its bottom edge cuts no line, chip or button, no card's bottom border lands on or within 4 CSS px of that edge, no bottom border of a button, icon, or filled or outlined box 64 CSS px tall or less is painted on it or sliced by it (one ending within about a CSS px above the edge fails too, as Chromium can paint it lower than the box ends), and neither Android's dock nor the iPhone tab bar's space shows. The app's pixels are the capture's own, at 1:1. A divider line on the bottom edge, or an outline drawn with `box-shadow`, is not checked: look at the pictures.

## When a run fails after the app changed

The run names what is cut. The bottom edge of the picture has to fall between two lines on every shot, so these are tuned by hand: `scroll` in `shots.mjs` (how far a shot is scrolled per size), `LAYOUT` in `direction.mjs` (a few pixels of label height, for a whole size), `SKIP` and `BAND` there (one picture's own header crop or label height) and the length of the wines' names and notes in the fixture. `BY_SET` in the fixture changes two wines on the 6.9" size and one on the 6.3".

## Another direction

`readCaptures(folder)` returns every capture, checked (each size, theme and shot once, from this commit), so the look can change without touching the capture half. Per capture, in the file's pixels:

- `claim`: boxes that must stay whole and uncovered, because the caption is about them.
- `pro`: boxes of the app's own "Pro" markers on a shot, none today. A crop that keeps a paid button must keep its marker (App Review guideline 2.3.2).
- `parts`: every line of text, chip, button, icon and card, so a crop can be checked without the app.
- `sheet`: where shot 4's sheet starts, and its corner radius. `floor`: where the list ends above Android's dock.
- `tabBarSpace`: the strip at the bottom of an iPhone capture where the phone draws its tab bar. Never draw a bar there. 0 on Play.

The scale is at most 1 of the file's own pixels: a detail shown larger needs a higher `pixelRatio` in the capture.

## To know before upload

- **Open each screen as a brand-new guest first,** for a listing line as well as a picture. Shot 1 shows 96% matches with reasons; a new guest's first scan has nothing to rank by (#514, #530).
- **Look at the last rows of every finished image** even when the script passes. A hairline or sliced border got through three times (#521, #529; the gap left is #531).
- **The scan is real.** On 2026-12-23 the fixture's wine list was drawn as a menu and scanned once with the live `scan-menu` function on the Pro test account. All six wines came back with the same fields and text; a wine without a year comes back as "NV", which the fixture now says too.
- **Shot 1 is a Pro account** (Matt, 2026-12-29), so it shows the likely score where a free account sees a lock. A Pro account has no "Pro" markers, so the line under its caption (`note` in `shots.mjs`) says what needs Pro (App Review guideline 2.3.2). Never crop or drop it. The other shots are the free account.
- **The clinking-glasses reaction** is not on shot 3: a post nobody has reacted to shows the word "React", and no friend in the fixture used the glasses, because the stores want images fit for ages 4 and up.
- **Shot 2 is scrolled past the Tried and Want to try switch.** Search and the order stay at the top, as they do in the app (#1062), and the ranking starts right under them.
- **Flags and emoji** come from the capture machine's font: compare with a real iPhone before upload.

## What a real phone shows that these don't

- **iPhone:** Apple's glass tab bar (Matt accepted the pictures without it on 2026-12-23), the status bar and Dynamic Island, and the app's header starting lower to clear them.
- **Android:** the dock. The app is shown at its own size, so the picture ends above it.
- **Free accounts:** an ad banner above the tab bar or dock. Shots 2 to 5 show a free account without it.
- **Engine:** Chromium, not WebKit or Android's WebView. A line can wrap in another place, and flags and emoji are drawn differently.

Before upload, Matt compares shots 1 to 5 with his iPhone.
