import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  REDEEM_FAILED_ATTEMPTS_PER_DAY,
  redeemAttemptAllowed,
  reserveRedeemAttempt,
} from '../supabase/functions/_shared/redeemLimit'
import { SERVER_ERROR_DISTINCT_ID, serverErrorEvent } from '../supabase/functions/_shared/serverError'
import { countsAsSuccessfulAttempt, promoResponse } from '../supabase/functions/_shared/promoCode'

type Row = { id: number; user_id: string; succeeded: boolean; created_at: string }

/** Just enough of the Supabase client for pro_code_attempts, in memory. */
function fakeAdmin(opts: { failInsert?: boolean } = {}) {
  const rows: Row[] = []
  let nextId = 1
  const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 0))
  const from = () => ({
    insert: (values: { user_id: string }) => ({
      select: () => ({
        single: async () => {
          await tick()
          if (opts.failInsert) return { data: null, error: { message: 'relation does not exist' } }
          const row = { id: nextId++, user_id: values.user_id, succeeded: false, created_at: new Date().toISOString() }
          rows.push(row)
          return { data: { id: row.id }, error: null }
        },
      }),
    }),
    select: () => {
      const filters: ((r: Row) => boolean)[] = []
      const q = {
        eq: (col: keyof Row, v: unknown) => (filters.push((r) => r[col] === v), q),
        gte: (col: keyof Row, v: string) => (filters.push((r) => String(r[col]) >= v), q),
        lte: (col: keyof Row, v: number) => (filters.push((r) => (r[col] as number) <= v), q),
        then: (resolve: (v: { count: number; error: null }) => void) =>
          tick().then(() => resolve({ count: rows.filter((r) => filters.every((f) => f(r))).length, error: null })),
      }
      return q
    },
    update: (values: Partial<Row>) => ({
      eq: async (_col: 'id', id: number) => {
        const row = rows.find((r) => r.id === id)
        if (row) Object.assign(row, values)
        return { error: null }
      },
    }),
  })
  return { admin: { from } as never, rows }
}

test('a few wrong codes a day are allowed, then attempts stop', () => {
  assert.equal(redeemAttemptAllowed(1), true)
  assert.equal(redeemAttemptAllowed(REDEEM_FAILED_ATTEMPTS_PER_DAY), true)
  assert.equal(redeemAttemptAllowed(REDEEM_FAILED_ATTEMPTS_PER_DAY + 1), false)
})

test('a parallel burst of guesses only gets the daily allowance through', async () => {
  const { admin } = fakeAdmin()
  const results = await Promise.all(
    Array.from({ length: 20 }, () => reserveRedeemAttempt(admin, 'user-a')),
  )
  assert.equal(results.filter((r) => r.allowed).length, REDEEM_FAILED_ATTEMPTS_PER_DAY)
})

test('a successful code does not count against the account', async () => {
  const { admin } = fakeAdmin()
  for (let i = 0; i < REDEEM_FAILED_ATTEMPTS_PER_DAY + 3; i++) {
    const r = await reserveRedeemAttempt(admin, 'user-b')
    assert.equal(r.allowed, true)
    if (r.allowed) await r.markSucceeded()
  }
})

test('other accounts are not affected', async () => {
  const { admin } = fakeAdmin()
  for (let i = 0; i < REDEEM_FAILED_ATTEMPTS_PER_DAY + 1; i++) await reserveRedeemAttempt(admin, 'user-c')
  assert.equal((await reserveRedeemAttempt(admin, 'user-d')).allowed, true)
})

test('a missing attempts table lets the attempt through and returns the error', async () => {
  const { admin } = fakeAdmin({ failInsert: true })
  const r = await reserveRedeemAttempt(admin, 'user-e')
  assert.equal(r.allowed, true)
  assert.ok(r.error)
})

test('server errors go to error tracking without a user or person profile', () => {
  const e = serverErrorEvent('scan-label', new TypeError('boom'), { step: 'gemini' })
  assert.equal(e.event, '$exception')
  assert.equal(e.distinct_id, SERVER_ERROR_DISTINCT_ID)
  assert.equal(e.properties.$process_person_profile, false)
  assert.equal(e.properties.function, 'scan-label')
  assert.equal(e.properties.step, 'gemini')
  assert.deepEqual(e.properties.$exception_list, [
    { type: 'TypeError', value: 'scan-label: boom', mechanism: { handled: true, synthetic: false } },
  ])
})

test('Supabase error objects keep their message, and long messages are cut', () => {
  const pg = serverErrorEvent('redeem-pro', { message: 'permission denied', code: '42501' })
  const list = pg.properties.$exception_list as { value: string }[]
  assert.equal(list[0].value, 'redeem-pro: permission denied')
  const long = serverErrorEvent('x', 'y'.repeat(2000))
  assert.equal((long.properties.$exception_list as { value: string }[])[0].value.length, 500)
})

test('promo codes: ok and already unlock, other outcomes explain themselves', () => {
  assert.deepEqual(promoResponse('ok'), { unlock: true })
  assert.deepEqual(promoResponse('already'), { unlock: true })
  const expired = promoResponse('expired')
  assert.equal(expired.unlock, false)
  if (!expired.unlock) assert.equal(expired.body.code, 'expired')
  const usedUp = promoResponse('used_up')
  if (!usedUp.unlock) assert.equal(usedUp.body.code, 'used_up')
  for (const bad of ['invalid', null, undefined, 'something new']) {
    const r = promoResponse(bad)
    assert.equal(r.unlock, false)
    if (!r.unlock) assert.equal(r.body.error, 'That code is not valid.')
  }
})

test('promo codes: only an unknown code counts as a wrong guess', () => {
  for (const o of ['ok', 'already', 'expired', 'used_up']) assert.equal(countsAsSuccessfulAttempt(o), true)
  for (const o of ['invalid', null]) assert.equal(countsAsSuccessfulAttempt(o), false)
})
