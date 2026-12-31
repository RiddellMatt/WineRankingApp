### Menu scan wine types (#537)

- [x] **Scan three or four real menus on the next TestFlight build, including one that lists whites by place** (2026-12-23, issue #537). After the deploy above:
  1. Look at whites with no grape named (Sancerre, Chablis, a white Burgundy): the taste line should never say "Typical Red wines".
  2. Save one of them and check its type. If the app can't tell, it opens the save form and asks.
  3. Send Claude the photos and any wine with the wrong type.
  Why: this was tested on text from real lists and made-up AI answers, never on a photo through the live AI scan.
  **Done 2026-12-30:** Matt photographed a page of 24 white Burgundies, none with a grape named, and scanned it on build 131: all 24 were read and all said a typical white. Claude then sent two sections of the same page without the "French White" title through the live scan: 19 of 19 came back White, and build 131's own code labels and saves them as White. With the AI's grape and type taken out, 18 still come out White and the Beaune (red or white by name) asks. Saving one on the phone (step 2) wasn't tried: it is now a step under #404, with more real menus.
