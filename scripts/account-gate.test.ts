// Nothing reaches an account's data without its own token, still good (#452, B7).
import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import { createClient } from '@supabase/supabase-js'
import type { Wine } from '../src/types.ts'

const store = new Map<string, string>()
;(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
}
const { createAccountGate } = await import('../src/lib/accountGate.ts')
const { endedAccountText, forgetEndedAccount, loadEndedAccount, noteEndedAccount, unsentChangesQuestion } = await import('../src/lib/endedAccount.ts')
const { offerGuestCarryOver } = await import('../src/lib/guestCarryOver.ts')
const { queueDelete, queueUpsert, saveCellarCache, saveOutbox } = await import('../src/lib/cellarSync.ts')

beforeEach(() => store.clear())

const URL_ = 'https://fakeproj.supabase.co'
const PUBLIC = 'eyJpublic'
const jwt = (secondsLeft: number, more = {}) =>
  ['{"alg":"HS256"}', JSON.stringify({ exp: Math.floor(Date.now() / 1000) + secondsLeft, ...more }), 'sig'].map((part) => Buffer.from(part).toString('base64url')).join('.')
const DATA = ['/rest/v1/wines', '/rest/v1/rpc/claim_signup_event', '/rest/v1/profiles?select=*', '/storage/v1/object/wine-photos/a.jpg', '/functions/v1/scan-label', '/auth/v1/user', '/auth/v1/user/identities/authorize?provider=google']

function gate(answer: () => Response = () => Response.json({})) {
  const sent: string[] = []
  const it = createAccountGate(PUBLIC)
  const send = it.guard(async (input) => {
    sent.push(new URL(String(input)).pathname)
    return answer()
  })
  return { ...it, sent, send: (path: string, token?: string) => send(`${URL_}${path}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} }) }
}

test('account data is refused, as if there were no connection, without a good token of its own (#452)', async () => {
  for (const [name, token] of Object.entries({ none: undefined, public: PUBLIC, expired: jwt(-60), 'about to run out': jwt(3), 'a public key that is a JWT without an end': jwt(0, { exp: undefined, role: 'anon' }), nonsense: 'abc' })) {
    const { send, sent } = gate()
    for (const path of DATA) await assert.rejects(send(path, token), { name: 'TypeError', message: 'Failed to fetch' }, `${name} ${path}`)
    assert.deepEqual(sent, [], name)
  }
  const { send, sent } = gate()
  for (const path of DATA) await send(path, jwt(3600))
  assert.equal(sent.length, DATA.length)
})

test('signing in, renewing and the connection check always go through (#452)', async () => {
  const { send, sent } = gate()
  for (const path of ['/auth/v1/settings', '/auth/v1/token?grant_type=refresh_token', '/auth/v1/signup', '/auth/v1/otp', '/auth/v1/logout?scope=local', '/auth/v1/verify', '/auth/v1/recover']) await send(path, PUBLIC)
  assert.equal(sent.length, 7)
})

test("a token just received lasts as long as the server said, on a phone whose clock is wrong (#452)", async () => {
  const token = jwt(-7200)
  const { send, sent, holds } = gate(() => Response.json({ access_token: token, expires_in: 3600 }))
  assert.equal(holds(token), false)
  await send('/auth/v1/token?grant_type=refresh_token')
  assert.equal(holds(token), true)
  await send('/rest/v1/wines', token)
  assert.deepEqual(sent, ['/auth/v1/token', '/rest/v1/wines'])
})

test('supabase-js itself, falling back to the public key or carrying an old token, sends nothing (#452)', async () => {
  const sent: string[] = []
  for (const accessToken of [undefined, async () => jwt(-60)]) {
    const client = createClient(URL_, PUBLIC, {
      ...(accessToken ? { accessToken } : { auth: { persistSession: false } }),
      global: { fetch: createAccountGate(PUBLIC).guard(async (input) => (sent.push(String(input)), Response.json([]))) },
    })
    const results = await Promise.all([
      client.from('wines').insert({ id: 'x' }),
      client.from('wines').delete().eq('id', 'x'),
      client.rpc('anything'),
      client.functions.invoke('scan-label', { body: {} }),
      client.storage.from('wine-photos').upload('a.jpg', new Blob(['x'])),
    ])
    for (const { error } of results) assert.ok(error)
  }
  assert.deepEqual(sent, [])
})

const wine = (id: string) => ({ id, name: id }) as Wine

test('a guest the server gave up on: every saved and unsent wine is kept for the next account (#452)', () => {
  saveCellarCache('guest', [wine('1'), wine('2')])
  saveOutbox('guest', queueDelete(queueUpsert([], wine('new')), '2'))
  const ended = noteEndedAccount({ id: 'guest', guest: true })
  assert.equal(endedAccountText(ended), "We couldn't reopen your guest account. Your wines are still on this phone. Sign in or try Decanti and we'll offer to bring them over.")
  assert.deepEqual(loadEndedAccount(), ended, 'still said after a relaunch')
  assert.deepEqual(offerGuestCarryOver('next', () => 'n')?.map((w) => w.name).sort(), ['1', 'new'])
  forgetEndedAccount()
  assert.equal(loadEndedAccount(), null)
})

test('a signed-in account the server gave up on: said plainly, and its wines are offered to nobody (#452)', () => {
  saveCellarCache('ann', [wine('1')])
  assert.equal(endedAccountText(noteEndedAccount({ id: 'ann', guest: false })), 'Your sign-in ran out. Sign in again.')
  saveOutbox('ann', queueUpsert([], wine('new')))
  assert.equal(
    endedAccountText(noteEndedAccount({ id: 'ann', guest: false })),
    'Your sign-in ran out. Sign in again. Changes you made offline are saved on this phone and are sent when you sign back in to this account.',
  )
  assert.equal(offerGuestCarryOver('next'), null)
})

test('signing out with unsent changes says how many stay (#452)', () => {
  assert.equal(unsentChangesQuestion(3).message, "3 changes haven't reached your account. They stay on this phone until you sign in to it again.")
  assert.equal(unsentChangesQuestion(1).message, "1 change hasn't reached your account. It stays on this phone until you sign in to it again.")
})

test("a write for one account never carries another's token (#452)", async () => {
  const mine = jwt(3600, { sub: 'ann' })
  const writes: [string, RequestInit][] = [
    ['/rest/v1/wines', { method: 'POST', body: JSON.stringify({ id: 'w', user_id: 'ann' }) }],
    ['/rest/v1/wines', { method: 'POST', body: JSON.stringify([{ id: 'v', user_id: 'ann' }, { id: 'w', user_id: 'ann' }]) }],
    ['/rest/v1/wines?id=eq.w&user_id=eq.ann', { method: 'DELETE' }],
    ['/storage/v1/object/wine-photos/ann/w/1.jpg', { method: 'POST', body: new Blob(['x']) }],
    ['/storage/v1/object/list/wine-photos', { method: 'POST', body: JSON.stringify({ prefix: 'ann/w' }) }],
    ['/storage/v1/object/wine-photos', { method: 'DELETE', body: JSON.stringify({ prefixes: ['ann/w/1.jpg'] }) }],
  ]
  for (const [token, name] of [[mine, 'her own'], [jwt(3600, { sub: 'bob' }), "another's"], [jwt(3600), "nobody's"]]) {
    let sent = 0
    const send = createAccountGate(PUBLIC).guard(async () => (sent++, Response.json({})))
    for (const [path, init] of writes) {
      const request = send(`${URL_}${path}`, { ...init, headers: { Authorization: `Bearer ${token}` } })
      if (token === mine) await request
      else await assert.rejects(request, { message: 'Failed to fetch' }, `${name}: ${init.method} ${path}`)
    }
    assert.equal(sent, token === mine ? writes.length : 0, name)
  }
})

test('the app hears when the server accepts a token, and not from a Wi-Fi sign-in page (#452)', async () => {
  const heard: string[] = []
  const token = jwt(3600, { sub: 'ann' })
  let answer = () => Response.json([])
  const it = createAccountGate(PUBLIC)
  const stop = it.whenAnswered((t) => heard.push(t))
  const send = it.guard(async () => answer())
  const ask = () => send(`${URL_}/rest/v1/wines`, { headers: { Authorization: `Bearer ${token}` } })
  await ask()
  answer = () => new Response('{}', { status: 503 })
  await ask()
  answer = () => new Response('<html>Sign in to the Wi-Fi</html>', { headers: { 'content-type': 'text/html' } })
  await ask()
  assert.deepEqual(heard, [token])
  stop()
  answer = () => Response.json([])
  await ask()
  assert.equal(heard.length, 1)
})
