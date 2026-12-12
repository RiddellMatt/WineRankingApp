import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1'
import { jsonResponse } from '../_shared/cors.ts'
import { grantPro, revokePro } from '../_shared/profiles.ts'
import { eventStartsTrial, type TrialStore } from '../_shared/proTrial.ts'
import { markTrialCancelled, markTrialConverted, recordTrialStart } from '../_shared/trials.ts'
import { captureServerEvent, captureServerError } from '../_shared/posthog.ts'

const supabaseUrl = Deno.env.get('SUPABASE_URL')!
const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
const ENTITLEMENT_ID = Deno.env.get('REVENUECAT_ENTITLEMENT_ID')?.trim() || 'pro'
const PRO_ENTITLEMENT_IDS = new Set(
  [ENTITLEMENT_ID, 'pro', 'decanti_pro'].filter(Boolean),
)

function webhookAuthOk(req: Request): boolean {
  const expected = Deno.env.get('REVENUECAT_WEBHOOK_AUTHORIZATION')?.trim()
  if (!expected) {
    console.error('REVENUECAT_WEBHOOK_AUTHORIZATION is not set')
    return false
  }
  const header = req.headers.get('Authorization')?.trim()
  return header === expected
}

interface RcWebhookBody {
  event?: {
    type?: string
    app_user_id?: string
    entitlement_ids?: string[] | null
    /** TRIAL, INTRO, NORMAL, or PROMOTIONAL. */
    period_type?: string | null
    expiration_at_ms?: number | null
    store?: string | null
    is_trial_conversion?: boolean | null
  }
}

function trialStore(store: string | null | undefined): TrialStore {
  if (store === 'APP_STORE' || store === 'MAC_APP_STORE') return 'app_store'
  if (store === 'PLAY_STORE') return 'play_store'
  if (store === 'STRIPE') return 'stripe'
  return 'other'
}

const GRANT_EVENTS = new Set([
  'INITIAL_PURCHASE',
  'RENEWAL',
  'UNCANCELLATION',
  'NON_RENEWING_PURCHASE',
  'REFUND_REVERSED',
  'PRODUCT_CHANGE',
  'SUBSCRIPTION_EXTENDED',
])

const REVOKE_EVENTS = new Set(['EXPIRATION'])

Deno.serve(async (req) => {
  if (req.method !== 'POST') {
    return new Response('Method not allowed', { status: 405 })
  }

  if (!webhookAuthOk(req)) {
    return new Response('Unauthorized', { status: 401 })
  }

  try {
    const body = (await req.json()) as RcWebhookBody
    const event = body.event
    if (!event?.type || !event.app_user_id) {
      return jsonResponse({ ok: true, skipped: 'missing event fields' })
    }

    const userId = event.app_user_id
    const entitlements = event.entitlement_ids ?? []
    const affectsPro =
      entitlements.length === 0 ||
      entitlements.some((id) => PRO_ENTITLEMENT_IDS.has(id))

    if (!affectsPro) {
      return jsonResponse({ ok: true, skipped: 'other entitlement' })
    }

    const admin = createClient(supabaseUrl, serviceKey)

    const inTrial = event.period_type === 'TRIAL'

    if (GRANT_EVENTS.has(event.type)) {
      // A trial is not a payment: the referrer is rewarded when it converts.
      const granted = await grantPro(admin, userId, {
        allowMissing: true,
        rewardReferrer: !inTrial,
      })
      if (granted) {
        console.log(`RevenueCat ${event.type}: granted Pro for ${userId}${inTrial ? ' (trial)' : ''}`)
        if (eventStartsTrial(event.type, event.period_type) && event.expiration_at_ms) {
          await recordTrialStart(
            admin,
            userId,
            trialStore(event.store),
            new Date(event.expiration_at_ms),
          )
          await captureServerEvent(admin, userId, 'trial_started', { store: trialStore(event.store) })
        } else if (inTrial && event.type === 'UNCANCELLATION') {
          await markTrialCancelled(admin, userId, false)
          await captureServerEvent(admin, userId, 'trial_uncancelled', { store: trialStore(event.store) })
        } else if (!inTrial && (event.is_trial_conversion || event.type === 'RENEWAL')) {
          if (await markTrialConverted(admin, userId)) {
            await captureServerEvent(admin, userId, 'trial_converted', { store: trialStore(event.store) })
          }
        }
      } else {
        console.log(`RevenueCat ${event.type}: no profile for ${userId}, skipped`)
      }
    } else if (event.type === 'CANCELLATION' && inTrial) {
      // Auto-renew turned off during a trial: access lasts until EXPIRATION.
      await markTrialCancelled(admin, userId, true)
      await captureServerEvent(admin, userId, 'trial_cancelled', { store: trialStore(event.store) })
    } else if (REVOKE_EVENTS.has(event.type)) {
      await revokePro(admin, userId)
      console.log(`RevenueCat ${event.type}: revoked Pro (IAP-only) for ${userId}`)
    }

    return jsonResponse({ ok: true })
  } catch (err) {
    console.error('revenuecat-webhook error:', err)
    await captureServerError('revenuecat-webhook', err)
    return jsonResponse({ error: 'Webhook failed.' }, 500)
  }
})
