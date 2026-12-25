import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import assert from 'node:assert/strict'
import test from 'node:test'
import { lookUpFriend } from '../supabase/functions/_shared/friendLookup.ts'
import { ASKED_BY_OWNER, ASKED_OWNER, BLOCKED_BY_OWNER, BLOCKED_OWNER, DECLINED, email, FRIEND, GUEST, OWNER, PEOPLE_SQL, PHOTO, schemaFiles, STEP_1, STRANGER } from './support/friends-database.ts'
import { missingPrograms, startApi, token, type Api } from './support/postgrest.ts'

/**
 * Issue #593: the friend lookup limit through the find-friend function's own
 * code, supabase-js, a real PostgREST and a real Postgres with every migration.
 * The rule: no answer about an address without a counted try. Not covered: the
 * function's few lines of HTTP around that code, and Supabase's own sign-in check.
 */

const skip = missingPrograms()
let api: Api
const found = { id: OWNER, display_name: 'Name 1', avatar_url: PHOTO }
/** One address with an account and one without. */
const ADDRESSES = [email(OWNER), 'nobody@example.com']

/** supabase-js as the edge function makes it. `before` sees each request first. */
const server = (before: (path: string) => unknown = () => undefined): SupabaseClient =>
  createClient(api.url, token({ role: 'service_role' }), {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: async (input, init) => {
        const path = String(input).replace(`${api.url}/rest/v1`, '')
        await before(path)
        return fetch(api.url + path, init)
      },
    },
  })
const tries = (person: string) => Number(api.sql(`select count(*) from public.friend_lookups where user_id = '${person}'`))

test('the friend lookup limit over HTTP', { skip }, async (t) => {
  api = await startApi([...schemaFiles().map(({ sql }) => sql), PEOPLE_SQL])
  t.after(() => api.stop())

  await t.test('found or not, 20 tries are answered and counted; past them nothing is', async () => {
    for (let n = 1; n <= 20; n++) {
      const answer = await lookUpFriend(server(), { id: FRIEND }, ` ${ADDRESSES[n % 2]} `)
      assert.deepEqual(answer, { status: 200, body: { profile: n % 2 ? null : found } })
      assert.equal(tries(FRIEND), n)
    }
    const asked: string[] = []
    for (const address of ADDRESSES) {
      const answer = await lookUpFriend(server((path) => asked.push(path)), { id: FRIEND }, address)
      assert.deepEqual(answer, { status: 429, body: { error: 'Too many tries. Try again tomorrow.', code: 'rate_limited' } })
    }
    assert.deepEqual(asked, ['/rpc/count_friend_lookup', '/rpc/count_friend_lookup'], 'never looked up')
    assert.equal(tries(FRIEND), 20)
  })

  await t.test('60 at once get 20 answers', async () => {
    const answers = await Promise.all(Array.from({ length: 60 }, (_, n) => lookUpFriend(server(), { id: DECLINED }, ADDRESSES[n % 2])))
    assert.equal(answers.filter(({ status }) => status === 200).length, 20)
    assert.equal(answers.filter(({ status }) => status === 429).length, 40)
    assert.equal(tries(DECLINED), 20)
  })

  await t.test('the try is saved before the lookup starts, and stays when the lookup fails', async () => {
    let savedFirst = 0
    const drops = server((path) => {
      if (path !== '/rpc/friend_lookup_result') return
      savedFirst = tries(STRANGER)
      throw new TypeError('connection lost')
    })
    await assert.rejects(lookUpFriend(drops, { id: STRANGER }, email(OWNER)), { message: /connection lost/ })
    assert.equal(savedFirst, 1)
    assert.equal(tries(STRANGER), 1)
  })

  await t.test("a try that can't be counted gets no answer", async () => {
    const asked: string[] = []
    const cannotCount = server((path) => {
      asked.push(path)
      if (path === '/rpc/count_friend_lookup') throw new TypeError('connection lost')
    })
    await assert.rejects(lookUpFriend(cannotCount, { id: STRANGER }, email(OWNER)), { message: /connection lost/ })
    assert.deepEqual(asked, ['/rpc/count_friend_lookup'])
  })

  await t.test('guests are refused, blocked people find nothing, and only a plain address is looked up', async () => {
    assert.equal((await lookUpFriend(server(), { id: GUEST, is_anonymous: true }, email(OWNER))).status, 403)
    for (const person of [BLOCKED_BY_OWNER, BLOCKED_OWNER]) {
      assert.deepEqual((await lookUpFriend(server(), { id: person }, email(OWNER))).body, { profile: null })
      assert.equal(tries(person), 1)
    }
    const none = server((path) => assert.fail(`asked ${path}`))
    for (const odd of [undefined, null, 7, {}, [email(OWNER)], { eq: email(OWNER) }, '', '  ']) {
      assert.deepEqual(await lookUpFriend(none, { id: ASKED_OWNER }, odd), { status: 200, body: { profile: null } })
    }
    for (const pattern of ['%', 'person_@example.com', `${email(OWNER)}&limit=1`]) {
      assert.deepEqual((await lookUpFriend(server(), { id: ASKED_OWNER }, pattern)).body, { profile: null })
    }
    assert.equal(tries(ASKED_OWNER), 3)
  })

  await t.test('the app has no other way to look anyone up: the same refusal, found or not', async () => {
    const calls = (address: string): [string, Record<string, unknown>][] => [
      ['find_profile_by_email', { lookup_email: address }],
      ['friend_lookup_result', { p_user: ASKED_BY_OWNER, p_email: address }],
      ['count_friend_lookup', { p_user: ASKED_BY_OWNER }],
    ]
    const headers: Record<string, string>[] = [{}, { accept: 'text/csv' }, { accept: 'application/octet-stream' }, { prefer: 'count=exact' }, { prefer: 'return=minimal' }, { range: '0-0' }]
    for (const role of ['authenticated', 'anon']) {
      const authorization = `Bearer ${token({ role, sub: ASKED_BY_OWNER })}`
      for (const header of headers) {
        for (const query of ['', '?select=id', '?limit=1', '?display_name=not.is.null']) {
          const ask = async (address: string) =>
            Promise.all(
              calls(address).map(async ([name, args]) => {
                const response = await fetch(`${api.url}/rpc/${name}${query}`, { method: 'POST', headers: { authorization, 'content-type': 'application/json', ...header }, body: JSON.stringify(args) })
                return [response.status, await response.text()]
              }),
            )
          const [hit, miss] = [await ask(ADDRESSES[0]), await ask(ADDRESSES[1])]
          assert.deepEqual(hit, miss)
          for (const [status, text] of hit) {
            assert.ok(Number(status) >= 400, String(text))
            if (!query && Object.keys(header).length === 0) assert.match(String(text), /permission denied for function/)
          }
        }
      }
      for (const method of ['GET', 'HEAD']) {
        const statuses = await Promise.all(ADDRESSES.map(async (address) => (await fetch(`${api.url}/rpc/find_profile_by_email?lookup_email=${address}`, { method, headers: { authorization } })).status))
        assert.equal(statuses[0], statuses[1])
        assert.ok(statuses[0] >= 400, `${method} ${statuses[0]}`)
      }
      const table = await fetch(`${api.url}/friend_lookups`, { headers: { authorization } })
      assert.ok(table.status === 401 || table.status === 403)
    }
    assert.equal(tries(ASKED_BY_OWNER), 0)
  })
})

test('until step 2, installed builds get the same answers over HTTP, and the same limit', { skip }, async (t) => {
  api = await startApi([...schemaFiles(STEP_1).map(({ sql }) => sql), PEOPLE_SQL])
  t.after(() => api.stop())
  const app = createClient(api.url, token({ role: 'authenticated', sub: STRANGER }), {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: (input, init) => fetch(String(input).replace('/rest/v1', ''), init) },
  })
  for (let n = 1; n <= 20; n++) {
    const { data, error } = await app.rpc('find_profile_by_email', { lookup_email: ADDRESSES[n % 2] })
    assert.deepEqual([data, error], [n % 2 ? [] : [found], null])
    assert.equal(tries(STRANGER), n)
  }
  for (const address of ADDRESSES) {
    const { data, error, status } = await app.rpc('find_profile_by_email', { lookup_email: address })
    assert.deepEqual([data, error?.code, status], [null, 'PT429', 429])
  }
  assert.equal((await lookUpFriend(server(), { id: STRANGER }, email(OWNER))).status, 429, 'one count for both ways')
})
