/**
 * Hourly job on Fridays and Saturdays (UTC): push "Out to dinner tonight?" to
 * devices where it's now 6pm on Friday, for people who switched the Friday
 * dinner reminder on in Notifications. Called by a Supabase cron job with the
 * x-push-dispatch-secret header, like send-trial-reminders.
 */
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1'
import { jsonResponse } from '../_shared/cors.ts'
import { secretKey } from '../_shared/keys.ts'
import { sendNativePush } from '../_shared/pushSend.ts'
import { DINNER_NUDGE_MESSAGE, dinnerNudgeDue } from '../_shared/dinnerNudge.ts'
import { captureServerError } from '../_shared/posthog.ts'

const SECRET = Deno.env.get('PUSH_DISPATCH_SECRET')?.trim()
const SCAN_DEEP_LINK = 'com.northline.decanti://scan'
const PAGE = 500

Deno.serve(async (req) => {
  if (req.method !== 'POST') return jsonResponse({ error: 'Method not allowed' }, 405)
  if (!SECRET || req.headers.get('x-push-dispatch-secret') !== SECRET) {
    return jsonResponse({ error: 'Unauthorized' }, 401)
  }

  const admin = createClient(
    Deno.env.get('SUPABASE_URL')!,
    secretKey()!,
  )
  const now = new Date()
  let sent = 0
  let checked = 0

  try {
    for (let from = 0; ; from += PAGE) {
      // Opted-in people only: the switch is off unless they turned it on.
      const { data: people, error } = await admin
        .from('profiles')
        .select('id')
        .eq('push_notification_prefs->>dinner_nudge', 'true')
        .neq('push_notification_prefs->>enabled', 'false')
        .order('id')
        .range(from, from + PAGE - 1)
      if (error) throw error
      if (!people?.length) break

      const { data: tokens, error: tokenError } = await admin
        .from('push_device_tokens')
        .select('platform, token, time_zone, dinner_nudge_sent_on')
        .in(
          'user_id',
          people.map((p) => p.id),
        )
      if (tokenError) throw tokenError

      for (const row of tokens ?? []) {
        checked += 1
        const localDate = dinnerNudgeDue(row.time_zone, now, row.dinner_nudge_sent_on)
        if (!localDate) continue
        // Mark first, so an overlapping run can't send twice.
        await admin.from('push_device_tokens').update({ dinner_nudge_sent_on: localDate }).eq('token', row.token)
        const result = await sendNativePush(
          row.platform as 'ios' | 'android',
          row.token,
          DINNER_NUDGE_MESSAGE.title,
          DINNER_NUDGE_MESSAGE.body,
          SCAN_DEEP_LINK,
          'dinner_nudge',
        )
        if (result.ok) sent += 1
        else if (/not registered|Unregistered|410|404/i.test(result.error ?? '')) {
          await admin.from('push_device_tokens').delete().eq('token', row.token)
        }
      }
      if (people.length < PAGE) break
    }
  } catch (err) {
    console.error('send-dinner-nudges failed:', err)
    await captureServerError('send-dinner-nudges', err)
    return jsonResponse({ error: 'Failed' }, 500)
  }

  return jsonResponse({ ok: true, sent, checked })
})
