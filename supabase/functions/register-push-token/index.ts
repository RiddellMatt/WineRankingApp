import { requireUser } from '../_shared/auth.ts'
import { corsHeaders, jsonResponse } from '../_shared/cors.ts'
import { captureServerError } from '../_shared/posthog.ts'
import {
  decidePushTokenClaim,
  hashInstallSecret,
  normalizeInstallSecret,
} from '../_shared/pushTokenClaim.ts'
import { normalizeTimeZone } from '../_shared/dinnerNudge.ts'

interface Body {
  token?: string
  platform?: 'ios' | 'android'
  remove?: boolean
  /** The install's own random secret; see `_shared/pushTokenClaim.ts`. */
  installSecret?: string
  /** The phone's IANA time zone, for the Friday dinner push. */
  timeZone?: string
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  try {
    const auth = await requireUser(req)
    if (auth instanceof Response) return auth
    const { user, admin } = auth

    if (req.method === 'DELETE') {
      const body = (await req.json().catch(() => ({}))) as Body
      if (body.token) {
        await admin.from('push_device_tokens').delete().eq('token', body.token).eq('user_id', user.id)
      } else {
        await admin.from('push_device_tokens').delete().eq('user_id', user.id)
      }
      return jsonResponse({ ok: true })
    }

    if (req.method !== 'POST') {
      return jsonResponse({ error: 'Method not allowed' }, 405)
    }

    const body = (await req.json()) as Body
    if (body.remove) {
      const token = body.token?.trim()
      if (token) {
        await admin.from('push_device_tokens').delete().eq('token', token).eq('user_id', user.id)
      } else {
        await admin.from('push_device_tokens').delete().eq('user_id', user.id)
      }
      return jsonResponse({ ok: true })
    }

    const token = body.token?.trim()
    const platform = body.platform
    if (!token || (platform !== 'ios' && platform !== 'android')) {
      return jsonResponse({ error: 'token and platform (ios|android) required' }, 400)
    }

    const secret = normalizeInstallSecret(body.installSecret)
    const secretHash = secret ? await hashInstallSecret(secret) : null

    let existing = await admin
      .from('push_device_tokens')
      .select('user_id, install_secret_hash')
      .eq('token', token)
      .maybeSingle()
    // Before the install-secret migration, fall back to the old behaviour.
    const hasSecretColumn = !(existing.error && /install_secret_hash/.test(existing.error.message))
    if (!hasSecretColumn) {
      existing = await admin
        .from('push_device_tokens')
        .select('user_id')
        .eq('token', token)
        .maybeSingle()
    }
    if (existing.error) {
      console.error(existing.error)
      return jsonResponse({ error: 'Could not save device token.' }, 500)
    }

    const claim = decidePushTokenClaim(existing.data, user.id, secretHash)
    if (claim === 'refuse') {
      return jsonResponse({ error: 'This device is registered to another account.' }, 409)
    }

    const row: Record<string, string> = {
      user_id: user.id,
      platform,
      token,
      updated_at: new Date().toISOString(),
    }
    if (hasSecretColumn && secretHash) row.install_secret_hash = secretHash
    const timeZone = normalizeTimeZone(body.timeZone)
    if (timeZone) row.time_zone = timeZone

    let { error } = await admin.from('push_device_tokens').upsert(row, { onConflict: 'token' })
    // Before the dinner-nudge migration there's no time_zone column: save the rest.
    if (error && row.time_zone && /time_zone/.test(error.message)) {
      delete row.time_zone
      ;({ error } = await admin.from('push_device_tokens').upsert(row, { onConflict: 'token' }))
    }

    if (error) {
      console.error(error)
      return jsonResponse({ error: 'Could not save device token.' }, 500)
    }

    return jsonResponse({ ok: true })
  } catch (err) {
    console.error(err)
    await captureServerError('register-push-token', err)
    return jsonResponse({ error: 'Unexpected error.' }, 500)
  }
})
