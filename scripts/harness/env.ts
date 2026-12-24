/**
 * The fake backend's address. `vite build --mode harness` bakes in these values
 * and nothing else (vite.config.ts), so a real key in .env.local or the shell
 * never reaches a harness build.
 */
export const HARNESS_ENV: Record<string, string> = {
  VITE_SUPABASE_URL: 'https://decanti-harness.supabase.co',
  VITE_SUPABASE_ANON_KEY: 'eyJharness.eyJoYXJuZXNz.sig',
  // As in a release: with Google's test units a Pro account counts as free.
  VITE_ADMOB_TEST_MODE: 'false',
}
