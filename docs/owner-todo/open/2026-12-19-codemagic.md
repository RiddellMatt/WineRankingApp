### Codemagic

- [ ] **Optional: cap what Codemagic can charge** (2026-12-19, spend guard PR)
  Codemagic has no spending cap, and the guard only covers builds Claude starts (one at a time, 10 a day, $50 a month estimated). Your card is shared with other things, so a card limit isn't practical. If you want a hard cap anyway, either of these works:
  1. A separate virtual card with a monthly limit, if your bank or a service like Privacy.com offers one, used only for Codemagic.
  2. Keep Codemagic billing off, and turn it on only when you want an Android emulator check run. The free 250 Mac minutes a month work without it; with it off, Mac builds past 250 would stop instead of charging.
  Why: this is the only protection against a charge the guard can't see, such as a build you start yourself or a webhook.
