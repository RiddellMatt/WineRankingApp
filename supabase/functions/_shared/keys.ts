/**
 * The project's API keys, for every edge function. Supabase puts them in the
 * environment as a JSON object of keys by name, {"default":"sb_secret_…"}:
 * https://supabase.com/docs/guides/functions/secrets
 *
 * Until the legacy keys are switched off (#747), a new variable that can't be
 * used falls back to the legacy one, with one warning per running instance.
 */
const warned = new Set<string>()

function defaultKey(name: string, legacyName: string): string | undefined {
  const raw = Deno.env.get(name)
  let problem = 'is missing'
  if (raw?.trim()) {
    try {
      const key = (JSON.parse(raw) as { default?: unknown } | null)?.default
      if (typeof key === 'string' && key.trim()) return key.trim()
      problem = 'has no default key'
    } catch {
      // The parser's own message quotes the value, so it is never logged.
      problem = 'is not valid JSON'
    }
  }
  if (!warned.has(name)) {
    warned.add(name)
    console.warn(`${name} ${problem}; using ${legacyName} instead`)
  }
  return Deno.env.get(legacyName)
}

/** Full access, past row-level security. For the functions' own database calls only. */
export function secretKey(): string | undefined {
  return defaultKey('SUPABASE_SECRET_KEYS', 'SUPABASE_SERVICE_ROLE_KEY')
}

/** The public key the app also uses. Sent with a person's own token to check who they are. */
export function publishableKey(): string | undefined {
  return defaultKey('SUPABASE_PUBLISHABLE_KEYS', 'SUPABASE_ANON_KEY')
}
