### Publishable key in Codemagic (#747)

- [x] **Before the next TestFlight build: put the new Supabase key in Codemagic** (2026-12-27, step 2 of #747). About 3 minutes, at a computer. It works whether or not the step 1 pull request has merged.
  1. In Supabase, open the project, then Settings > API Keys, and copy the **publishable** key. It starts with `sb_publishable_`. Don't copy the secret key.
  2. In Codemagic, open the Decanti app, then Environment variables, group `decanti_env`. Replace the value of `VITE_SUPABASE_ANON_KEY` with that key. The name stays the same.
  3. If you build on your own computer, change the same line in `.env.local`.
  4. Tell Claude it's done. You OK'd one TestFlight build for then (chat, 2026-12-28), so say it in that chat: Claude runs the short simulator check and starts it.
  Why: Supabase is retiring the old key in early 2027, and an installed app keeps the key it was built with. The store build has to carry the new one. Nothing changes on phones that already have the app.
  **Done 2026-12-29:** the saved value matches the live Supabase publishable key, and TestFlight build 131 was made with it.
