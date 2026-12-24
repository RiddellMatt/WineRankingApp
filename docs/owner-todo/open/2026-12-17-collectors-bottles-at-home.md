### Collectors: bottles at home

- [ ] **About 4 weeks after launch, decide whether to build "bottles at home"** (2026-12-17, collector spec, `docs/COLLECTOR_SPEC.md`)
  1. Ask Claude to pull the "Retention by kind of user" numbers from PostHog (dashboard 15 in `docs/ANALYTICS.md`).
  2. Build it if `collection` is at least 20% of quiz answers and that group retains worse than `remember`, or hits the free limit without buying. Otherwise put it off.
  3. If building: decide the free/Pro split. The spec recommends Pro, with bottle counts on 5 wines free (see "Free and Pro").
  4. While you're editing the App Store text for the 20-wine change, check it doesn't promise bottle counts or drink windows: the app doesn't have them yet.
  Why: about 3 days of work touching the add-wine flow, and worth it only if collectors are a big enough group.
