# Store screenshots

How the App Store and Google Play screenshots are made (#514). The raw captures exist; the finished set, with captions and backgrounds, waits for Matt to pick a direction.

## Rebuild the captures

`npm run store:screenshots` needs Playwright installed globally, like the render harness it uses (`docs/RENDER_HARNESS.md`). It takes about a minute and a half and writes `store-captures/`, which git ignores:

- `<ios-6.9|ios-6.3|play>/<red|white>/<01-menu-scan … 05-passport>.png`: 30 captures of the real app, at the stores' exact sizes, RGB without alpha.
- `captures.json`: what each file is (below).
- `contact-sheet.png`: all of them on one picture.

`-- --out <folder>` writes somewhere else. If one check fails, it lists every problem, exits with 1 and leaves the last good set alone. The checks are in `scripts/store/capture.mjs`: what carries each caption is whole, uncovered, not cut short and really painted (its text is made transparent for a second shot, and every character must change pixels); no line, chip or button is cut by the top or bottom edge of the picture (the left and right edges aren't checked: a sideways scroller, such as the filter chips in shot 2, can run off the right edge); the "Pro" markers show; no toast, error, loading, empty or promo state; no page error or unanswered request; no other app's name, Decanti price or "You lead". `node scripts/store/sabotage.mjs` hides things five ways and must see each caught.

Some shots are scrolled a little per size (`scroll` in `shots.mjs`) so nothing is cut at an edge. After a change to the fixture or to those screens, the numbers may need finding again: the run names what is cut. The check doesn't treat the iPhone tab bar's space as an edge, so a compose step that crops there must look at what it cuts.

Two runs from one commit on one machine give the same bytes. Another machine can differ slightly: flags and emoji come from its own fonts, and text edges from its Chromium.

## What each file does

| File | Holds |
|---|---|
| `scripts/store/fixture.mjs` | The invented account, friends, wines and wine list. A new name must be searched first and added to `INVENTED` |
| `scripts/store/shots.mjs` | The sizes, the five screens, their captions, and what must show on each |
| `scripts/store/capture.mjs` | Opens the app, checks each screen and saves it |
| `scripts/store/captures.mjs` | Checks files and reads a finished set back: the start of the compose step |
| `scripts/store/sabotage.mjs` | Proves the checks catch hidden and covered text |

## For the compose step (not built yet)

It never opens the app: `readCaptures(folder)` returns every capture, checked (each size, theme and shot once, from a clean checkout of the current commit), and `SHOTS` has the captions. So a direction can be added or swapped without capturing again. Per capture it gets `set`, `theme`, `shot`, `path`, `width`, `height`, `pixelRatio`, and in the file's pixels:

- `claim`: boxes that must stay whole and uncovered, because the caption is about them.
- `pro`: boxes of the app's own "Pro" markers on shot 1. A crop that keeps the paid button must keep its marker (App Review guideline 2.3.2).
- `tabBarSpace`: the strip at the bottom of an iPhone capture where the phone draws its tab bar. Crop it away or cover it with background; never draw a bar there. 0 on Play, where the app's own dock is in the picture.

A direction has to say, once for each size (`ios-6.9`, `ios-6.3`, `play`) and where needed for one shot:

1. Theme: `red` or `white`, for the set or per shot.
2. Background: colours or artwork, and what shows between or behind the app image.
3. App image: position, scale and crop. The scale is at most 1 of the file's own pixels. To show a detail larger than that, the capture itself needs a higher `pixelRatio`.
4. Edges: corner radius, border and shadow. No phone frame, status bar or notch.
5. Caption: position, alignment, font, weight, colour and size, within the limits in #514 (at most 2 lines, at least 6.4% of the width, contrast 4.5:1).
6. The Play feature graphic (1024x500): its own layout.

## To know before upload

- **Shot 1's reasons and save buttons** show only while the free account has scans left (true for scans 1 to 4 of 5).
- **The clinking-glasses reaction** on shot 3 shows drinks: weigh it against the stores' 4+ rule for screenshots.
- **Flags and emoji** come from the capture machine's font: compare with a real iPhone before upload.

## What a real phone shows that these don't

- **iPhone:** Apple's glass tab bar, the status bar and Dynamic Island, and the app's header starting lower to clear them.
- **Free accounts:** an ad banner above the tab bar or dock. These captures show a free account without it.
- **Engine:** Chromium, not WebKit or Android's WebView. A line can wrap in another place, and flags and emoji on iPhone and Android are drawn differently.

Before upload, one real scan of the same list on the Pro test account checks that shot 1 is what the scanner gives (#514, criterion 13), and Matt compares shots 1 to 5 with his iPhone.
