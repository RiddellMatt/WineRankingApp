import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { connect } from 'node:net'
import { networkInterfaces } from 'node:os'
import { after, test } from 'node:test'
import { createServer } from 'vite'
import { TEST_SERVER_KEY } from '../src/lib/testServer.ts'
import { SECOND_USER_ID } from './harness/backend.mjs'
import { createStandIn, FRIEND_FLOW, PHOTO_FLOW, REFUSED_FRIEND, WISH_FLOW } from './harness/standIn.mjs'

// The simulator's stand-in server (#648) over real HTTP, and what decides
// whether a build of the app may use one.

const closers: (() => unknown)[] = []
after(() => Promise.all(closers.map((close) => close())))

type Ask = { method?: string; signal?: AbortSignal; body?: unknown; token?: string; key?: string; headers?: Record<string, string> }

async function standIn(options: { clock?: () => number; savesWaitMs?: number; seenWaitMs?: number } = {}) {
  const lines: string[] = []
  const made = createStandIn({ log: (line: string) => void lines.push(line), settleMs: 300, ...options })
  const { port } = await made.listen(0) as { port: number }
  closers.push(() => new Promise((done) => {
    made.server.close(done)
    made.server.closeAllConnections()
  }))
  const at = `http://127.0.0.1:${port}`
  const ask = (path: string, { method = 'GET', body, token = TEST_SERVER_KEY, key = TEST_SERVER_KEY, headers, signal }: Ask = {}) =>
    fetch(at + path, { method, signal, body: body === undefined ? undefined : JSON.stringify(body), headers: { apikey: key, authorization: `Bearer ${token}`, origin: 'capacitor://localhost', ...headers } })
  const verdict = async (name = 'guest-first-run', wait = 0) => (await (await fetch(`${at}/stand-in/check?name=${name}&wait=${wait}`)).text()).trim()
  const guest = async () => {
    const { access_token: token, user, expires_at: ends } = await (await ask('/auth/v1/signup', { method: 'POST', body: {} })).json() as { access_token: string; user: { id: string; is_anonymous: boolean }; expires_at: number }
    return { token, id: user.id, anonymous: user.is_anonymous, ends }
  }
  const save = (from: { token: string; id: string }, change: Record<string, unknown> = {}, ask_: Ask = {}) =>
    ask('/rest/v1/wines', { method: 'POST', token: from.token, body: { id: 'w1', user_id: from.id, name: 'Simulator Red', type: 'Red', status: 'tried', ...change }, ...ask_ })
  const mode = async (set: string) => {
    const answer = await fetch(`${at}/stand-in/mode?set=${set}`)
    return { ok: answer.ok, line: (await answer.text()).trim() }
  }
  /** What the app asks first when it saves a wine. */
  const beginSave = (from: { token: string }, ask_: Ask & { signal?: AbortSignal } = {}) =>
    ask('/storage/v1/object/list/wine-photos', { method: 'POST', token: from.token, body: {}, ...ask_ })
  return { ...made, at, port, lines, ask, verdict, guest, save, mode, beginSave }
}

test('one guest and their first wine, received once, passes; nothing at all fails', async () => {
  const server = await standIn()
  assert.match(await server.verdict(), /^DECANTI_SERVER_CHECK FAIL name=guest-first-run .*: 0 guest accounts were made, not 1; a wine arrived 0 times, not once$/)
  const guest = await server.guest()
  assert.equal(guest.anonymous, true)
  assert.equal((await server.save(guest)).ok, true)
  const kept = await (await server.ask(`/rest/v1/wines?select=*&user_id=eq.${guest.id}`, { token: guest.token })).json() as { name: string }[]
  assert.deepEqual(kept.map(({ name }) => name), ['Simulator Red'])
  assert.match(await server.verdict(), /^DECANTI_SERVER_CHECK PASS name=guest-first-run origin=capacitor:\/\/localhost requests=3 .* guests=1 wines=1 unknown=0 sockets-refused=0$/)
  assert.ok(server.lines.includes('DECANTI_SERVER POST /rest/v1/wines 201'), server.lines.join('\n'))
  assert.match(await server.verdict('no-such-check'), /FAIL .*there is no such check/)
})

test('each thing that can be wrong fails by name', async () => {
  type Server = Awaited<ReturnType<typeof standIn>>
  type Guest = Awaited<ReturnType<Server['guest']>>
  const breaks: [string, (server: Server, guest: Guest) => Promise<unknown>, RegExp][] = [
    ['a wine sent twice', (server, guest) => server.save(guest).then(() => server.save(guest)), /a wine arrived 2 times/],
    ['two wines in one request', (server, guest) => server.ask('/rest/v1/wines', { method: 'POST', token: guest.token, body: [{ id: 'a' }, { id: 'b' }] }), /a wine arrived 2 times/],
    ['two guests', (server, guest) => server.guest().then(() => server.save(guest)), /2 guest accounts were made/],
    ['another wine', (server, guest) => server.save(guest, { name: 'Another' }), /the wine is "Another"/],
    ['a wishlist wine', (server, guest) => server.save(guest, { status: 'wishlist' }), /\(wishlist\), not/],
    ['a wine with no type', (server, guest) => server.save(guest, { type: null }), /the wine's type is null, not Red/],
    ['someone else’s profile changed', (server, guest) => server.save(guest).then(() => server.ask('/rest/v1/profiles?id=eq.someone', { method: 'PATCH', token: guest.token, body: { display_name: 'x' } })), /not the guest's own: PATCH \/rest\/v1\/profiles\?id=eq\.someone/],
    ['every profile changed', (server, guest) => server.save(guest).then(() => server.ask('/rest/v1/profiles', { method: 'PATCH', token: guest.token, body: {} })), /not the guest's own: PATCH \/rest\/v1\/profiles$/],
    ['someone else’s wines read', (server, guest) => server.save(guest).then(() => server.ask('/rest/v1/wines?user_id=eq.someone', { token: guest.token })), /not the guest's own: GET \/rest\/v1\/wines\?user_id=eq\.someone/],
    ['someone else’s wine', (server, guest) => server.save(guest, { user_id: 'x' }), /isn't the guest's own/],
    ['no token', (server, guest) => server.save({ ...guest, token: TEST_SERVER_KEY }), /without the guest's token: POST \/rest\/v1\/wines/],
    ['another key', (server, guest) => server.save(guest).then(() => server.ask('/auth/v1/settings', { key: 'x' })), /GET \/auth\/v1\/settings \(another key\)/],
    ['an unknown request', (server, guest) => server.save(guest).then(() => server.ask('/rest/v1/brand_new_table', { token: guest.token })), /doesn't know: GET \/rest\/v1\/brand_new_table/],
  ]
  await Promise.all(breaks.map(async ([name, happens, says]) => {
    const server = await standIn()
    await happens(server, await server.guest())
    const line = await server.verdict()
    assert.match(line, /^DECANTI_SERVER_CHECK FAIL /, name)
    assert.match(line, says, name)
  }))
  const server = await standIn()
  assert.equal((await server.ask('/nowhere')).status, 501)
})

test('a second copy just after the first still counts, and the check waits no longer than it is told', async () => {
  const server = await standIn()
  const guest = await server.guest()
  setTimeout(() => void server.save(guest), 200)
  setTimeout(() => void server.save(guest), 450)
  assert.match(await server.verdict('guest-first-run', 5), /FAIL .*a wine arrived 2 times/)
  const began = Date.now()
  assert.match(await (await standIn()).verdict('guest-first-run', 1), /FAIL/)
  assert.ok(Date.now() - began < 2500)
})

/** One request exactly as written: fetch would tidy the path. */
const raw = (port: number, request: string) => new Promise<string>((done, failed) => {
  let answer = ''
  const socket = connect(port, '127.0.0.1', () => socket.write(request))
  socket.on('data', (data) => (answer += String(data))).on('close', () => done(answer)).on('error', failed)
})

test('a path that makes no sense is an unknown request, and the server keeps running', async () => {
  for (const [request, status, says] of [
    ['GET // HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n', 501, /doesn't know: GET \/\/$/],
    ['GET // HTTP/1.1\r\nHost: x\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n', 503, /doesn't know: WebSocket \/\/$/],
  ] as const) {
    const server = await standIn()
    assert.match(await raw(server.port, request), new RegExp(`^HTTP/1\\.1 ${status} `))
    await server.save(await server.guest())
    assert.match(await server.verdict(), says)
  }
})

test('it uses real time, and a token that has ended is refused', async () => {
  let now = Date.now()
  const server = await standIn({ clock: () => now })
  const guest = await server.guest()
  assert.ok(Math.abs(guest.ends - now / 1000 - 86_400) < 5, String(guest.ends))
  now += 90_000_000
  assert.equal((await server.save(guest)).status, 401)
})

// ---------------------------------------- what a flow can make of it

/** How a request ends, told apart the way the app sees it. */
const outcome = (sent: Promise<Response>) => sent.then(({ status }) => status, (error: Error) => (error.name === 'TimeoutError' ? 'no answer' : 'dropped'))
const soon = () => AbortSignal.timeout(400)

test('normal: it answers, and does again after any other mode', async () => {
  const server = await standIn()
  const guest = await server.guest()
  for (const other of ['hang', 'drop', 'error', 'offline', 'short-token']) {
    assert.deepEqual(await server.mode(other), { ok: true, line: `DECANTI_SERVER_MODE ${other}${other === 'short-token' ? ' seconds=100' : ''}` })
    assert.deepEqual(await server.mode('normal'), { ok: true, line: 'DECANTI_SERVER_MODE normal' })
    assert.equal(await outcome(server.save(guest, {}, { signal: soon() })), 201, other)
  }
  assert.ok(server.lines.includes('DECANTI_SERVER_MODE hang'), 'the log has no word of it')
})

test('hang: a request is taken and never answered, its connection is closed once the server answers again, and it never counts as received', async () => {
  const server = await standIn()
  const guest = await server.guest()
  await server.mode('hang')
  const held = outcome(server.save(guest, {}, { signal: AbortSignal.timeout(5000) }))
  assert.equal(await outcome(server.ask('/auth/v1/settings', { signal: soon() })), 'no answer')
  assert.equal(await outcome(server.ask('/rest/v1/wines', { method: 'OPTIONS', signal: soon() })), 'no answer', 'the permission request too')
  // Its own two questions still work.
  assert.match(await server.verdict(), /FAIL .* wines=0 .* lost-to-hang=3: a wine arrived 0 times/)
  // Hanging still: nothing is closed by setting it again.
  await server.mode('hang')
  assert.equal(await Promise.race([held, new Promise((done) => setTimeout(done, 200, 'held'))]), 'held')
  await server.mode('normal')
  assert.equal(await held, 'dropped')
  assert.equal((await server.save(guest)).status, 201)
  assert.match(await server.verdict(), /PASS .* wines=1 .* lost-to-hang=3$/)
})

test('drop: the connection is closed without a word, and nothing is received', async () => {
  const server = await standIn()
  const guest = await server.guest()
  await server.mode('drop')
  assert.equal(await outcome(server.save(guest, {}, { signal: soon() })), 'dropped')
  assert.equal(await raw(server.port, 'GET /auth/v1/settings HTTP/1.1\r\nHost: x\r\n\r\n'), '')
  assert.match(await server.verdict(), /FAIL .* wines=0 .* lost-to-drop=\d+: a wine arrived 0 times/)
  await server.mode('normal')
  await server.save(guest)
  assert.match(await server.verdict(), /PASS/)
})

test('error: everything is answered 503, in a way the web view lets the app read, and nothing is received', async () => {
  const server = await standIn()
  const guest = await server.guest()
  await server.mode('error')
  const asked = await server.ask('/rest/v1/wines', { method: 'OPTIONS', headers: { 'access-control-request-method': 'POST', 'access-control-request-headers': 'apikey' } })
  assert.equal(asked.status, 204)
  const refused = await server.save(guest)
  assert.deepEqual([refused.status, refused.headers.get('access-control-allow-origin'), await refused.json()], [503, '*', { message: 'Service Unavailable' }])
  assert.match(await server.verdict(), /FAIL .* wines=0 .* lost-to-error=1: a wine arrived 0 times/)
})

test('offline: it drops everything as drop does, and says so to an app that asks about its phone', async () => {
  const server = await standIn()
  const phone = async () => (await (await fetch(`${server.at}/stand-in/phone`)).json() as { online: boolean }).online
  for (const [mode, online] of [['normal', true], ['offline', false], ['drop', true], ['hang', true], ['offline', false], ['normal', true]] as const) {
    await server.mode(mode)
    assert.equal(await phone(), online, mode)
  }
  await server.mode('offline')
  assert.equal(await outcome(server.ask('/auth/v1/settings')), 'dropped')
  assert.match(await server.verdict(), / lost-to-offline=1:/)
})

test('short-token: a session ends when it says, is then refused as run out, and can be renewed', async () => {
  let now = Date.now()
  const server = await standIn({ clock: () => now })
  await server.mode('short-token&seconds=20')
  const guest = await server.guest()
  assert.ok(Math.abs(guest.ends - now / 1000 - 20) <= 1, String(guest.ends - now / 1000))
  assert.equal(JSON.parse(Buffer.from(guest.token.split('.')[1], 'base64url').toString()).exp, guest.ends, 'the token itself says the same')
  now += 21_000
  const refused = await server.save(guest)
  assert.deepEqual([refused.status, await refused.json()], [401, { code: 'PGRST303', message: 'JWT expired' }])
  // Theirs until it ended: not a request without a token. And only new sessions last a day again.
  await server.mode('normal')
  const renewed = await (await server.ask('/auth/v1/token?grant_type=refresh_token', { method: 'POST', body: {} })).json() as { access_token: string; expires_in: number; user: { id: string } }
  assert.deepEqual([renewed.user.id, renewed.expires_in], [guest.id, 86_400])
  assert.equal((await server.save({ ...guest, token: renewed.access_token })).status, 201)
  assert.match(await server.verdict(), /PASS .* expired-tokens=1$/)
})

test('a flow can wait for sessions to end, and for tries to save, and a wish that makes no sense fails it', async () => {
  const server = await standIn({ savesWaitMs: 300 })
  assert.deepEqual(await server.mode('drop&until=expired'), { ok: false, line: 'DECANTI_SERVER_MODE FAIL: no token was given out' })
  await server.mode('short-token&seconds=1')
  const guest = await server.guest()
  const began = Date.now()
  assert.deepEqual(await server.mode('drop&until=expired'), { ok: true, line: 'DECANTI_SERVER_MODE drop, and every token has ended' })
  assert.ok(guest.ends * 1000 <= Date.now() && Date.now() - began < 3000)
  await server.mode('normal')
  const lasting = await server.guest()
  assert.match((await server.mode('drop&until=expired')).line, /FAIL: a token lasts 86\d{3} seconds more/)

  await server.mode('hang')
  void outcome(server.beginSave(lasting, { signal: soon() }))
  assert.deepEqual(await server.mode('normal&after-saves=1'), { ok: true, line: 'DECANTI_SERVER_MODE normal' })
  // Only tries since the mode was last set count: the one before doesn't.
  await server.mode('hang')
  assert.deepEqual(await server.mode('normal&after-saves=1'), { ok: false, line: 'DECANTI_SERVER_MODE FAIL: 0 tries to save a wine were lost, not 1' })
  void outcome(server.beginSave(lasting, { signal: soon() }))
  assert.deepEqual(await server.mode('normal&after-saves=2'), { ok: false, line: 'DECANTI_SERVER_MODE FAIL: 1 tries to save a wine were lost, not 2' })
  assert.equal(await outcome(server.ask('/auth/v1/settings', { signal: soon() })), 'no answer', 'it changed anyway')
  for (const wish of ['', 'nonsense', 'toString', 'short-token&seconds=0', 'short-token&seconds=x', 'normal&after-saves=x']) assert.equal((await server.mode(wish)).ok, false, wish)
})

test('a flow can wait for what the app has measured, which the app can say while nothing else gets through', async () => {
  const server = await standIn({ seenWaitMs: 1000 })
  const seen = (check: string) => server.ask(`/stand-in/seen?check=${encodeURIComponent(check)}`)
  await server.mode('drop')
  await seen('line:1:unreachable')
  assert.deepEqual(await server.mode('normal&after-seen=line:2:unreachable'), { ok: false, line: 'DECANTI_SERVER_MODE FAIL: the app never passed line:2:unreachable' })
  assert.equal(await outcome(server.ask('/auth/v1/settings')), 'dropped', 'it changed anyway')
  const waiting = server.mode('normal&after-seen=line:2:unreachable')
  await new Promise((done) => setTimeout(done, 300))
  assert.equal(await outcome(server.ask('/auth/v1/settings')), 'dropped', 'it did not wait')
  const said = await seen('line:2:unreachable')
  assert.deepEqual([said.status, said.headers.get('access-control-allow-origin')], [204, '*'])
  assert.deepEqual(await waiting, { ok: true, line: 'DECANTI_SERVER_MODE normal' })
  assert.equal((await server.ask('/auth/v1/settings')).status, 200)
  assert.equal(server.record.asked.length, 1, 'what the app says about itself is no request of its own')
})

test('the notifications socket goes the way of the rest', async () => {
  const server = await standIn()
  const socket = 'GET /realtime/v1/websocket HTTP/1.1\r\nHost: x\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n'
  assert.match(await raw(server.port, socket), /^HTTP\/1\.1 503/)
  await server.mode('hang')
  const held = raw(server.port, socket)
  await new Promise((done) => setTimeout(done, 200))
  await server.mode('normal')
  assert.equal(await held, '', 'the held one is closed')
  await server.mode('drop')
  assert.equal(await raw(server.port, socket), '')
})

// ------------------------------ the flows with a server that misbehaves

type Server = Awaited<ReturnType<typeof standIn>>
type Guest = Awaited<ReturnType<Server['guest']>>
const lose = (server: Server, guest: Guest) => outcome(server.beginSave(guest, { signal: AbortSignal.timeout(50) }))
const wine = (server: Server, guest: Guest, id: string, name: string, change = {}) => server.save(guest, { id, name, ...change })
const removeWine = (server: Server, guest: Guest, id: string) => server.ask(`/rest/v1/wines?id=eq.${id}&user_id=eq.${guest.id}`, { method: 'DELETE', token: guest.token })

/** What each flow has the server see, by step, so a break can leave one out, do it twice or do another. */
const STORIES: Record<string, Record<string, (server: Server, guest: Guest) => Promise<unknown>>> = {
  'save-no-answer': {
    hang: (server) => server.mode('hang'), save: lose, retry: lose, back: (server) => server.mode('normal'),
    second: (server, guest) => wine(server, guest, 'w2', 'Second Red'), first: (server, guest) => wine(server, guest, 'w1', 'Simulator Red'),
    again: (server) => server.mode('hang'), third: lose, reopened: (server) => server.mode('normal'), arrives: (server, guest) => wine(server, guest, 'w3', 'Closed Early'),
  },
  'expired-guest': {
    first: (server, guest) => wine(server, guest, 'w1', 'Simulator Red'), drop: (server) => server.mode('drop'), try: lose, back: (server) => server.mode('normal'),
    second: (server, guest) => wine(server, guest, 'w2', 'Second Red'), removal: (server, guest) => removeWine(server, guest, 'w1'),
  },
  'relaunch-unreachable': {
    first: (server, guest) => wine(server, guest, 'w1', 'Simulator Red'), drop: (server) => server.mode('drop'), try: lose, back: (server) => server.mode('normal'),
    second: (server, guest) => wine(server, guest, 'w2', 'Second Red'),
  },
}

test('each of those flows passes on what it should have the server see, and fails by name on anything else', async () => {
  const nothing = async () => {}
  const breaks: Record<string, [string, (typeof STORIES)[string], RegExp][]> = {
    'save-no-answer': [
      ['the retry never hung', { retry: nothing }, /: 1 tries to save the first wine were left without an answer, not 2 or more$/],
      ['the third save never hung', { third: nothing }, /: no try to save the third wine was left without an answer$/],
      ['the first wine never came', { first: nothing }, /"Simulator Red" arrived 0 times, not once/],
      ['the third came twice', { arrives: async (server, guest) => { await wine(server, guest, 'w3', 'Closed Early'); await wine(server, guest, 'w3', 'Closed Early') } }, /: "Closed Early" arrived 2 times, not once$/],
      ['another guest came', { again: async (server) => { await server.guest(); await server.mode('hang') } }, /: 2 guest accounts were made, not 1$/],
      ['a wine nobody typed in', { arrives: async (server, guest) => { await wine(server, guest, 'w3', 'Closed Early'); await wine(server, guest, 'w4', 'Other') } }, /: "Other" arrived, which nobody typed in$/],
      ['another type', { first: (server, guest) => wine(server, guest, 'w1', 'Simulator Red', { type: 'White' }) }, /: "Simulator Red" is White \(tried\), not Red \(tried\)$/],
      ['someone else’s wine', { first: (server, guest) => wine(server, guest, 'w1', 'Simulator Red', { user_id: 'x' }) }, /: a wine isn't the guest's own$/],
      ['an unknown request', { back: async (server, guest) => { await server.mode('normal'); await server.ask('/rest/v1/brand_new_table', { token: guest.token }) } }, /: requests this server doesn't know: GET \/rest\/v1\/brand_new_table$/],
    ],
    'expired-guest': [
      ['no removal', { removal: nothing }, /: "Simulator Red" was removed 0 times, not once$/],
      ['two removals', { removal: async (server, guest) => { await removeWine(server, guest, 'w1'); await removeWine(server, guest, 'w1') } }, /: "Simulator Red" was removed 2 times, not once$/],
      ['the other wine removed', { removal: (server, guest) => removeWine(server, guest, 'w2') }, /"Simulator Red" was removed 0 times, not once; another wine was removed$/],
      ['never out of reach', { drop: nothing, try: nothing }, /: no request was dropped, so the server was never out of reach$/],
      ['a new guest asked for meanwhile', { try: (server) => outcome(server.ask('/auth/v1/signup', { method: 'POST', body: {} })) }, /: another guest account was asked for$/],
    ],
    'relaunch-unreachable': [
      ['the save got through', { try: nothing }, /: no try to save the second wine was dropped$/],
      ['the wine never came', { second: nothing }, /: "Second Red" arrived 0 times, not once$/],
      ['a wine removed', { second: async (server, guest) => { await wine(server, guest, 'w2', 'Second Red'); await removeWine(server, guest, 'w1') } }, /: a wine was removed$/],
    ],
  }
  const play = async (flow: string, instead = {}) => {
    const server = await standIn()
    assert.match(await server.verdict(flow), /^DECANTI_SERVER_CHECK FAIL /, 'passes before anything happened')
    const guest = await server.guest()
    for (const step of Object.values({ ...STORIES[flow], ...instead })) await step(server, guest)
    return server.verdict(flow)
  }
  await Promise.all(Object.entries(breaks).flatMap(([flow, all]) => [
    play(flow).then((line) => assert.match(line, new RegExp(`^DECANTI_SERVER_CHECK PASS name=${flow} `))),
    ...all.map(async ([name, instead, says]) => {
      for (const step of Object.keys(instead)) assert.ok(step in STORIES[flow], step)
      const line = await play(flow, instead)
      assert.match(line, /^DECANTI_SERVER_CHECK FAIL /, `${flow}, ${name}`)
      assert.match(line, says, `${flow}, ${name}`)
    }),
  ]))
})

test('friend-not-found passes on one sign-in and one lookup as typed, and fails by name on anything else', async () => {
  type Change = { signIns?: number; password?: string; lookups?: number; friend?: string; request?: boolean; guest?: boolean; wine?: boolean }
  const play = async ({ signIns = 1, password = FRIEND_FLOW.password, lookups = 1, friend = FRIEND_FLOW.friend, request, guest, wine: saved }: Change = {}) => {
    const server = await standIn()
    assert.match(await server.verdict('friend-not-found'), /FAIL .*: 0 sign-ins, not 1; 0 addresses were looked up, not 1$/)
    let token = guest ? (await server.guest()).token : ''
    for (let n = 0; n < signIns; n++) {
      const session = await (await server.ask('/auth/v1/token?grant_type=password', { method: 'POST', body: { email: FRIEND_FLOW.email, password } })).json() as { access_token: string; expires_at: number; user: { id: string; is_anonymous: boolean } }
      assert.deepEqual([session.user.id, session.user.is_anonymous], [SECOND_USER_ID, false])
      assert.ok(session.expires_at * 1000 > Date.now(), 'the session is over before it began')
      token = session.access_token
    }
    for (let n = 0; n < lookups; n++) {
      const found = await server.ask('/functions/v1/find-friend', { method: 'POST', token, body: { email: friend } })
      assert.deepEqual(await found.json(), { profile: null })
    }
    if (request) await server.ask('/rest/v1/friendships', { method: 'POST', token, body: {} })
    if (saved) await server.save({ token, id: SECOND_USER_ID })
    return server.verdict('friend-not-found')
  }
  assert.match(await play(), /^DECANTI_SERVER_CHECK PASS name=friend-not-found /)
  const breaks: [Change, RegExp][] = [
    [{ signIns: 2 }, /: 2 sign-ins, not 1$/],
    [{ password: 'Stand-in-only' }, /: the sign-in came as "second@example\.com" with "Stand-in-only", not as typed$/],
    [{ lookups: 0 }, /: 0 addresses were looked up, not 1$/],
    [{ lookups: 2 }, /: 2 addresses were looked up, not 1$/],
    [{ friend: 'Nobody@example.com' }, /: "Nobody@example\.com" was looked up, not "nobody@example\.com"$/],
    [{ request: true }, /: a friend request was sent$/],
    [{ wine: true }, /: a wine was changed$/],
    [{ guest: true, signIns: 0 }, /: 1 guest accounts were made; 0 sign-ins, not 1; the lookup came from someone else$/],
  ]
  for (const [change, says] of breaks) assert.match(await play(change), says, JSON.stringify(change))

  // The flow types exactly that, and never presses the button that would do the keyboard's work.
  const flow = readFileSync(new URL('../mobile/flows/friend-not-found.yaml', import.meta.url), 'utf8')
  assert.deepEqual([...flow.matchAll(/^- inputText: "(.*)"$/gm)].map(([, typed]) => typed), [FRIEND_FLOW.email, FRIEND_FLOW.password, FRIEND_FLOW.friend])
  assert.ok(!/tapOn: ".*(request|Sign in)/.test(flow))
})

// ------------------------------ the flows that keep the app open (#648, second part)

type Person = { token: string; id: string }
const signIn = async (server: Server, { email, password } = FRIEND_FLOW as { email: string; password: string }): Promise<Person> => {
  const { access_token: token, user } = await (await server.ask('/auth/v1/token?grant_type=password', { method: 'POST', body: { email, password } })).json() as { access_token: string; user: { id: string } }
  return { token, id: user.id }
}
const find = (server: Server, { token }: Person, email = REFUSED_FRIEND.email) => server.ask('/functions/v1/find-friend', { method: 'POST', token, body: { email } })
const request = (server: Server, { token, id }: Person, to = REFUSED_FRIEND.id) => server.ask('/rest/v1/friendships', { method: 'POST', token, body: { requester_id: id, addressee_id: to } })
const who = (server: Server, { token }: Person) => outcome(server.ask('/auth/v1/user', { token }))
const PHOTO_AT = `avatars/${SECOND_USER_ID}/avatar.jpg`
const upload = (server: Server, { token }: Person, { path = PHOTO_AT, starts = [0xff, 0xd8, 0xff], size = 2000 } = {}) =>
  fetch(`${server.at}/storage/v1/object/${path}`, { method: 'POST', body: Buffer.concat([Buffer.from(starts), Buffer.alloc(size)]), headers: { apikey: TEST_SERVER_KEY, authorization: `Bearer ${token}` } })
const setPhoto = (server: Server, { token, id }: Person, url: string | null) => server.ask(`/rest/v1/profiles?id=eq.${id}`, { method: 'PATCH', token, body: { avatar_url: url } })
const newPhoto = (server: Server) => `${server.at}/storage/v1/object/public/${PHOTO_AT}?v=2`

type Step = (server: Server, person: Person) => Promise<unknown>
const askPhone: Step = (server) => fetch(`${server.at}/stand-in/phone`)
const wish: Step = (server, person) => server.save(person, { status: 'wishlist' })
const OPEN_STORIES: Record<string, { begin: (server: Server) => Promise<Person>; steps: Record<string, Step>; breaks: [string, Record<string, Step>, RegExp][] }> = {
  'friend-request-fails': {
    begin: (server) => signIn(server),
    steps: { find, request, drop: (server) => server.mode('drop'), again: (server, person) => outcome(find(server, person)) },
    breaks: [
      ['the request never came', { request: async () => {} }, /: 0 friend requests came, not 1$/],
      ['it came twice', { request: async (server, person) => { await request(server, person); await request(server, person) } }, /: 2 friend requests came, not 1$/],
      ['it was for someone else', { request: (server, person) => request(server, person, SECOND_USER_ID) }, /: a friend request is not from this person to the one they typed$/],
      ['another address', { find: (server, person) => find(server, person, 'nobody@example.com') }, /: "nobody@example\.com" was looked up, not "refused@example\.com"$/],
      ['no second try', { again: async () => {} }, /: no second try was dropped$/],
      ['a wine changed', { request: async (server, person) => { await request(server, person); await server.save(person) } }, /: a wine was changed$/],
    ],
  },
  'way-in-unreachable': {
    begin: async () => ({ token: '', id: '' }),
    steps: { drop: (server) => server.mode('drop'), tryIt: (server) => outcome(server.ask('/auth/v1/settings')), signIn: (server) => signIn(server).catch(() => {}) },
    breaks: [
      ['never out of reach', { drop: async () => {} }, /: somebody signed in; no connection check was dropped, so "Try it first" was never refused; no sign-in was dropped$/],
      ['no sign-in', { signIn: async () => {} }, /: no sign-in was dropped$/],
      ['Try it first not tapped', { tryIt: async () => {} }, /: no connection check was dropped, so "Try it first" was never refused$/],
      ['a guest asked for all the same', { tryIt: async (server) => { await outcome(server.ask('/auth/v1/settings')); await outcome(server.ask('/auth/v1/signup', { method: 'POST', body: {} })) } }, /: a guest account was asked for without a connection$/],
      ['a guest made', { drop: async (server) => { await server.guest(); await server.mode('drop') } }, /: 1 guest accounts were made$/],
    ],
  },
  'offline-welcome': {
    begin: async () => ({ token: '', id: '' }),
    steps: { drop: (server) => server.mode('offline'), hears: askPhone, back: (server) => server.mode('normal'), tryIt: (server) => server.guest() },
    breaks: [
      ['the app never asks', { hears: async () => {} }, /: the app never heard that the phone is offline$/],
      ['never offline', { drop: async () => {} }, /: the app never heard that the phone is offline$/],
      ['no guest', { tryIt: async () => {} }, /: 0 guest accounts were made, not 1$/],
      ['somebody signed in', { tryIt: async (server) => { await server.guest(); await signIn(server) } }, /: somebody signed in$/],
      ['a wine saved', { tryIt: async (server) => server.save(await server.guest()) }, /: a wine was changed$/],
    ],
  },
  'offline-badge': {
    begin: (server) => signIn(server, WISH_FLOW),
    steps: { drop: (server) => server.mode('offline'), try: (server, person) => outcome(server.beginSave(person)), back: (server) => server.mode('normal'), save: wish },
    breaks: [
      ['the save got through at once', { try: async () => {} }, /: nothing was tried without a connection$/],
      ['the wine never came', { save: async () => {} }, /: a wine arrived 0 times, not once$/],
      ['it came twice', { save: async (server, person) => { await wish(server, person); await wish(server, person) } }, /: a wine arrived 2 times, not once$/],
      ['it was one they tried', { save: (server, person) => server.save(person) }, /: "Simulator Red" \(tried\) came by POST, not "Simulator Red" \(wishlist\) from this person$/],
      ['another wine', { save: (server, person) => server.save(person, { name: 'Another', status: 'wishlist' }) }, /: "Another" \(wishlist\) came by POST/],
    ],
  },
  'pro-sheet': {
    begin: (server) => signIn(server),
    steps: { drop: (server) => server.mode('offline'), hears: askPhone, back: (server) => server.mode('normal') },
    breaks: [
      ['the app never asks', { hears: async () => {} }, /: the app never heard that the phone is offline$/],
      ['a guest made', { back: async (server) => { await server.mode('normal'); await server.guest() } }, /1 guest accounts were made/],
      ['a wine saved', { back: async (server, person) => { await server.mode('normal'); await server.save(person) } }, /a wine was changed/],
    ],
  },
  'unsent-comes-back': {
    begin: (server) => server.guest(),
    steps: {
      drop: (server) => server.mode('drop'), try: (server, person) => outcome(server.beginSave(person)), back: (server) => server.mode('normal'), first: (server, person) => wine(server, person as Guest, 'w1', 'Simulator Red'),
      dropAgain: (server) => server.mode('drop'), tryAgain: (server, person) => outcome(server.beginSave(person)), backAgain: (server) => server.mode('normal'), second: (server, person) => wine(server, person as Guest, 'w2', 'Second Red'),
    },
    breaks: [
      ['the first wine never came', { first: async () => {} }, /"Simulator Red" arrived 0 times, not once/],
      ['the second came twice', { second: async (server, person) => { await wine(server, person as Guest, 'w2', 'Second Red'); await wine(server, person as Guest, 'w2', 'Second Red') } }, /: "Second Red" arrived 2 times, not once$/],
      ['the first save got through', { try: async () => {} }, /: no try to save "Simulator Red" was dropped$/],
      ['the second save got through', { tryAgain: async () => {} }, /: no try to save "Second Red" was dropped$/],
      ['a wine removed', { second: async (server, person) => { await wine(server, person as Guest, 'w2', 'Second Red'); await removeWine(server, person as Guest, 'w1') } }, /: a wine was removed$/],
    ],
  },
  'photo-unreachable': {
    begin: (server) => signIn(server, PHOTO_FLOW),
    steps: {
      drop: (server) => server.mode('drop'), remove: who, change: who, back: (server) => server.mode('normal'),
      upload, saved: (server, person) => setPhoto(server, person, newPhoto(server)), removed: (server, person) => setPhoto(server, person, null),
    },
    breaks: [
      ['one change got no further than the phone', { change: async () => {} }, /: 1 photo changes were dropped, not 2 or more$/],
      ['two photos', { upload: async (server, person) => { await upload(server, person); await upload(server, person) } }, /: 2 photos came, not 1$/],
      ['no JPEG', { upload: (server, person) => upload(server, person, { starts: [1, 2, 3] }) }, /: the photo came as avatars\/\S+\/avatar\.jpg \(no JPEG, 2003 bytes\)$/],
      ['an empty one', { upload: (server, person) => upload(server, person, { size: 0 }) }, /\(JPEG, 3 bytes\)$/],
      ['someone else’s place', { upload: (server, person) => upload(server, person, { path: 'avatars/someone/avatar.jpg' }) }, /: the photo came as avatars\/someone\/avatar\.jpg \(JPEG, 2003 bytes\)$/],
      ['the profile never changed', { saved: async () => {} }, /: the profile's photo became none, not the new one, then none$/],
      ['the photo never removed', { removed: async () => {} }, /: the profile's photo became the new one, not the new one, then none$/],
      ['another address for it', { saved: (server, person) => setPhoto(server, person, 'https://example.com/x.jpg') }, /: the profile's photo became https:\/\/example\.com\/x\.jpg, then none, not the new one, then none$/],
    ],
  },
}

test('each flow that keeps the app open passes on what the server should see, and fails by name on anything else', async () => {
  const play = async (flow: string, instead: Record<string, Step> = {}) => {
    const server = await standIn()
    assert.match(await server.verdict(flow), /^DECANTI_SERVER_CHECK FAIL /, `${flow} passes before anything happened`)
    const person = await OPEN_STORIES[flow].begin(server)
    for (const step of Object.values({ ...OPEN_STORIES[flow].steps, ...instead })) await step(server, person)
    return server.verdict(flow)
  }
  await Promise.all(Object.entries(OPEN_STORIES).flatMap(([flow, { steps, breaks }]) => [
    play(flow).then((line) => assert.match(line, new RegExp(`^DECANTI_SERVER_CHECK PASS name=${flow} `))),
    ...breaks.map(async ([name, instead, says]) => {
      for (const step of Object.keys(instead)) assert.ok(step in steps, step)
      const line = await play(flow, instead)
      assert.match(line, /^DECANTI_SERVER_CHECK FAIL /, `${flow}, ${name}`)
      assert.match(line, says, `${flow}, ${name}`)
    }),
  ]))
})

test('those flows type in what the server knows, and only photo-unreachable’s person has a photo', async () => {
  const typed = (flow: string) => [...readFileSync(new URL(`../mobile/flows/${flow}.yaml`, import.meta.url), 'utf8').matchAll(/^- inputText: "(.*)"$/gm)].map(([, text]) => text)
  assert.deepEqual(typed('friend-request-fails'), [FRIEND_FLOW.email, FRIEND_FLOW.password, REFUSED_FRIEND.email])
  assert.deepEqual(typed('way-in-unreachable'), [FRIEND_FLOW.email, FRIEND_FLOW.password])
  assert.deepEqual(typed('photo-unreachable'), [PHOTO_FLOW.email, PHOTO_FLOW.password])
  assert.deepEqual(typed('unsent-comes-back'), ['Simulator Red', 'Second Red'])
  assert.deepEqual(typed('pro-sheet'), [FRIEND_FLOW.email, FRIEND_FLOW.password])
  assert.deepEqual(typed('offline-badge'), [WISH_FLOW.email, WISH_FLOW.password, 'Simulator Red'])
  // Curator takes three wines to try, so the one typed in is the third. Nobody else has any.
  for (const [flow, wishes] of [[WISH_FLOW, 2], [FRIEND_FLOW, 0]] as const) {
    const server = await standIn()
    const person = await signIn(server, flow)
    const kept = await (await server.ask(`/rest/v1/wines?select=*&user_id=eq.${person.id}`, { token: person.token })).json() as { status: string }[]
    assert.deepEqual(kept.map(({ status }) => status), Array<string>(wishes).fill('wishlist'))
  }
  for (const [flow, photo] of [[PHOTO_FLOW, true], [FRIEND_FLOW, false]] as const) {
    const server = await standIn()
    const person = await signIn(server, flow)
    const [profile] = await (await server.ask(`/rest/v1/profiles?select=*&id=eq.${person.id}`, { token: person.token })).json() as { avatar_url: string | null }[]
    assert.equal(Boolean(profile.avatar_url), photo)
    // The page reads it with neither key nor token, and it is a picture.
    if (profile.avatar_url) assert.equal((await fetch(profile.avatar_url)).status, 200)
  }
})

test('it answers the web view’s permission request, and tells that apart from the request itself', async () => {
  const server = await standIn()
  assert.match(await server.verdict('connection'), /FAIL .*: no request from the app arrived$/)
  const asked = await server.ask('/auth/v1/settings', { method: 'OPTIONS', headers: { 'access-control-request-method': 'GET', 'access-control-request-headers': 'apikey,authorization,x-new-header' } })
  assert.equal(asked.status, 204)
  assert.equal(asked.headers.get('access-control-allow-origin'), '*')
  // Named one by one: "*" never covers Authorization.
  assert.equal(asked.headers.get('access-control-allow-headers'), 'apikey,authorization,x-new-header')
  assert.match(asked.headers.get('access-control-allow-methods') ?? '', /PATCH/)
  assert.match(await server.verdict('connection'), /FAIL .*: only the web view's permission request \(OPTIONS\) arrived/)
  const answer = await server.ask('/auth/v1/settings')
  assert.equal(answer.headers.get('access-control-allow-origin'), '*')
  assert.match(await server.verdict('connection'), /^DECANTI_SERVER_CHECK PASS name=connection /)
})

test('the notifications socket is refused and counted, never taken for tested', async () => {
  const server = await standIn()
  const refused = (path: string) => new Promise((done) => {
    const socket = new WebSocket(`${server.at.replace('http', 'ws')}${path}`)
    socket.onerror = done
  })
  await refused('/realtime/v1/websocket?apikey=x')
  const guest = await server.guest()
  await server.save(guest)
  assert.match(await server.verdict(), /PASS .*sockets-refused=1$/)
  await refused('/elsewhere')
  assert.match(await server.verdict(), /FAIL .*doesn't know: WebSocket \/elsewhere/)
})

test('it listens on this machine only, stops when told, and stops by itself', async () => {
  const server = await standIn()
  assert.equal((server.server.address() as { address: string }).address, '127.0.0.1')
  const elsewhere = Object.values(networkInterfaces()).flat().find((net) => net && !net.internal && net.family === 'IPv4')
  if (elsewhere) await assert.rejects(fetch(`http://${elsewhere.address}:${server.port}/`))

  const start = (...args: string[]) => {
    const child = spawn(process.execPath, ['--import', 'tsx', 'scripts/harness/standIn.mjs', '--port', '0', ...args], { stdio: ['ignore', 'pipe', 'inherit'] })
    return { child, ready: new Promise<string>((done) => child.stdout.once('data', (data) => done(String(data)))), ended: new Promise((done) => child.once('exit', done)) }
  }
  const told = start()
  assert.match(await told.ready, /^DECANTI_SERVER ready at 127\.0\.0\.1:\d+/)
  told.child.kill('SIGTERM')
  assert.equal(await told.ended, 0)
  assert.equal(await start('--minutes', '0.001').ended, 0)
})

test('only a screenshot build with the second flag uses a server, and only on this machine', async () => {
  const using = async (mode: string, server: string) => {
    const vite = await createServer({
      configFile: false, logLevel: 'error', appType: 'custom', optimizeDeps: { noDiscovery: true }, server: { middlewareMode: true, ws: false, watch: null },
      define: { 'import.meta.env.VITE_SCREENSHOT_MODE': JSON.stringify(mode), 'import.meta.env.VITE_TEST_SERVER': JSON.stringify(server), 'import.meta.env.VITE_SUPABASE_URL': '"https://real.supabase.co"', 'import.meta.env.VITE_SUPABASE_ANON_KEY': '"real-key"' },
    })
    try {
      const { getSupabaseEnv } = await vite.ssrLoadModule('/src/lib/supabaseConfig.ts') as typeof import('../src/lib/supabaseConfig.ts')
      return getSupabaseEnv().url
    } finally {
      await vite.close()
    }
  }
  const server = 'http://127.0.0.1:8787'
  assert.equal(await using('1', server), server)
  const real = 'https://real.supabase.co'
  for (const [mode, address] of [['', server], ['0', server], ['1', ''], ['1', 'http://127.0.0.1.example.com:8787'], ['1', 'http://192.168.1.5:8787'], ['1', 'https://127.0.0.1:8787'], ['1', 'http://127.0.0.1:8787/x'], ['1', 'http://localhost:8787'], ['1', 'http://127.0.0.1:8787@example.com']]) {
    assert.equal(await using(mode, address), real, `${mode} ${address}`)
  }
})

test('no committed iOS file has a network exception, and the simulator workflow has no real key', () => {
  const found = spawnSync('git', ['grep', '-lE', 'NSAppTransportSecurity|NSAllows|VITE_TEST_SERVER|127\\.0\\.0\\.1', '--', 'ios', 'codemagic.yaml', 'capacitor.config.ts'], { encoding: 'utf8' })
  assert.deepEqual([found.status, found.stdout], [1, ''])
  const workflow = readFileSync(new URL('../codemagic.yaml', import.meta.url), 'utf8').match(/^ {2}ios-sim-old:\n(?: {4}.*\n|\n)*/m)?.[0] ?? ''
  assert.ok(workflow.includes('SIM_RUNTIME') && !/groups?:/.test(workflow))
})
