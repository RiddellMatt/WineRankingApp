/**
 * The harness's pretend Supabase (backend.mjs) as a real HTTP server, for the
 * app in the iOS simulator (#648): real time, 127.0.0.1 only, everyone and
 * every key made up. scripts/sim-screenshots.sh starts one per flow and stops it:
 *
 *   node --import tsx scripts/harness/standIn.mjs --port 8787
 *
 * It starts with nobody: "Try it first" makes the one guest, and any email and password open one empty account. Each request is a
 * `DECANTI_SERVER` line on stdout. `GET /stand-in/check?name=<check>&wait=<seconds>`
 * answers one line, from what was really received:
 *
 *   DECANTI_SERVER_CHECK PASS|FAIL name=<check> <what it saw>
 *
 * It fails on a request it doesn't know. It proves what the app sends, never
 * what the real server would answer.
 *
 * A flow can make it behave badly with `GET /stand-in/mode?set=<mode>`, from then on:
 *
 *   normal        answers
 *   hang          takes each request and never answers it; leaving `hang` closes the connections it held
 *   drop          closes the connection without a word
 *   error         answers 503 to everything
 *   offline       drops everything, and says so at `GET /stand-in/phone`: an app started on the screen
 *                 `welcome-offline` then believes the phone has no connection. For layout only: it is
 *                 the app that is told, never the phone
 *   short-token   answers, but each session it gives out ends after `&seconds=<n>` (100 by default:
 *                 supabase-js renews any with under 90 left, so a shorter one is renewed without a pause)
 *
 * What comes in while it hangs, drops, errs or is offline never counts as received: `record.lost` has it.
 * Three waits, as a flow has no clock: `&until=expired` changes the mode, then answers once every
 * token given out has ended. `&after-saves=<n>` changes it only once n tries to save a wine
 * were lost since the mode was last set. `&after-seen=<check>` changes it only once the app has
 * logged a PASS for that check, which it says with `GET /stand-in/seen?check=<check>` in any mode.
 */
import { createServer } from 'node:http'
import { parseArgs } from 'node:util'
import { TEST_SERVER_KEY } from '../../src/lib/testServer.ts'
import { BACKEND, createBackend, SECOND_USER_ID, wineRow } from './backend.mjs'

export const HOST = '127.0.0.1'
/** The wines the flows in mobile/flows type in, in this order. */
export const FIRST_WINE = 'Simulator Red'
export const SECOND_WINE = 'Second Red'
export const THIRD_WINE = 'Closed Early'
/** What the flow friend-not-found types in: a sign-in, and an address nobody uses. All made up. */
export const FRIEND_FLOW = { email: 'second@example.com', password: 'stand-in-only', friend: 'nobody@example.com' }
/** What friend-request-fails types in: the same sign-in, and somebody the server finds but takes no request for. */
export const REFUSED_FRIEND = { email: 'refused@example.com', id: '33333333-3333-4333-8333-333333333333' }
/** What photo-unreachable signs in with. This one already has a profile photo. */
export const PHOTO_FLOW = { email: 'photo@example.com', password: 'stand-in-only' }
/** What offline-badge signs in with. Two wines are on this one's Want to try, so one more earns Curator. */
export const WISH_FLOW = { email: 'wishes@example.com', password: 'stand-in-only' }
const AVATAR = `avatars/${SECOND_USER_ID}/avatar.jpg`
/** How a JPEG begins. The app sends one inside a form. */
const JPEG = Buffer.from([0xff, 0xd8, 0xff])
const PUBLIC_PHOTO = '/storage/v1/object/public/'
export const MODES = ['normal', 'hang', 'drop', 'error', 'offline', 'short-token']
/** The modes in which nothing gets through. */
const BAD_MODES = ['hang', 'drop', 'error', 'offline']
/** The longest a flow may wait for tokens to end, or for tries to save. */
const EXPIRY_WAIT_S = 120
const SAVES_WAIT_S = 60
/** The longest it may wait for the app to measure what is on the screen: a slow launch, and then some. */
const SEEN_WAIT_S = 30
const DAY_S = 86_400
/** How long after everything has arrived a second copy still counts. */
const SETTLE_MS = 2000

/** An account's own tables, photos, functions and profile: only ever asked for with its token. */
const ACCOUNT_DATA = /^\/((rest|storage|functions)\/v1\/|auth\/v1\/user(\/|$))/
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET, HEAD, POST, PUT, PATCH, DELETE, OPTIONS', 'access-control-expose-headers': '*', 'access-control-max-age': '600' }

/** What no flow may do, whatever else it checks. */
function strangeIn({ unknown, strays, others }) {
  const problems = []
  if (unknown.length) problems.push(`requests this server doesn't know: ${[...new Set(unknown)].join(', ')}`)
  if (strays.length) problems.push(`account data asked for without the guest's token: ${[...new Set(strays)].join(', ')}`)
  if (others.length) problems.push(`rows asked for or changed that are not the guest's own: ${[...new Set(others)].join(', ')}`)
  return problems
}

/** One guest all along, and each of these wines received once, whole and as theirs, and no other. */
function onlyThese(names, record) {
  const { guests, wines, lost } = record
  const problems = []
  if (guests.length !== 1) problems.push(`${guests.length} guest accounts were made, not 1`)
  if (lost.some(({ what }) => what === 'POST /auth/v1/signup')) problems.push('another guest account was asked for')
  const saves = wines.filter(({ method }) => method !== 'DELETE')
  for (const name of names) {
    const times = saves.filter(({ row }) => row?.name === name).length
    if (times !== 1) problems.push(`"${name}" arrived ${times} times, not once`)
  }
  for (const { method, row, from } of saves) {
    if (method !== 'POST') problems.push(`a wine was changed by ${method}`)
    if (!names.includes(row?.name)) problems.push(`"${row?.name}" arrived, which nobody typed in`)
    else if (row.type !== 'Red' || row.status !== 'tried') problems.push(`"${row.name}" is ${row.type} (${row.status}), not Red (tried)`)
    if (!from || row?.user_id !== from) problems.push("a wine isn't the guest's own")
  }
  return [...problems, ...strangeIn(record)]
}

/**
 * What the app asks first when it saves a wine: which photos the wine has (`persistWinePhotos`). With no answer to
 * that the save runs out of time before the wine itself is sent, so this is what counts the tries.
 */
const SAVE_BEGINS = 'POST /storage/v1/object/list/wine-photos'
/** Tries to save a wine that the server didn't take, while `after` changes to wines had arrived. */
const lostSaves = ({ lost }, mode, after) => lost.filter((one) => one.mode === mode && one.what === SAVE_BEGINS && one.after === after).length

/** One email sign-in, as `typed`, and nothing done as a guest or to a wine. */
function onlySignedIn(typed, { guests, wines, signIns }) {
  const problems = []
  if (guests.length) problems.push(`${guests.length} guest accounts were made`)
  if (signIns.length !== 1) problems.push(`${signIns.length} sign-ins, not 1`)
  else if (signIns[0].email !== typed.email || signIns[0].password !== typed.password) problems.push(`the sign-in came as "${signIns[0].email}" with "${signIns[0].password}", not as typed`)
  if (wines.length) problems.push('a wine was changed')
  return problems
}
/** How often `what` came while the server dropped everything, the web view's permission request for it included. */
const dropped = ({ lost }, what) => lost.filter((one) => one.mode === 'drop' && one.what === what).length

/** Whether the app was ever told that the phone has no connection, and tried something then. */
const triedOffline = ({ lost }) => lost.some(({ mode }) => mode === 'offline')

/** What is wrong, per check, from the record alone. An empty list passes. */
export const CHECKS = {
  /** The app's own first question got here, through the web view's permission request and back. */
  connection({ asked, preflights }) {
    if (asked.some(({ path, origin }) => origin && path === '/auth/v1/settings')) return []
    return [preflights > 0 ? "only the web view's permission request (OPTIONS) arrived, never the request itself" : 'no request from the app arrived']
  },
  /** One guest was made, and their first wine arrived once. */
  'guest-first-run'(record) {
    const { guests, wines } = record
    const problems = []
    if (guests.length !== 1) problems.push(`${guests.length} guest accounts were made, not 1`)
    if (wines.length !== 1) problems.push(`a wine arrived ${wines.length} times, not once`)
    for (const { method, row, from } of wines) {
      if (method !== 'POST') problems.push(`a wine was changed by ${method}`)
      if (row?.type !== 'Red') problems.push(`the wine's type is ${row?.type ?? null}, not Red`)
      if (row?.name !== FIRST_WINE || row?.status !== 'tried') problems.push(`the wine is "${row?.name}" (${row?.status}), not "${FIRST_WINE}" (tried)`)
      if (!from || row?.user_id !== from) problems.push("the wine isn't the guest's own")
    }
    return [...problems, ...strangeIn(record)]
  },
  /** #525, #580: a save and its retry both hang, the next wine takes the first along, and a save cut off by closing the app arrives too. */
  'save-no-answer'(record) {
    const problems = onlyThese([FIRST_WINE, SECOND_WINE, THIRD_WINE], record)
    const [first, last] = [lostSaves(record, 'hang', 0), lostSaves(record, 'hang', 2)]
    if (first < 2) problems.push(`${first} tries to save the first wine were left without an answer, not 2 or more`)
    if (last < 1) problems.push('no try to save the third wine was left without an answer')
    return problems
  },
  /** #452 B, #428: with the session run out and nobody to renew it, one wine is added and the first removed. Both arrive, once, from the same guest. */
  'expired-guest'(record) {
    const problems = onlyThese([FIRST_WINE, SECOND_WINE], record)
    const { wines, lost } = record
    const first = wines.find(({ row }) => row?.name === FIRST_WINE)?.id
    const removals = wines.filter(({ method }) => method === 'DELETE')
    const right = removals.filter(({ id }) => id !== undefined && id === first).length
    if (right !== 1) problems.push(`"${FIRST_WINE}" was removed ${right} times, not once`)
    if (removals.length !== right) problems.push('another wine was removed')
    if (!lost.some(({ mode }) => mode === 'drop')) problems.push('no request was dropped, so the server was never out of reach')
    return problems
  },
  /** #429, #524: the second wine is saved with the server out of reach, and arrives after the app was closed and opened again. */
  'relaunch-unreachable'(record) {
    const problems = onlyThese([FIRST_WINE, SECOND_WINE], record)
    if (record.wines.some(({ method }) => method === 'DELETE')) problems.push('a wine was removed')
    if (lostSaves(record, 'drop', 1) < 1) problems.push('no try to save the second wine was dropped')
    return problems
  },
  /** #593: someone signed in with an email looks up one address nobody uses, once, and no request goes out. */
  'friend-not-found'(record) {
    const { guests, wines, signIns, lookups, friendships } = record
    const problems = []
    if (guests.length) problems.push(`${guests.length} guest accounts were made`)
    if (signIns.length !== 1) problems.push(`${signIns.length} sign-ins, not 1`)
    else if (signIns[0].email !== FRIEND_FLOW.email || signIns[0].password !== FRIEND_FLOW.password) problems.push(`the sign-in came as "${signIns[0].email}" with "${signIns[0].password}", not as typed`)
    if (lookups.length !== 1) problems.push(`${lookups.length} addresses were looked up, not 1`)
    for (const { email, from } of lookups) {
      if (email !== FRIEND_FLOW.friend) problems.push(`"${email}" was looked up, not "${FRIEND_FLOW.friend}"`)
      if (from !== SECOND_USER_ID) problems.push('the lookup came from someone else')
    }
    if (friendships.length) problems.push('a friend request was sent')
    if (wines.length) problems.push('a wine was changed')
    return [...problems, ...strangeIn(record)]
  },
  /** #614: one request to somebody the server finds is refused, and a second try never gets here. */
  'friend-request-fails'(record) {
    const { lookups, friendships } = record
    const problems = onlySignedIn(FRIEND_FLOW, record)
    if (lookups.length !== 1) problems.push(`${lookups.length} addresses were looked up, not 1`)
    for (const { email } of lookups) if (email !== REFUSED_FRIEND.email) problems.push(`"${email}" was looked up, not "${REFUSED_FRIEND.email}"`)
    if (friendships.length !== 1) problems.push(`${friendships.length} friend requests came, not 1`)
    for (const { method, to, from } of friendships) if (method !== 'POST' || to !== REFUSED_FRIEND.id || from !== SECOND_USER_ID) problems.push('a friend request is not from this person to the one they typed')
    if (dropped(record, 'POST /functions/v1/find-friend') < 1) problems.push('no second try was dropped')
    return [...problems, ...strangeIn(record)]
  },
  /** #452 A: neither "Try it first" nor the email form gets through, so nobody is signed in and no guest is made. */
  'way-in-unreachable'(record) {
    const { guests, signIns } = record
    const problems = []
    if (guests.length) problems.push(`${guests.length} guest accounts were made`)
    if (signIns.length) problems.push('somebody signed in')
    if (dropped(record, 'GET /auth/v1/settings') < 1) problems.push('no connection check was dropped, so "Try it first" was never refused')
    if (dropped(record, 'POST /auth/v1/token') < 1) problems.push('no sign-in was dropped')
    if (dropped(record, 'POST /auth/v1/signup')) problems.push('a guest account was asked for without a connection')
    return [...problems, ...strangeIn(record)]
  },
  /** #524: two wines are saved with the server out of reach, one after the other, and each arrives once with the app left open. */
  'unsent-comes-back'(record) {
    const problems = onlyThese([FIRST_WINE, SECOND_WINE], record)
    if (record.wines.some(({ method }) => method === 'DELETE')) problems.push('a wine was removed')
    for (const [after, name] of [[0, FIRST_WINE], [1, SECOND_WINE]]) if (lostSaves(record, 'drop', after) < 1) problems.push(`no try to save "${name}" was dropped`)
    return problems
  },
  /** #447: a photo is neither removed nor changed with the server out of reach. Then it is changed and removed, once each. */
  'photo-unreachable'(record) {
    const { uploads, photos } = record
    const problems = onlySignedIn(PHOTO_FLOW, record)
    const tries = dropped(record, 'GET /auth/v1/user')
    if (tries < 2) problems.push(`${tries} photo changes were dropped, not 2 or more`)
    if (uploads.length !== 1) problems.push(`${uploads.length} photos came, not 1`)
    for (const { path, jpeg, bytes } of uploads) if (path !== AVATAR || !jpeg || bytes < 1000) problems.push(`the photo came as ${path} (${jpeg ? '' : 'no '}JPEG, ${bytes} bytes)`)
    const saved = photos.map((url) => (url === null ? 'none' : String(url).includes(`${PUBLIC_PHOTO}${AVATAR}?`) ? 'the new one' : url)).join(', then ')
    if (saved !== 'the new one, then none') problems.push(`the profile's photo became ${saved || 'nothing else'}, not the new one, then none`)
    return [...problems, ...strangeIn(record)]
  },
  /** #412: somebody without a connection looks at the welcome screen, twice, then gets one and makes one guest account. */
  'offline-welcome'(record) {
    const { guests, wines, signIns, phoneAsked } = record
    const problems = []
    if (guests.length !== 1) problems.push(`${guests.length} guest accounts were made, not 1`)
    if (signIns.length) problems.push('somebody signed in')
    if (wines.length) problems.push('a wine was changed')
    if (phoneAsked.offline < 1) problems.push('the app never heard that the phone is offline')
    return [...problems, ...strangeIn(record)]
  },
  /** #800: a third wine to try, saved while the app believes there is no connection, arrives once there is one. */
  'offline-badge'(record) {
    const { wines } = record
    const problems = onlySignedIn(WISH_FLOW, { ...record, wines: [] })
    if (wines.length !== 1) problems.push(`a wine arrived ${wines.length} times, not once`)
    for (const { method, row, from } of wines) if (method !== 'POST' || row?.name !== FIRST_WINE || row?.status !== 'wishlist' || from !== SECOND_USER_ID) problems.push(`"${row?.name}" (${row?.status}) came by ${method}, not "${FIRST_WINE}" (wishlist) from this person`)
    if (!triedOffline(record)) problems.push('nothing was tried without a connection')
    return [...problems, ...strangeIn(record)]
  },
  /** #416, #390: somebody signed in looks at the plans, with and without a connection. Nothing is bought and nothing changes. */
  'pro-sheet'(record) {
    const problems = onlySignedIn(FRIEND_FLOW, record)
    if (record.phoneAsked.offline < 1) problems.push('the app never heard that the phone is offline')
    return [...problems, ...strangeIn(record)]
  },
}

/** Whether a request names a person's rows other than `from`'s: any wines read, and any profile changed. */
function reachesOthers({ method, path, search, from }) {
  const column = { 'GET /rest/v1/wines': 'user_id', 'HEAD /rest/v1/wines': 'user_id', 'PATCH /rest/v1/profiles': 'id' }[`${method} ${path}`]
  return column !== undefined && new URLSearchParams(search).get(column) !== `eq.${from}`
}

/** The address of a request, or null when it makes no sense, such as `//`. */
const addressOf = (req) => (URL.canParse(req.url, `http://${HOST}`) ? new URL(req.url, `http://${HOST}`) : null)

export function createStandIn({ log = console.log, clock = Date.now, settleMs = SETTLE_MS, savesWaitMs = SAVES_WAIT_S * 1000, seenWaitMs = SEEN_WAIT_S * 1000 } = {}) {
  let mode = 'normal'
  let sessionSeconds = DAY_S
  const routes = {
    'POST /functions/v1/find-friend': ({ body }) => (body?.email === REFUSED_FRIEND.email ? { status: 200, body: { profile: { id: REFUSED_FRIEND.id, display_name: 'Robin Refused', avatar_url: null } } } : undefined),
    // It takes no friend request from anyone.
    'POST /rest/v1/friendships': () => ({ status: 500, body: { message: 'made up: this server takes no friend requests' } }),
  }
  const backend = createBackend({ account: 'signed-out', emailAccount: 'signed-out', clock, newProfile: true, sessionSeconds: () => sessionSeconds, routes })
  /**
   * What was received. `guests` by id; `wines` one entry per write, each with the guest whose token it had.
   * `lost`: what a bad mode kept from being received, the web view's permission request for it included, and
   * how many writes to wines had arrived by then (`after`). `signIns` and `lookups` hold what was typed,
   * `friendships` each write to them. `phoneAsked` counts what the app heard about the phone's connection.
   * `uploads` are the files sent, `photos` what the profile's photo became.
   */
  const record = { asked: [], preflights: 0, guests: [], wines: [], unknown: [], strays: [], others: [], sockets: 0, phoneAsked: { offline: 0, online: 0 }, expired: 0, lost: [], signIns: [], lookups: [], friendships: [], uploads: [], photos: [] }
  /** Every token given out: whose it is and when it ends. */
  const tokens = new Map()
  /**
   * The connections `hang` left without an answer. Closed once it is over: a browser opens only so many to one
   * address (Chromium 6), so ones held for good would keep the app out after the server is back.
   */
  const held = new Set()
  function hold(socket) {
    if (held.has(socket)) return
    held.add(socket)
    socket.once('close', () => held.delete(socket))
  }
  /** The checks the app has passed, as it said itself. */
  const seen = new Set()
  /** How much of `record.lost` there was when the mode was last set. */
  let lostBefore = 0

  /** The guest this request's token belongs to, or null; and whether it was theirs until it ended. */
  function sender(headers) {
    const token = tokens.get(/^bearer (.+)$/i.exec(headers.authorization ?? '')?.[1])
    const ended = token !== undefined && token.ends <= clock()
    return { from: token && !ended ? token.user : null, ended }
  }

  /** Behaves as `name` from now on. Returns what is wrong with the wish, or ''. */
  function setMode(name, seconds) {
    if (!MODES.includes(name)) return `there is no mode "${name}", only ${MODES.join(', ')}`
    const lasts = name === 'short-token' ? Number(seconds ?? 100) : DAY_S
    if (!Number.isInteger(lasts) || lasts < 1) return `a token can't last "${seconds}" seconds`
    mode = name
    sessionSeconds = lasts
    lostBefore = record.lost.length
    if (name !== 'hang') for (const socket of held) socket.destroy()
    return ''
  }

  const triedToSave = () => record.lost.slice(lostBefore).filter(({ what }) => what === SAVE_BEGINS).length
  /** Waits until `wanted` tries to save a wine were lost since the mode was last set. Returns what is wrong, or ''. */
  async function untilTried(wanted) {
    if (!Number.isInteger(wanted) || wanted < 1) return 'after-saves takes a number of tries'
    for (const end = Date.now() + savesWaitMs; triedToSave() < wanted; ) {
      if (Date.now() > end) return `${triedToSave()} tries to save a wine were lost, not ${wanted}`
      await new Promise((done) => setTimeout(done, 100))
    }
    return ''
  }

  /** Waits until the app has passed `check`. Returns what is wrong, or ''. */
  async function untilSeen(check) {
    for (const end = Date.now() + seenWaitMs; !seen.has(check); ) {
      if (Date.now() > end) return `the app never passed ${check || 'a check with no name'}`
      await new Promise((done) => setTimeout(done, 100))
    }
    return ''
  }

  /** One flow's wish, as one line. */
  async function changeMode(wish) {
    const [tries, check, expired] = [wish.get('after-saves'), wish.get('after-seen'), wish.get('until') === 'expired']
    const wrong = (tries !== null && await untilTried(Number(tries))) || (check !== null && await untilSeen(check)) || setMode(wish.get('set'), wish.get('seconds')) || (expired && await untilExpired()) || ''
    const line = `DECANTI_SERVER_MODE ${wrong ? `FAIL: ${wrong}` : `${mode}${mode === 'short-token' ? ` seconds=${sessionSeconds}` : ''}${expired ? ', and every token has ended' : ''}`}`
    log(line)
    return { ok: !wrong, line }
  }

  /** Waits until every token given out has ended. Returns what is wrong, or ''. */
  async function untilExpired() {
    const left = () => Math.max(0, ...[...tokens.values()].map(({ ends }) => ends - clock()))
    if (tokens.size === 0) return 'no token was given out'
    if (left() > EXPIRY_WAIT_S * 1000) return `a token lasts ${Math.round(left() / 1000)} seconds more`
    while (left() > 0) await new Promise((done) => setTimeout(done, Math.min(left(), 200)))
    return ''
  }

  /** One request, answered and recorded. */
  async function respond({ method, path, search, headers, body, raw }) {
    const what = `${method} ${path}`
    record.asked.push({ method, path, origin: headers.origin ?? null })
    // A public photo is read by the page itself, which has no key or token to send.
    if (method === 'GET' && path.startsWith(PUBLIC_PHOTO)) return backend.handle({ method, url: `${BACKEND}${path}`, headers, body })
    if (headers.apikey !== TEST_SERVER_KEY) {
      record.unknown.push(`${what} (another key)`)
      return { status: 401, body: { message: 'Invalid API key' } }
    }
    const { from, ended } = sender(headers)
    if (ACCOUNT_DATA.test(path) && ended) {
      record.expired += 1
      return { status: 401, body: { code: 'PGRST303', message: 'JWT expired' } }
    }
    if (ACCOUNT_DATA.test(path) && !from) {
      record.strays.push(what)
      return { status: 401, body: { code: 'PGRST301', message: 'No suitable key or wrong key type' } }
    }
    const signsIn = path === '/auth/v1/token' && new URLSearchParams(search).get('grant_type') === 'password'
    if (signsIn && body?.email === PHOTO_FLOW.email) backend.emailProfile.avatar_url = `http://${headers.host}${PUBLIC_PHOTO}${AVATAR}?v=1`
    if (signsIn && body?.email === WISH_FLOW.email) {
      for (const n of [0, 1]) {
        const row = wineRow(n, 'wishlist', SECOND_USER_ID, clock())
        backend.emailWines.set(row.id, row)
      }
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
    if (signsIn) record.signIns.push({ email: body?.email, password: body?.password })
    if (path === '/functions/v1/find-friend') record.lookups.push({ email: body?.email, from })
    if (path === '/rest/v1/friendships' && !['GET', 'HEAD'].includes(method)) record.friendships.push({ method, to: body?.addressee_id, from })
    if (path.startsWith('/storage/v1/object/avatars/') && ['POST', 'PUT'].includes(method)) record.uploads.push({ path: path.slice('/storage/v1/object/'.length), jpeg: raw.includes(JPEG), bytes: raw.length })
    if (path === '/rest/v1/profiles' && method === 'PATCH' && body && Object.hasOwn(body, 'avatar_url')) record.photos.push(body.avatar_url)
    if (path === '/rest/v1/wines' && !['GET', 'HEAD'].includes(method)) for (const row of [body].flat()) record.wines.push({ method, row, from, id: row?.id ?? new URLSearchParams(search).get('id')?.replace(/^eq\./, '') })
    return answer
  }

  function verdict(name) {
    const problems = Object.hasOwn(CHECKS, name) ? CHECKS[name](record) : ['there is no such check']
    const { asked, preflights, guests, wines, unknown, sockets, expired, lost } = record
    const origins = [...new Set(asked.map(({ origin }) => origin).filter(Boolean))].join(',') || 'none'
    const seen = `origin=${origins} requests=${asked.length} preflights=${preflights} guests=${guests.length} wines=${wines.length} unknown=${unknown.length} sockets-refused=${sockets}${expired ? ` expired-tokens=${expired}` : ''}${BAD_MODES.map((bad) => [bad, lost.filter((one) => one.mode === bad).length]).filter(([, n]) => n).map(([bad, n]) => ` lost-to-${bad}=${n}`).join('')}`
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
      if (path === '/stand-in/seen') {
        seen.add(searchParams.get('check'))
        return send(204, CORS)
      }
      if (path === '/stand-in/phone') {
        const online = mode !== 'offline'
        record.phoneAsked[online ? 'online' : 'offline'] += 1
        return send(200, { 'content-type': 'application/json', ...CORS }, JSON.stringify({ online }))
      }
      if (path === '/stand-in/mode') {
        const { ok, line } = await changeMode(searchParams)
        return send(ok ? 200 : 400, { 'content-type': 'text/plain' }, `${line}\n`)
      }
      // As it was when the request came: a flow may change it before the rest has arrived.
      const now = mode
      const asksFirst = req.method === 'OPTIONS'
      // An error still lets the web view ask: refused there, the app would see a lost connection.
      if (BAD_MODES.includes(now) && !(asksFirst && now === 'error')) {
        const what = `${asksFirst ? req.headers['access-control-request-method'] : req.method} ${path}`
        record.lost.push({ mode: now, what, permission: asksFirst, after: record.wines.length })
        log(`DECANTI_SERVER ${req.method} ${path} ${now}`)
        if (now === 'hang') hold(req.socket)
        for await (const chunk of req) void chunk
        if (now === 'drop' || now === 'offline') req.socket.destroy()
        if (now === 'error') send(503, { 'content-type': 'application/json', ...CORS }, JSON.stringify({ message: 'Service Unavailable' }))
        return
      }
      if (asksFirst) {
        record.preflights += 1
        return send(204, { ...CORS, 'access-control-allow-headers': req.headers['access-control-request-headers'] ?? '*' })
      }
      const chunks = []
      for await (const chunk of req) chunks.push(chunk)
      const raw = Buffer.concat(chunks)
      let body = raw.toString() || null
      try {
        body = JSON.parse(body)
      } catch {
        // Not JSON, such as a photo.
      }
      const answer = await respond({ method: req.method, path, search, headers: req.headers, body, raw })
      const status = answer.status ?? 200
      log(`DECANTI_SERVER ${req.method} ${path} ${status}`)
      const ready = typeof answer.body === 'string' || Buffer.isBuffer(answer.body)
      send(status, { 'content-type': 'application/json', ...CORS, ...answer.headers }, status === 204 ? undefined : ready ? answer.body : JSON.stringify(answer.body ?? null))
    } catch (error) {
      // Closed by the app before all of it had come: nothing was received.
      if (req.destroyed && !req.complete) return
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
    if (mode === 'hang') return hold(socket)
    if (mode === 'drop' || mode === 'offline') return socket.destroy()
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
