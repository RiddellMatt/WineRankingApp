/**
 * The harness's pretend Supabase (backend.mjs) as a real HTTP server, for the
 * app in the iOS simulator (#648): real time, 127.0.0.1 only, everyone and
 * every key made up. scripts/sim-screenshots.sh starts one per flow and stops it:
 *
 *   node --import tsx scripts/harness/standIn.mjs --port 8787
 *
 * It starts with nobody: "Try it first" makes the one guest. Each request is a
 * `DECANTI_SERVER` line on stdout. `GET /stand-in/check?name=<check>&wait=<seconds>`
 * answers one line, from what was really received:
 *
 *   DECANTI_SERVER_CHECK PASS|FAIL name=<check> <what it saw>
 *
 * It fails on a request it doesn't know. It proves what the app sends, never
 * what the real server would answer.
 */
import { createServer } from 'node:http'
import { parseArgs } from 'node:util'
import { TEST_SERVER_KEY } from '../../src/lib/testServer.ts'
import { BACKEND, createBackend } from './backend.mjs'

export const HOST = '127.0.0.1'
/** The wine mobile/flows/guest-first-run.yaml types in. */
export const FIRST_WINE = 'Simulator Red'
/** How long after everything has arrived a second copy still counts. */
const SETTLE_MS = 2000

/** An account's own tables, photos, functions and profile: only ever asked for with its token. */
const ACCOUNT_DATA = /^\/((rest|storage|functions)\/v1\/|auth\/v1\/user(\/|$))/
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET, HEAD, POST, PUT, PATCH, DELETE, OPTIONS', 'access-control-expose-headers': '*', 'access-control-max-age': '600' }

/** What is wrong, per check, from the record alone. An empty list passes. */
export const CHECKS = {
  /** The app's own first question got here, through the web view's permission request and back. */
  connection({ asked, preflights }) {
    if (asked.some(({ path, origin }) => origin && path === '/auth/v1/settings')) return []
    return [preflights > 0 ? "only the web view's permission request (OPTIONS) arrived, never the request itself" : 'no request from the app arrived']
  },
  /** One guest was made, and their first wine arrived once. */
  'guest-first-run'({ guests, wines, unknown, strays, others }) {
    const problems = []
    if (guests.length !== 1) problems.push(`${guests.length} guest accounts were made, not 1`)
    if (wines.length !== 1) problems.push(`a wine arrived ${wines.length} times, not once`)
    for (const { method, row, from } of wines) {
      if (method !== 'POST') problems.push(`a wine was changed by ${method}`)
      if (row?.type !== 'Red') problems.push(`the wine's type is ${row?.type ?? null}, not Red`)
      if (row?.name !== FIRST_WINE || row?.status !== 'tried') problems.push(`the wine is "${row?.name}" (${row?.status}), not "${FIRST_WINE}" (tried)`)
      if (!from || row?.user_id !== from) problems.push("the wine isn't the guest's own")
    }
    if (unknown.length) problems.push(`requests this server doesn't know: ${[...new Set(unknown)].join(', ')}`)
    if (strays.length) problems.push(`account data asked for without the guest's token: ${[...new Set(strays)].join(', ')}`)
    if (others.length) problems.push(`rows asked for or changed that are not the guest's own: ${[...new Set(others)].join(', ')}`)
    return problems
  },
}

/** Whether a request names a person's rows other than `from`'s: any wines read, and any profile changed. */
function reachesOthers({ method, path, search, from }) {
  const column = { 'GET /rest/v1/wines': 'user_id', 'HEAD /rest/v1/wines': 'user_id', 'PATCH /rest/v1/profiles': 'id' }[`${method} ${path}`]
  return column !== undefined && new URLSearchParams(search).get(column) !== `eq.${from}`
}

/** The address of a request, or null when it makes no sense, such as `//`. */
const addressOf = (req) => (URL.canParse(req.url, `http://${HOST}`) ? new URL(req.url, `http://${HOST}`) : null)

export function createStandIn({ log = console.log, clock = Date.now, settleMs = SETTLE_MS } = {}) {
  const backend = createBackend({ account: 'signed-out', clock, newProfile: true })
  /** What was received. `guests` by id; `wines` one entry per write, each with the guest whose token it had. */
  const record = { asked: [], preflights: 0, guests: [], wines: [], unknown: [], strays: [], others: [], sockets: 0 }
  /** Every token given out: whose it is and when it ends. */
  const tokens = new Map()

  /** The guest this request's token belongs to, or null. */
  function sender(headers) {
    const token = tokens.get(/^bearer (.+)$/i.exec(headers.authorization ?? '')?.[1])
    return token && token.ends > clock() ? token.user : null
  }

  /** One request, answered and recorded. A later mode (no answer, a dropped line, an error) belongs here. */
  async function respond({ method, path, search, headers, body }) {
    const what = `${method} ${path}`
    record.asked.push({ method, path, origin: headers.origin ?? null })
    if (headers.apikey !== TEST_SERVER_KEY) {
      record.unknown.push(`${what} (another key)`)
      return { status: 401, body: { message: 'Invalid API key' } }
    }
    const from = sender(headers)
    if (ACCOUNT_DATA.test(path) && !from) {
      record.strays.push(what)
      return { status: 401, body: { code: 'PGRST301', message: 'No suitable key or wrong key type' } }
    }
    if (reachesOthers({ method, path, search, from })) record.others.push(`${what}${search}`)
    const answer = await backend.handle({ method, url: `${BACKEND}${path}${search}`, headers, body })
    if (!answer) {
      record.unknown.push(what)
      return { status: 501, body: { message: `The stand-in server doesn't know ${what}` } }
    }
    const { access_token: token, expires_at: ends, user } = answer.body ?? {}
    if (token) tokens.set(token, { user: user.id, ends: ends * 1000 })
    if (path === '/auth/v1/signup') record.guests.push(user.id)
    if (path === '/rest/v1/wines' && !['GET', 'HEAD'].includes(method)) for (const row of [body].flat()) record.wines.push({ method, row, from })
    return answer
  }

  function verdict(name) {
    const problems = Object.hasOwn(CHECKS, name) ? CHECKS[name](record) : ['there is no such check']
    const { asked, preflights, guests, wines, unknown, sockets } = record
    const origins = [...new Set(asked.map(({ origin }) => origin).filter(Boolean))].join(',') || 'none'
    const seen = `origin=${origins} requests=${asked.length} preflights=${preflights} guests=${guests.length} wines=${wines.length} unknown=${unknown.length} sockets-refused=${sockets}`
    return { ok: problems.length === 0, line: `DECANTI_SERVER_CHECK ${problems.length ? 'FAIL' : 'PASS'} name=${name} ${seen}${problems.length ? `: ${problems.join('; ')}` : ''}` }
  }

  /** The verdict once it passes and still does a moment later, or after `wait` seconds. */
  async function check(name, wait) {
    const end = Date.now() + wait * 1000
    while (!verdict(name).ok && Date.now() < end) await new Promise((done) => setTimeout(done, 100))
    if (verdict(name).ok) await new Promise((done) => setTimeout(done, settleMs))
    const { line } = verdict(name)
    log(line)
    return line
  }

  const server = createServer(async (req, res) => {
    const send = (status, headers, body = '') => {
      res.writeHead(status, headers)
      res.end(req.method === 'HEAD' ? undefined : body)
    }
    const address = addressOf(req)
    if (!address) {
      record.unknown.push(`${req.method} ${req.url}`)
      log(`DECANTI_SERVER ${req.method} ${req.url} 501`)
      return send(501, CORS)
    }
    const { pathname: path, search, searchParams } = address
    try {
      if (path === '/stand-in/check') return send(200, { 'content-type': 'text/plain' }, `${await check(searchParams.get('name'), Number(searchParams.get('wait') ?? 0))}\n`)
      if (req.method === 'OPTIONS') {
        record.preflights += 1
        return send(204, { ...CORS, 'access-control-allow-headers': req.headers['access-control-request-headers'] ?? '*' })
      }
      const chunks = []
      for await (const chunk of req) chunks.push(chunk)
      let body = Buffer.concat(chunks).toString() || null
      try {
        body = JSON.parse(body)
      } catch {
        // Not JSON, such as a photo.
      }
      const answer = await respond({ method: req.method, path, search, headers: req.headers, body })
      const status = answer.status ?? 200
      log(`DECANTI_SERVER ${req.method} ${path} ${status}`)
      const raw = typeof answer.body === 'string' || Buffer.isBuffer(answer.body)
      send(status, { 'content-type': 'application/json', ...CORS, ...answer.headers }, status === 204 ? undefined : raw ? answer.body : JSON.stringify(answer.body ?? null))
    } catch (error) {
      record.unknown.push(`${req.method} ${path} (${error.message})`)
      log(`DECANTI_SERVER ${req.method} ${path} failed: ${error.message}`)
      if (!res.headersSent) send(500, CORS)
      else res.end()
    }
  })
  // The notifications socket. The app also asks every 30 seconds, so without it nothing is lost, and nothing about it is tested here.
  server.on('upgrade', (req, socket) => {
    const path = addressOf(req)?.pathname ?? req.url
    if (path === '/realtime/v1/websocket') record.sockets += 1
    else record.unknown.push(`WebSocket ${path}`)
    socket.on('error', () => {})
    socket.end('HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\nContent-Length: 0\r\n\r\n')
  })
  return { server, record, check, listen: (port) => new Promise((done, failed) => server.once('error', failed).listen(port, HOST, () => done(server.address()))) }
}

if (import.meta.main ?? process.argv[1] === import.meta.filename) {
  const { port, minutes } = parseArgs({ options: { port: { type: 'string' }, minutes: { type: 'string', default: '15' } } }).values
  const stop = () => process.exit(0)
  for (const signal of ['SIGTERM', 'SIGINT']) process.on(signal, stop)
  // Should nobody stop it, it doesn't outlive the run.
  setTimeout(stop, Number(minutes) * 60_000)
  const standIn = createStandIn()
  const { address, port: got } = await standIn.listen(Number(port))
  console.log(`DECANTI_SERVER ready at ${address}:${got}`)
}
