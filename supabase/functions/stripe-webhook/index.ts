import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1'
import Stripe from 'https://esm.sh/stripe@17.7.0?target=deno'
import {
  grantPro,
  grantProByEmail,
  grantProByStripeCustomer,
  revokePro,
  revokeProByStripeCustomer,
  revokeProBySubscription,
  subscriptionIsActive,
} from '../_shared/profiles.ts'
import { markTrialCancelled, markTrialConverted, recordTrialStart } from '../_shared/trials.ts'
import { WEB_TRIAL_DAYS } from '../_shared/proTrial.ts'

const supabaseUrl = Deno.env.get('SUPABASE_URL')!
const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!

function stripeClient(): Stripe {
  const secret = Deno.env.get('STRIPE_SECRET_KEY')
  if (!secret) throw new Error('STRIPE_SECRET_KEY is not set.')
  return new Stripe(secret, {
    apiVersion: '2024-12-18.acacia',
    httpClient: Stripe.createFetchHttpClient(),
  })
}

function webhookSecret(): string {
  const secret = Deno.env.get('STRIPE_WEBHOOK_SECRET')
  if (!secret) throw new Error('STRIPE_WEBHOOK_SECRET is not set.')
  return secret
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') {
    return new Response('Method not allowed', { status: 405 })
  }

  try {
    const signature = req.headers.get('stripe-signature')
    if (!signature) {
      return new Response('Missing stripe-signature header', { status: 400 })
    }

    const body = await req.text()
    const stripe = stripeClient()
    const event = await stripe.webhooks.constructEventAsync(
      body,
      signature,
      webhookSecret(),
    )
    const admin = createClient(supabaseUrl, serviceKey)

    switch (event.type) {
      case 'checkout.session.completed': {
        const session = event.data.object as Stripe.Checkout.Session
        if (session.mode !== 'subscription') break

        const userId = session.metadata?.supabase_user_id
        const customerId = typeof session.customer === 'string' ? session.customer : null
        const subscriptionId =
          typeof session.subscription === 'string' ? session.subscription : null

        // A trial starts the subscription without a payment.
        let trialEnd: number | null = null
        if (subscriptionId) {
          try {
            const subscription = await stripe.subscriptions.retrieve(subscriptionId)
            if (subscription.status === 'trialing' && subscription.trial_end) {
              trialEnd = subscription.trial_end
            }
          } catch (err) {
            console.warn(`Could not read subscription ${subscriptionId}: ${String(err)}`)
            // Without the subscription, a checkout that charged nothing is
            // still a trial: do not reward the referrer, and record the trial
            // so the account cannot start another one.
            if (session.amount_total === 0) {
              trialEnd = Math.floor(Date.now() / 1000) + WEB_TRIAL_DAYS * 24 * 60 * 60
            }
          }
        }
        const rewardReferrer = trialEnd === null

        if (userId) {
          const granted = await grantPro(admin, userId, {
            stripeCustomerId: customerId ?? undefined,
            stripeSubscriptionId: subscriptionId,
            allowMissing: true,
            rewardReferrer,
          })
          if (granted) {
            console.log(`Granted Pro via checkout for user ${userId}${trialEnd ? ' (trial)' : ''}`)
            if (trialEnd) {
              await recordTrialStart(admin, userId, 'stripe', new Date(trialEnd * 1000))
            }
          } else {
            console.warn(`checkout.session.completed: no profile for user ${userId}`)
          }
        } else if (customerId) {
          await grantProByStripeCustomer(admin, customerId, subscriptionId, { rewardReferrer })
          console.log(`Granted Pro via checkout for Stripe customer ${customerId}`)
        } else {
          const email = session.customer_details?.email ?? session.customer_email
          if (email) {
            const granted = await grantProByEmail(admin, email, {
              stripeCustomerId: customerId ?? undefined,
              stripeSubscriptionId: subscriptionId,
            })
            if (granted) {
              console.log(`Granted Pro via checkout email ${email}`)
            } else {
              console.warn(`checkout.session.completed: no profile for email ${email}`)
            }
          } else {
            console.warn('checkout.session.completed: missing user id, customer, and email')
          }
        }
        break
      }

      case 'customer.subscription.updated': {
        const subscription = event.data.object as Stripe.Subscription
        const customerId =
          typeof subscription.customer === 'string' ? subscription.customer : null
        const subscriptionId = subscription.id
        const userId = subscription.metadata?.supabase_user_id

        if (subscriptionIsActive(subscription.status)) {
          const trialing = subscription.status === 'trialing'
          if (userId) {
            const granted = await grantPro(admin, userId, {
              stripeCustomerId: customerId ?? undefined,
              stripeSubscriptionId: subscriptionId,
              allowMissing: true,
              rewardReferrer: !trialing,
            })
            if (!granted) {
              console.warn(`customer.subscription.updated: no profile for user ${userId}`)
            } else if (trialing) {
              await markTrialCancelled(admin, userId, Boolean(subscription.cancel_at_period_end))
            } else {
              await markTrialConverted(admin, userId)
            }
          } else if (customerId) {
            await grantProByStripeCustomer(admin, customerId, subscriptionId, {
              rewardReferrer: !trialing,
            })
          }
        } else if (userId) {
          await revokePro(admin, userId)
        } else if (customerId) {
          await revokeProByStripeCustomer(admin, customerId)
        } else {
          await revokeProBySubscription(admin, subscriptionId)
        }
        break
      }

      case 'customer.subscription.deleted': {
        const subscription = event.data.object as Stripe.Subscription
        const customerId =
          typeof subscription.customer === 'string' ? subscription.customer : null
        if (customerId) {
          await revokeProByStripeCustomer(admin, customerId)
        } else {
          await revokeProBySubscription(admin, subscription.id)
        }
        break
      }

      case 'invoice.payment_failed': {
        const invoice = event.data.object as Stripe.Invoice
        const subscriptionId =
          typeof invoice.subscription === 'string' ? invoice.subscription : null
        if (subscriptionId) {
          await revokeProBySubscription(admin, subscriptionId)
        }
        break
      }

      default:
        console.log(`Unhandled Stripe event: ${event.type}`)
    }

    return new Response(JSON.stringify({ received: true }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    })
  } catch (e) {
    console.error('stripe-webhook error:', e)
    return new Response(String(e), { status: 400 })
  }
})
