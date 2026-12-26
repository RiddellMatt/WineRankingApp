/**
 * Takes Decanti off someone's Apple Account when they delete their account
 * (#615, Apple's TN3194): the one-time code from Apple's sheet is traded for a
 * token, and that token is revoked. Nothing is stored.
 *
 * Never throws and never waits longer than 5 seconds for each answer, so Apple
 * can't stop a deletion. What went wrong is described by the step, the HTTP
 * status and Apple's error name only: never the code, a token, the client
 * secret, the key, the Apple user ID or an email.
 */

/** The native sheet's codes belong to the app's bundle ID, not to the Services ID of the browser flow. */
const CLIENT_ID = 'com.northline.decanti'
const APPLE = 'https://appleid.apple.com'
export const APPLE_TIMEOUT_MS = 5000
/** Only used for the two calls below, seconds apart. */
const CLIENT_SECRET_SECONDS = 300

export interface AppleFailure {
  step: 'no_code' | 'no_secrets' | 'client_secret' | 'exchange' | 'different_account' | 'revoke'
  status?: number
  /** Apple's error name, or 'timeout', 'network' or 'unexpected_answer'. */
  error?: string
}

export interface AppleSecrets {
  keyId?: string
  teamId?: string
  keyP8?: string
}

interface AuthUser {
  identities?: { provider: string; id: string }[] | null
  app_metadata?: Record<string, unknown>
}

/** The Apple user IDs on the account as the auth server knows it, or null when it has no Apple login. */
export function appleIdsOf(user: AuthUser): string[] | null {
  const ids = (user.identities ?? []).filter((identity) => identity.provider === 'apple').map((identity) => identity.id)
  const { providers } = user.app_metadata ?? {}
  return ids.length > 0 || (Array.isArray(providers) && providers.includes('apple')) ? ids : null
}

/** Revokes Decanti's access. Null once Apple has confirmed it, otherwise why it is still there. */
export async function revokeAppleAccess(
  code: unknown,
  appleIds: string[],
  { keyId, teamId, keyP8 }: AppleSecrets,
): Promise<AppleFailure | null> {
  if (typeof code !== 'string' || !code) return { step: 'no_code' }
  if (!keyId || !teamId || !keyP8) return { step: 'no_secrets' }

  let secret: string
  try {
    secret = await clientSecret(keyId, teamId, keyP8)
  } catch {
    // The reason could quote the key.
    return { step: 'client_secret' }
  }

  const exchanged = await askApple('/auth/token', { client_id: CLIENT_ID, client_secret: secret, code, grant_type: 'authorization_code' })
  if (exchanged.failure) return { step: 'exchange', ...exchanged.failure }
  const { refresh_token: refresh, access_token: access, id_token: idToken } = exchanged.answer
  const token = refresh || access
  const appleId = subjectOf(idToken)
  if (typeof token !== 'string' || !appleId) return { step: 'exchange', error: 'unexpected_answer' }
  // Someone else's Apple Account is on the phone: theirs stays as it is.
  if (!appleIds.includes(appleId)) return { step: 'different_account' }

  const revoked = await askApple('/auth/revoke', {
    client_id: CLIENT_ID,
    client_secret: secret,
    token,
    token_type_hint: refresh ? 'refresh_token' : 'access_token',
  })
  if (revoked.failure) return { step: 'revoke', ...revoked.failure }
  // A second Apple login on the same account is still there.
  return appleIds.every((id) => id === appleId) ? null : { step: 'different_account' }
}

async function askApple(
  path: string,
  form: Record<string, string>,
): Promise<{ failure?: Omit<AppleFailure, 'step'>; answer: Record<string, unknown> }> {
  try {
    // The time limit covers reading the answer too.
    const res = await fetch(`${APPLE}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(form),
      signal: AbortSignal.timeout(APPLE_TIMEOUT_MS),
    })
    const answer = parseObject(await res.text())
    if (res.ok) return { answer }
    return { failure: { status: res.status, error: errorName(answer.error) }, answer: {} }
  } catch (err) {
    return { failure: { error: (err as Error)?.name === 'TimeoutError' ? 'timeout' : 'network' }, answer: {} }
  }
}

/** Apple's names are short words such as invalid_grant. Anything else isn't repeated. */
function errorName(error: unknown): string {
  return typeof error === 'string' && /^[a-z]+(_[a-z]+){0,4}$/.test(error) && error.length <= 40 ? error : 'unexpected_answer'
}

function parseObject(text: string): Record<string, unknown> {
  try {
    const value = JSON.parse(text)
    return typeof value === 'object' && value !== null ? value : {}
  } catch {
    return {}
  }
}

/** Whose token it is. Straight from Apple over HTTPS, so its signature needs no check. */
function subjectOf(idToken: unknown): string | null {
  if (typeof idToken !== 'string') return null
  try {
    const payload = (idToken.split('.')[1] ?? '').replace(/-/g, '+').replace(/_/g, '/')
    const { sub } = parseObject(atob(payload))
    return typeof sub === 'string' && sub ? sub : null
  } catch {
    return null
  }
}

/** The short-lived ES256 token Apple takes as the client secret. */
async function clientSecret(keyId: string, teamId: string, keyP8: string): Promise<string> {
  // As pasted: with or without its first and last line, or with "\n" written out.
  const body = keyP8.replace(/\\n/g, '').replace(/-----(BEGIN|END) PRIVATE KEY-----/g, '').replace(/\s/g, '')
  const key = await crypto.subtle.importKey(
    'pkcs8',
    Uint8Array.from(atob(body), (char) => char.charCodeAt(0)),
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['sign'],
  )
  const now = Math.floor(Date.now() / 1000)
  const unsigned = [
    { alg: 'ES256', kid: keyId, typ: 'JWT' },
    { iss: teamId, iat: now, exp: now + CLIENT_SECRET_SECONDS, aud: APPLE, sub: CLIENT_ID },
  ].map((part) => base64url(new TextEncoder().encode(JSON.stringify(part)))).join('.')
  const signature = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, new TextEncoder().encode(unsigned))
  return `${unsigned}.${base64url(new Uint8Array(signature))}`
}

function base64url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}
