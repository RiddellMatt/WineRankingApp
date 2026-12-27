import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { connect } from 'node:net'
import { networkInterfaces } from 'node:os'
import { after, test } from 'node:test'
import { createServer } from 'vite'
import { TEST_SERVER_KEY } from '../src/lib/testServer.ts'
import { createStandIn } from './harness/standIn.mjs'

// The simulator's stand-in server (#648) over real HTTP, and what decides
// whether a build of the app may use one.

const closers: (() => unknown)[] = []
after(() => Promise.all(closers.map((close) => close())))

type Ask = { method?: string; body?: unknown; token?: string; key?: string; headers?: Record<string, string> }

async function standIn(options: { clock?: () => number } = {}) {
  const lines: string[] = []
  const made = createStandIn({ log: (line: string) => void lines.push(line), settleMs: 300, ...options })
  const { port } = await made.listen(0) as { port: number }
  closers.push(() => new Promise((done) => {
    made.server.close(done)
    made.server.closeAllConnections()
  }))
  const at = `http://127.0.0.1:${port}`
  const ask = (path: string, { method = 'GET', body, token = TEST_SERVER_KEY, key = TEST_SERVER_KEY, headers }: Ask = {}) =>
    fetch(at + path, { method, body: body === undefined ? undefined : JSON.stringify(body), headers: { apikey: key, authorization: `Bearer ${token}`, origin: 'capacitor://localhost', ...headers } })
  const verdict = async (name = 'guest-first-run', wait = 0) => (await (await fetch(`${at}/stand-in/check?name=${name}&wait=${wait}`)).text()).trim()
  const guest = async () => {
    const { access_token: token, user, expires_at: ends } = await (await ask('/auth/v1/signup', { method: 'POST', body: {} })).json() as { access_token: string; user: { id: string; is_anonymous: boolean }; expires_at: number }
    return { token, id: user.id, anonymous: user.is_anonymous, ends }
  }
  const save = (from: { token: string; id: string }, change: Record<string, unknown> = {}, ask_: Ask = {}) =>
    ask('/rest/v1/wines', { method: 'POST', token: from.token, body: { id: 'w1', user_id: from.id, name: 'Simulator Red', type: 'Red', status: 'tried', ...change }, ...ask_ })
  return { ...made, at, port, lines, ask, verdict, guest, save }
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
