import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { createServer, type ViteDevServer } from 'vite'

const server: ViteDevServer = await createServer({
  server: { middlewareMode: true },
  appType: 'custom',
  logLevel: 'error',
})
const trial = await server.ssrLoadModule('/supabase/functions/_shared/proTrial.ts')

test.after(async () => {
  await server.close()
})

test('RevenueCat stores map to the saved trial store', () => {
  assert.equal(trial.trialStore('APP_STORE'), 'app_store')
  assert.equal(trial.trialStore('MAC_APP_STORE'), 'app_store')
  assert.equal(trial.trialStore('PLAY_STORE'), 'play_store')
  assert.equal(trial.trialStore('AMAZON'), 'other')
  assert.equal(trial.trialStore(null), 'other')
  assert.equal(trial.trialStore(undefined), 'other')
})

test('a RevenueCat STRIPE event is saved as other, not stripe', () => {
  assert.equal(trial.trialStore('STRIPE'), 'other')
})

test('the webhook uses the shared mapping', () => {
  const src = readFileSync('supabase/functions/revenuecat-webhook/index.ts', 'utf8')
  assert.match(src, /import \{[^}]*\btrialStore\b[^}]*\} from '\.\.\/_shared\/proTrial\.ts'/)
  assert.doesNotMatch(src, /function trialStore\b/)
  assert.doesNotMatch(src, /stripe/i)
})

for (const file of ['supabase/schema.sql', 'supabase/run-in-sql-editor.sql', 'scripts/reset-profile.sql']) {
  test(`${file} does not bring back Stripe`, () => {
    const sql = readFileSync(file, 'utf8')
    assert.doesNotMatch(sql, /stripe/i)
  })
}

test('the store check no longer allows stripe', () => {
  const sql = readFileSync('supabase/migrations/20261221_drop_stripe_leftovers.sql', 'utf8')
  assert.match(sql, /drop column if exists stripe_customer_id/)
  assert.match(sql, /drop column if exists stripe_subscription_id/)
  assert.match(sql, /check \(store in \('app_store', 'play_store', 'other'\)\)/)
})
