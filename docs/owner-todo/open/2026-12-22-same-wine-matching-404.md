### Same-wine matching (#404)

- [ ] **Scan a few real menus or shelves before the next store build** (2026-12-22, PR #425). On a build that includes #425, signed in to an account with rated wines, scan 3 or 4 real menus or shop shelves, including at least one wine you have rated and some from the same grape or producer that you haven't.
  1. A wine you have rated says "In your cellar". A wine you haven't had never does.
  2. Save a white with no grape named (Chablis, Sancerre) and check its type is White. If the app can't tell, it opens the form and asks (left over from #537).
  3. Send Claude a screenshot of anything wrong, with the wine as it is saved in your cellar.
  Why: the new rules depend on how the AI scan splits the producer from the wine's name, and that has only been tested with made-up scan results.
