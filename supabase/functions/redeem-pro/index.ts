import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1'
import { corsHeaders, jsonResponse } from '../_shared/cors.ts'
import { publishableKey, secretKey } from '../_shared/keys.ts'
import { captureServerError } from '../_shared/posthog.ts'
import { countsAsSuccessfulAttempt, promoResponse } from '../_shared/promoCode.ts'
import { reserveRedeemAttempt } from '../_shared/redeemLimit.ts'

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  try {
    const authHeader = req.headers.get('Authorization')
    if (!authHeader) {
      return jsonResponse({ error: 'Sign in required.' }, 401)
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL')!
    const serviceKey = secretKey()!
    const anonKey = publishableKey()!

    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    })
    const {
      data: { user },
      error: userError,
    } = await userClient.auth.getUser()
    if (userError || !user) {
      return jsonResponse({ error: 'Invalid session.' }, 401)
    }

    const body = await req.json().catch(() => ({}))
    const code = String(body.code ?? '').trim().toUpperCase()
    if (!code) {
      return jsonResponse({ error: 'That code is not valid.' }, 400)
    }

    const admin = createClient(supabaseUrl, serviceKey)
    const attempt = await reserveRedeemAttempt(admin, user.id)
    if ('error' in attempt && attempt.error) {
      console.error('redeem-pro: attempt limit unavailable', attempt.error)
      await captureServerError('redeem-pro', attempt.error, { step: 'attempt_limit' })
    }
    if (!attempt.allowed) {
      return jsonResponse(
        { error: 'Too many tries. Try again tomorrow.', code: 'rate_limited' },
        429,
      )
    }
    // Codes live in promo_codes; the function checks the cap and expiry and
    // records the redemption under a row lock (20261220_promo_code_caps.sql).
    const { data: outcome, error: redeemError } = await admin.rpc('redeem_promo_code', {
      p_code: code,
      p_user: user.id,
    })
    if (redeemError) {
      console.error(redeemError)
      await captureServerError('redeem-pro', redeemError, { step: 'redeem_promo_code' })
      return jsonResponse({ error: 'Could not unlock Pro. Try again.' }, 500)
    }
    if (countsAsSuccessfulAttempt(outcome)) await attempt.markSucceeded()
    const result = promoResponse(outcome)
    if (!result.unlock) return jsonResponse(result.body, result.status)

    const { error: updateError } = await admin
      .from('profiles')
      .update({ is_pro: true })
      .eq('id', user.id)

    if (updateError) {
      console.error(updateError)
      await captureServerError('redeem-pro', updateError, { step: 'update_profile' })
      return jsonResponse({ error: 'Could not unlock Pro. Try again.' }, 500)
    }

    return jsonResponse({ ok: true, isPro: true })
  } catch (e) {
    console.error(e)
    await captureServerError('redeem-pro', e)
    return jsonResponse({ error: 'Could not unlock Pro. Try again.' }, 500)
  }
})
