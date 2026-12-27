/**
 * Daily job: push a reminder to anyone whose free trial ends within
 * TRIAL_REMINDER_DAYS_BEFORE days. Run it from a Supabase cron job with the
 * x-push-dispatch-secret header (see mobile/PUSH_NOTIFICATIONS_SETUP.md).
 */
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1'
import { jsonResponse } from '../_shared/cors.ts'
import { secretKey } from '../_shared/keys.ts'
import { sendNativePush } from '../_shared/pushSend.ts'
import {
  TRIAL_REMINDER_DAYS_BEFORE,
  trialReminderDue,
  trialReminderMessage,
} from '../_shared/proTrial.ts'
import { captureServerError } from '../_shared/posthog.ts'

const SECRET = Deno.env.get('PUSH_DISPATCH_SECRET')?.trim()
const ACCOUNT_DEEP_LINK = 'com.northline.decanti://account'

Deno.serve(async (req) => {
  if (req.method !== 'POST') return jsonResponse({ error: 'Method not allowed' }, 405)
  if (!SECRET || req.headers.get('x-push-dispatch-secret') !== SECRET) {
    return jsonResponse({ error: 'Unauthorized' }, 401)
  }

  const admin = createClient(
    Deno.env.get('SUPABASE_URL')!,
    secretKey()!,
  )
  const now = Date.now()
  const windowEnd = new Date(now + TRIAL_REMINDER_DAYS_BEFORE * 24 * 60 * 60 * 1000)

  const { data: trials, error } = await admin
    .from('pro_trials')
    .select('user_id, store, ends_at, cancelled_at, converted_at, reminder_sent_at')
    .is('converted_at', null)
    .is('cancelled_at', null)
    .is('reminder_sent_at', null)
    .gt('ends_at', new Date(now).toISOString())
    .lte('ends_at', windowEnd.toISOString())
    .limit(500)

  if (error) {
    console.error('send-trial-reminders query failed:', error)
    await captureServerError('send-trial-reminders', error)
    return jsonResponse({ error: error.message }, 500)
  }

  let reminded = 0
  let noDevice = 0
  for (const trial of trials ?? []) {
    if (!trialReminderDue(trial, now)) continue
    const message = trialReminderMessage(trial, now)

    const { data: tokens } = await admin
      .from('push_device_tokens')
      .select('platform, token')
      .eq('user_id', trial.user_id)

    if (!tokens?.length) noDevice += 1
    for (const row of tokens ?? []) {
      const sent = await sendNativePush(
        row.platform as 'ios' | 'android',
        row.token,
        message.title,
        message.body,
        ACCOUNT_DEEP_LINK,
        'trial_reminder',
      )
      if (!sent.ok && /not registered|Unregistered|410|404/i.test(sent.error ?? '')) {
        await admin.from('push_device_tokens').delete().eq('token', row.token)
      }
    }

    // Mark even without a device so the job never retries the same person.
    await admin
      .from('pro_trials')
      .update({ reminder_sent_at: new Date().toISOString() })
      .eq('user_id', trial.user_id)
    reminded += 1
  }

  return jsonResponse({ ok: true, reminded, noDevice })
})
