import assert from 'node:assert/strict'
import test from 'node:test'
import { createServer, type ViteDevServer } from 'vite'

const server: ViteDevServer = await createServer({
  server: { middlewareMode: true },
  appType: 'custom',
  logLevel: 'error',
})
const trial = await server.ssrLoadModule('/supabase/functions/_shared/proTrial.ts')
const client = await server.ssrLoadModule('/src/lib/proTrial.ts')

test.after(async () => {
  await server.close()
})

const DAY = 24 * 60 * 60 * 1000
const now = Date.parse('2026-12-06T12:00:00Z')
const endsIn = (days: number) => new Date(now + days * DAY).toISOString()

test('the reminder goes out within two days of the trial ending, once', () => {
  assert.equal(trial.trialReminderDue({ ends_at: endsIn(1.5) }, now), true)
  assert.equal(trial.trialReminderDue({ ends_at: endsIn(3) }, now), false)
  assert.equal(trial.trialReminderDue({ ends_at: endsIn(-1) }, now), false)
  assert.equal(
    trial.trialReminderDue({ ends_at: endsIn(1), reminder_sent_at: endsIn(-1) }, now),
    false,
  )
})

test('no reminder after a cancel or a conversion', () => {
  assert.equal(trial.trialReminderDue({ ends_at: endsIn(1), cancelled_at: endsIn(-2) }, now), false)
  assert.equal(trial.trialReminderDue({ ends_at: endsIn(1), converted_at: endsIn(-2) }, now), false)
})

test('a trial is active until it ends or converts', () => {
  assert.equal(trial.trialIsActive({ ends_at: endsIn(5) }, now), true)
  assert.equal(trial.trialIsActive({ ends_at: endsIn(-1) }, now), false)
  assert.equal(trial.trialIsActive({ ends_at: endsIn(5), converted_at: endsIn(0) }, now), false)
  assert.equal(trial.trialIsActive(null, now), false)
})

test('the reminder names the store and the day', () => {
  const tomorrow = trial.trialReminderMessage({ ends_at: endsIn(1), store: 'play_store' }, now)
  assert.equal(tomorrow.title, 'Your Decanti Pro trial ends tomorrow')
  assert.match(tomorrow.body, /Google Play/)
  const twoDays = trial.trialReminderMessage({ ends_at: endsIn(2), store: 'app_store' }, now)
  assert.equal(twoDays.title, 'Your Decanti Pro trial ends in 2 days')
})

test('store trial periods convert to days when they can', () => {
  assert.equal(client.trialPeriodDays({ unit: 'WEEK', value: 2 }), 14)
  assert.equal(client.trialPeriodDays({ unit: 'DAY', value: 14 }), 14)
  assert.equal(client.trialPeriodDays({ unit: 'MONTH', value: 1 }), null)
})

test('a trial starts on a first purchase or a resubscribe, not on a paid renewal', () => {
  assert.equal(trial.eventStartsTrial('INITIAL_PURCHASE', 'TRIAL'), true)
  assert.equal(trial.eventStartsTrial('RENEWAL', 'TRIAL'), true)
  assert.equal(trial.eventStartsTrial('RENEWAL', 'NORMAL'), false)
  assert.equal(trial.eventStartsTrial('INITIAL_PURCHASE', 'NORMAL'), false)
  assert.equal(trial.eventStartsTrial('PRODUCT_CHANGE', 'TRIAL'), false)
  assert.equal(trial.eventStartsTrial('UNCANCELLATION', 'TRIAL'), false)
})
