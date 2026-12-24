### Menu scan wine types (#537)

- [ ] **Scan three or four real menus on the next TestFlight build, including one that lists whites by place** (2026-12-23, issue #537). After the deploy above:
  1. Look at whites with no grape named (Sancerre, Chablis, a white Burgundy): the taste line should never say "Typical Red wines".
  2. Save one of them and check its type. If the app can't tell, it opens the save form and asks.
  3. Send Claude the photos and any wine with the wrong type.
  Why: this was tested on text from real lists and made-up AI answers, never on a photo through the live AI scan.
