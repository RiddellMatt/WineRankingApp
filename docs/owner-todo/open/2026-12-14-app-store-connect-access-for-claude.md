### App Store Connect access for Claude

- [ ] **Optional: lower the asc-ops key from Admin to App Manager** (2026-12-14, App Store Connect access task; updated 2026-12-19)
  1. ~~Merge the `asc-ops` PR~~ Done: Claude ran `asc-ops` from `main` on 2026-12-19.
  2. ~~Find the key's role~~ Probed 2026-12-19 (Codemagic build 6b26c682, reads only): the key could list apps, bundle IDs, subscription groups, the app's price schedule and **Users and Access**. Apple lets only Admin keys read users, so the key is almost certainly **Admin**. It can therefore make any change you approve.
  3. If you want least access: App Store Connect → Users and Access → Integrations → App Store Connect API, find the key Codemagic uses (`decanti_asc` in Codemagic → Team settings → Developer Portal). Keys can't change role, so you'd generate a new **App Manager** key, swap it into `decanti_asc` in Codemagic, then revoke the old one. App Manager still covers prices, offers, TestFlight and releases, but not the weekly installs report (#538): Apple gives that only to Admin, Finance, or Sales and Reports keys. Start the [installs report](#where-installs-come-from-538) before swapping, and tell Claude, so it can keep a way to read it.
  Why: an Admin key on a build machine can also manage users and their access; App Manager is enough for everything Claude asks to do.
