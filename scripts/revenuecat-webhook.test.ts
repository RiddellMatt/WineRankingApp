import assert from 'node:assert/strict'
import test from 'node:test'
import { createServer, type ViteDevServer } from 'vite'

/**
 * Runs the real revenuecat-webhook function, with the real supabase-js, against
 * a small stand-in for the database and PostHog. A trial can't be bought from
 * here, so this covers everything after the store: what a trial's start,
 * cancellation, conversion and end save and report (#393).
 */

const USER = '11111111-1111-4111-8111-111111111111'
const AUTH = 'test-webhook-value'
const DAY = 24 * 60 * 60 * 1000

let handler: (req: Request) => Promise<Response>
;(globalThis as Record<string, unknown>).Deno = {
  env: {
    get: (name: string) =>
      ({
        SUPABASE_URL: 'https://db.test',
        SUPABASE_SECRET_KEYS: '{"default":"sb_secret_test"}',
        REVENUECAT_WEBHOOK_AUTHORIZATION: AUTH,
        POSTHOG_KEY: 'phc_test',
        POSTHOG_HOST: 'https://posthog.test',
      })[name],
  },
  serve: (fn: typeof handler) => {
    handler = fn
  },
}

type Row = Record<string, unknown>
let profile: Row | null
let trial: Row | null
let events: { event: string; distinct_id: string; properties: Row }[]
let rewards: number

function start() {
  profile = { id: USER, is_pro: false, pro_until: null, bonus_pro_days: 0 }
  trial = null
  events = []
  rewards = 0
}

const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const req = new Request(input, init)
  const url = new URL(req.url)
  const body = req.method === 'GET' ? null : await req.json()
  if (url.host === 'posthog.test') {
    events.push(body)
    return reply({ status: 1 })
  }
  if (url.pathname === `/auth/v1/admin/users/${USER}`) return reply({ id: USER, user_metadata: {} })
  if (url.pathname === '/rest/v1/rpc/reward_referrer_on_payment') {
    rewards += 1
    return reply(null)
  }
  if (url.pathname === '/rest/v1/profiles') {
    assert.equal(url.searchParams.get('id'), `eq.${USER}`)
    if (req.method === 'PATCH' && profile) Object.assign(profile, body)
    return reply(profile ? [profile] : [])
  }
  if (url.pathname === '/rest/v1/pro_trials') {
    if (req.method === 'POST') {
      assert.equal(url.searchParams.get('on_conflict'), 'user_id')
      trial = { ...trial, ...(Array.isArray(body) ? body[0] : body) }
      return reply([], 201)
    }
    assert.equal(url.searchParams.get('user_id'), `eq.${USER}`)
    assert.equal(url.searchParams.get('converted_at'), 'is.null')
    const open = trial && trial.converted_at === null
    if (open) Object.assign(trial!, body)
    return reply(open ? [{ user_id: USER }] : [])
  }
  throw new Error(`Unexpected request: ${req.method} ${req.url}`)
}) as typeof fetch

const server: ViteDevServer = await createServer({
  server: { middlewareMode: true },
  appType: 'custom',
  logLevel: 'error',
  resolve: {
    alias: { 'https://esm.sh/@supabase/supabase-js@2.49.1': '@supabase/supabase-js' },
  },
})
await server.ssrLoadModule('/supabase/functions/revenuecat-webhook/index.ts')

test.after(async () => {
  await server.close()
})

function send(event: Row, authorization = AUTH) {
  return handler(
    new Request('https://fn.test/revenuecat-webhook', {
      method: 'POST',
      headers: { authorization },
      body: JSON.stringify({
        api_version: '1.0',
        event: {
          app_user_id: USER,
          entitlement_ids: ['pro'],
          environment: 'SANDBOX',
          product_id: 'decanti_pro_annual',
          store: 'APP_STORE',
          ...event,
        },
      }),
    }),
  )
}

const ends = Date.now() + 14 * DAY
const trialStart = { type: 'INITIAL_PURCHASE', period_type: 'TRIAL', expiration_at_ms: ends }

test('a trial start turns Pro on, saves its end date and reports trial_started', async () => {
  start()
  const res = await send(trialStart)
  assert.equal(res.status, 200)
  assert.equal(profile?.is_pro, true)
  assert.equal(trial?.user_id, USER)
  assert.equal(trial?.store, 'app_store')
  assert.equal(trial?.ends_at, new Date(ends).toISOString())
  assert.equal(trial?.reminder_sent_at, null)
  assert.equal(rewards, 0, 'a free trial is not a payment, so no referral reward')
  assert.deepEqual(
    events.map((e) => [e.event, e.distinct_id, e.properties]),
    [['trial_started', USER, { store: 'app_store', platform: 'server', app_env: 'release' }]],
  )
})

test('cancelling during the trial keeps Pro until it expires', async () => {
  start()
  await send(trialStart)
  await send({ type: 'CANCELLATION', period_type: 'TRIAL' })
  assert.equal(profile?.is_pro, true)
  assert.ok(trial?.cancelled_at)
  await send({ type: 'EXPIRATION', period_type: 'TRIAL' })
  assert.equal(profile?.is_pro, false)
  assert.deepEqual(events.map((e) => e.event), ['trial_started', 'trial_cancelled'])
})

test('a trial that turns into a paid plan is reported once and pays the referral', async () => {
  start()
  await send(trialStart)
  await send({ type: 'RENEWAL', period_type: 'NORMAL', is_trial_conversion: true })
  await send({ type: 'RENEWAL', period_type: 'NORMAL' })
  assert.equal(profile?.is_pro, true)
  assert.ok(trial?.converted_at)
  assert.equal(rewards, 2, 'called on each payment; the database pays only once')
  assert.deepEqual(events.map((e) => e.event), ['trial_started', 'trial_converted'])
})

test('a yearly purchase without a trial records no trial', async () => {
  start()
  await send({ type: 'INITIAL_PURCHASE', period_type: 'NORMAL', expiration_at_ms: ends })
  assert.equal(profile?.is_pro, true)
  assert.equal(trial, null)
  assert.deepEqual(events, [])
})

test('a call without the right authorization changes nothing', async () => {
  start()
  const res = await send(trialStart, 'wrong')
  assert.equal(res.status, 401)
  assert.equal(profile?.is_pro, false)
  assert.equal(trial, null)
})
