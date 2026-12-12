/**
 * Who may register a push token that's already saved.
 *
 * A token is unique per app install, so a second account asking for it is
 * either someone else signing in on the same phone, or an account that learned
 * the token and wants another person's phone to get its pushes. Each install
 * keeps a random secret (`pushInstallSecret` in the app) and sends it with the
 * token; the server stores its hash. Another account can take the token over
 * only by presenting the same secret, which only that install has.
 *
 * Rows saved before the secret existed have no hash. They can still move to a
 * new account, as before, until their own install re-registers and adds one.
 */
export type PushTokenClaim = 'insert' | 'update' | 'refuse'

export interface ExistingPushToken {
  user_id: string
  install_secret_hash?: string | null
}

export function decidePushTokenClaim(
  existing: ExistingPushToken | null,
  callerId: string,
  callerSecretHash: string | null,
): PushTokenClaim {
  if (!existing) return 'insert'
  if (existing.user_id === callerId) return 'update'
  const stored = existing.install_secret_hash ?? null
  if (!stored) return 'update'
  return callerSecretHash !== null && callerSecretHash === stored ? 'update' : 'refuse'
}

/** A UUID-shaped secret from the app, or null for an older app that sends none. */
export function normalizeInstallSecret(raw: unknown): string | null {
  const text = typeof raw === 'string' ? raw.trim().toLowerCase() : ''
  return /^[0-9a-f-]{32,64}$/.test(text) ? text : null
}

export async function hashInstallSecret(secret: string): Promise<string> {
  const bytes = new TextEncoder().encode(`decanti-push-install:${secret}`)
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('')
}
