import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1'
import { serverErrorEvent } from './serverError.ts'

/**
 * Server-side PostHog events for things the app cannot see, such as a trial
 * turning into a paid subscription in the App Store. Off unless POSTHOG_KEY
 * is set (the same public `phc_` key as the app). People who turned off
 * "Share anonymous usage stats" are skipped: the app mirrors that switch to
 * `analytics_opt_out` in their account metadata.
 *
 * Never throws: analytics must not break a webhook.
 */
export async function captureServerEvent(
  admin: SupabaseClient,
  userId: string,
  event: string,
  properties: Record<string, string | number | boolean> = {},
): Promise<void> {
  const apiKey = Deno.env.get('POSTHOG_KEY')?.trim()
  if (!apiKey) return
  const host = Deno.env.get('POSTHOG_HOST')?.trim() || 'https://us.i.posthog.com'
  try {
    const { data } = await admin.auth.admin.getUserById(userId)
    if (!data?.user) return
    if (data.user.user_metadata?.analytics_opt_out === true) return
    const res = await fetch(`${host.replace(/\/$/, '')}/i/v0/e/`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        api_key: apiKey,
        event,
        distinct_id: userId,
        properties: { ...properties, platform: 'server', app_env: 'release' },
      }),
    })
    if (!res.ok) console.warn(`PostHog ${event} failed: ${res.status}`)
  } catch (err) {
    console.warn(`PostHog ${event} failed: ${String(err)}`)
  }
}

/**
 * Sends an edge-function failure to PostHog error tracking (see
 * `serverError.ts`). Off unless POSTHOG_KEY is set. Never throws.
 */
export async function captureServerError(
  fn: string,
  err: unknown,
  context: Record<string, string | number | boolean> = {},
): Promise<void> {
  const apiKey = Deno.env.get('POSTHOG_KEY')?.trim()
  if (!apiKey) return
  const host = Deno.env.get('POSTHOG_HOST')?.trim() || 'https://us.i.posthog.com'
  try {
    const res = await fetch(`${host.replace(/\/$/, '')}/i/v0/e/`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ api_key: apiKey, ...serverErrorEvent(fn, err, context) }),
    })
    if (!res.ok) console.warn(`PostHog server error report failed: ${res.status}`)
  } catch (e) {
    console.warn(`PostHog server error report failed: ${String(e)}`)
  }
}
