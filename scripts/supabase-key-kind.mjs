/**
 * Which kind of Supabase API key a string is, from its shape alone. Legacy keys
 * are tokens (eyJ…) that name their role; the new ones say it in their prefix.
 *
 * @param {string} key
 * @returns {'publishable' | 'secret' | 'legacy anon' | 'legacy service_role' | 'unknown'}
 */
export function supabaseKeyKind(key) {
  if (key.startsWith('sb_publishable_')) return 'publishable'
  if (key.startsWith('sb_secret_')) return 'secret'
  if (!key.startsWith('eyJ')) return 'unknown'
  let role
  try {
    role = JSON.parse(Buffer.from(key.split('.')[1] ?? '', 'base64url').toString('utf8')).role
  } catch {
    // Not a readable token. Treated as the one with no special access.
  }
  return role === 'service_role' ? 'legacy service_role' : 'legacy anon'
}
