import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1'
import { corsHeaders, jsonResponse } from '../_shared/cors.ts'
import { captureServerError } from '../_shared/posthog.ts'
import { reserveRedeemAttempt } from '../_shared/redeemLimit.ts'

function validCodes(): Set<string> {
  const raw = Deno.env.get('PRO_UNLOCK_CODES') ?? ''
  return new Set(
    raw
      .split(',')
      .map((c) => c.trim().toUpperCase())
      .filter(Boolean),
  )
}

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
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!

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
    if (!validCodes().has(code)) {
      return jsonResponse({ error: 'That code is not valid.' }, 400)
    }

    const { error: updateError } = await admin
      .from('profiles')
      .update({ is_pro: true })
      .eq('id', user.id)

    if (updateError) {
      console.error(updateError)
      await captureServerError('redeem-pro', updateError, { step: 'update_profile' })
      return jsonResponse({ error: 'Could not unlock Pro. Try again.' }, 500)
    }

    await attempt.markSucceeded()
    return jsonResponse({ ok: true, isPro: true })
  } catch (e) {
    console.error(e)
    await captureServerError('redeem-pro', e)
    return jsonResponse({ error: 'Could not unlock Pro. Try again.' }, 500)
  }
})
