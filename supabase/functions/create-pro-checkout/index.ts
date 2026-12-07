import { requireUser } from '../_shared/auth.ts'
import { corsHeaders, jsonResponse } from '../_shared/cors.ts'
import {
  mobileCheckoutUrls,
  readCheckoutBody,
  webCheckoutUrls,
} from '../_shared/mobileUrls.ts'
import { WEB_TRIAL_DAYS } from '../_shared/proTrial.ts'
import { hasUsedTrial } from '../_shared/trials.ts'

function stripeSecret(): string {
  const key = Deno.env.get('STRIPE_SECRET_KEY')
  if (!key) throw new Error('Stripe is not configured.')
  return key
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  try {
    const checkout = await readCheckoutBody(req)
    const platform = checkout.platform
    const plan = checkout.plan ?? 'monthly'
    const auth = await requireUser(req)
    if (auth instanceof Response) return auth
    const { user, admin } = auth

    const priceId =
      plan === 'annual'
        ? Deno.env.get('STRIPE_ANNUAL_PRICE_ID')
        : (Deno.env.get('STRIPE_MONTHLY_PRICE_ID') ?? Deno.env.get('STRIPE_PRICE_ID'))
    if (!priceId) {
      return jsonResponse(
        {
          error:
            plan === 'annual'
              ? 'Yearly checkout is not configured yet.'
              : 'Checkout is not configured yet.',
        },
        503,
      )
    }

    const { data: profile } = await admin
      .from('profiles')
      .select('is_pro, stripe_customer_id')
      .eq('id', user.id)
      .maybeSingle()

    if (profile?.is_pro) {
      return jsonResponse({ error: 'You already have Decanti Pro.' }, 400)
    }

    const { successUrl, cancelUrl } =
      platform === 'mobile' ? mobileCheckoutUrls() : webCheckoutUrls()
    const params = new URLSearchParams({
      mode: 'subscription',
      'line_items[0][price]': priceId,
      'line_items[0][quantity]': '1',
      success_url: successUrl,
      cancel_url: cancelUrl,
      'metadata[supabase_user_id]': user.id,
      'subscription_data[metadata][supabase_user_id]': user.id,
    })

    // Yearly includes one free trial per account. Stripe keeps the card on
    // file and charges when the trial ends unless the person cancels.
    if (plan === 'annual' && WEB_TRIAL_DAYS > 0 && !(await hasUsedTrial(admin, user.id))) {
      params.set('subscription_data[trial_period_days]', String(WEB_TRIAL_DAYS))
      params.set('subscription_data[trial_settings][end_behavior][missing_payment_method]', 'cancel')
      params.set('payment_method_collection', 'always')
    }

    if (profile?.stripe_customer_id) {
      params.set('customer', profile.stripe_customer_id)
    } else if (user.email) {
      params.set('customer_email', user.email)
    }

    const stripeRes = await fetch('https://api.stripe.com/v1/checkout/sessions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${stripeSecret()}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: params,
    })

    const session = await stripeRes.json()
    if (!stripeRes.ok) {
      return jsonResponse(
        { error: session.error?.message ?? 'Could not start checkout.' },
        502,
      )
    }

    if (!session.url) {
      return jsonResponse({ error: 'Checkout session missing redirect URL.' }, 502)
    }

    return jsonResponse({ url: session.url })
  } catch (e) {
    return jsonResponse({ error: String(e) }, 500)
  }
})
