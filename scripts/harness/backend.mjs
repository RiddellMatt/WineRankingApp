/**
 * The harness's fake Supabase: answers every request the app makes, from
 * memory. A request it doesn't know returns undefined, and index.mjs fails the
 * run and names it. When the app starts using a new table, function or column,
 * add it here. No Playwright in this file, so `npm test` can check it.
 */
import { FREE_WINE_LIMIT, FREE_WISHLIST_LIMIT } from '../../src/config.ts'
import { FREE_AI_SCANS } from '../../supabase/functions/_shared/scanQuota.ts'
import { SITE_URL } from '../../src/brand.ts'
import { AI_SCAN_CONSENT_VERSION } from '../../src/lib/aiScanConsentCopy.ts'
import { HARNESS_ENV } from './env.ts'

export const BACKEND = HARNESS_ENV.VITE_SUPABASE_URL
/** The oldest build that may run (src/lib/minVersion.ts). Here, any build. */
export const APP_VERSION_FILE = `${SITE_URL}app-version.json`
/** The map's place search (src/lib/placeSearch.ts), asked a moment after typing in the place field. */
const PLACE_SEARCH = 'https://photon.komoot.io/api/'
export const USER_ID = '11111111-1111-4111-8111-111111111111'
/** The person an email sign-in opens, with `emailAccount`. */
export const SECOND_USER_ID = '22222222-2222-4222-8222-222222222222'
/** Every run starts at this moment: noon in New York, outside December's recap season. */
export const NOW = Date.UTC(2026, 5, 17, 16)
const DAY = 86_400_000

/** Supabase never gives out a refresh token twice, and the app relies on that after a sign-out. */
let sessionsGiven = 0

/** What each account state holds. */
export const ACCOUNTS = {
  guest: { tried: 3, wishlist: 1, pro: false, scansUsed: 0 },
  free: { tried: FREE_WINE_LIMIT, wishlist: FREE_WISHLIST_LIMIT, pro: false, scansUsed: FREE_AI_SCANS },
  // Nobody yet. "Try it first" makes this an empty guest account.
  'signed-out': { tried: 0, wishlist: 0, pro: false, scansUsed: 0 },
  pro: { tried: FREE_WINE_LIMIT + 4, wishlist: FREE_WISHLIST_LIMIT + 3, pro: true, scansUsed: 0 },
}

/** name, winery, vintage, type, varietal, region, bottle price, rating */
const WINES = [
  ['Barolo Riserva', 'Marchesi di Barolo', 2016, 'Red', 'Nebbiolo', 'Piedmont, Italy', 85, 9.5],
  ['Whispering Angel', "Château d'Esclans", 2023, 'Rosé', 'Grenache', 'Provence, France', 24, 8],
  ['Long Meadow Ranch Estate Reserve Cabernet Sauvignon', 'Long Meadow Ranch', 2018, 'Red', 'Cabernet Sauvignon', 'Napa Valley, California', 185, 9.25],
  ['Cloudy Bay Sauvignon Blanc', 'Cloudy Bay', 2022, 'White', 'Sauvignon Blanc', 'Marlborough, New Zealand', 32, 8.5],
  ['Catena Malbec', 'Bodega Catena Zapata', 2020, 'Red', 'Malbec', 'Mendoza, Argentina', 21, 7.75],
  ['Brut Réserve', 'Billecart-Salmon', null, 'Sparkling', 'Champagne Blend', 'Champagne, France', 60, 9],
  ['Dr. Loosen Riesling Kabinett', 'Dr. Loosen', 2021, 'White', 'Riesling', 'Mosel, Germany', 23, 8.25],
  ['Rioja Gran Reserva 904', 'La Rioja Alta', 2011, 'Red', 'Tempranillo', 'Rioja, Spain', 70, 8.75],
  ['Kiona Lemberger', 'Kiona Vineyards', 2019, 'Red', 'Blaufränkisch', 'Red Mountain, Washington', null, 6.5],
  ['Sancerre', 'Domaine Vacheron', 2021, 'White', 'Sauvignon Blanc', 'Loire Valley, France', 45, 8],
  ['Penfolds Bin 389', 'Penfolds', 2019, 'Red', 'Shiraz', 'South Australia', 75, 7.25],
  ['10 Year Old Tawny Port', "Graham's", null, 'Fortified', 'Port Blend', 'Douro, Portugal', 38, 0],
  ['Chablis Premier Cru Montmains', 'La Chablisienne', 2020, 'White', 'Chardonnay', 'Burgundy, France', 42, 8.5],
  ['Tignanello', 'Antinori', 2019, 'Red', 'Sangiovese', 'Tuscany, Italy', 140, 9.25],
  ['Zind Pinot Gris', 'Zind-Humbrecht', 2020, 'White', 'Pinot Gris', 'Alsace, France', 34, 7.5],
  ['Meiomi Pinot Noir', 'Meiomi', 2022, 'Red', 'Pinot Noir', 'California', 22, 6.75],
  ['Grüner Veltliner Federspiel', 'Domäne Wachau', 2022, 'White', 'Grüner Veltliner', 'Wachau, Austria', 20, 8],
  ['Kanonkop Pinotage', 'Kanonkop', 2019, 'Red', 'Pinotage', 'Stellenbosch, South Africa', 48, 8.25],
  ['Albariño de Fefiñanes', 'Palacio de Fefiñanes', 2022, 'White', 'Albariño', 'Rías Baixas, Spain', 28, 8.5],
  ['Prosecco Superiore', 'Nino Franco', null, 'Sparkling', 'Glera', 'Veneto, Italy', 19, 7],
  ['Evenstad Reserve Pinot Noir', 'Domaine Serene', 2018, 'Red', 'Pinot Noir', 'Willamette Valley, Oregon', 90, 9],
  ['Tokaji Aszú 5 Puttonyos', 'Royal Tokaji', 2017, 'Dessert', 'Furmint', 'Tokaj, Hungary', 65, 8.75],
  ['Assyrtiko Santorini', 'Domaine Sigalas', 2021, 'White', 'Assyrtiko', 'Santorini, Greece', 36, 8],
  ['Château Musar Rouge', 'Château Musar', 2016, 'Red', 'Cabernet Blend', 'Bekaa Valley, Lebanon', 55, 7.75],
  // The wishlist starts here, so nothing to try is already in a cellar.
  ['Brunello di Montalcino', 'Il Poggione', 2018, 'Red', 'Sangiovese', 'Tuscany, Italy', 72, 0],
  ['Vouvray Sec', 'Domaine Huet', 2021, 'White', 'Chenin Blanc', 'Loire Valley, France', 35, 0],
  ['Hermitage La Chapelle', 'Paul Jaboulet Aîné', 2015, 'Red', 'Syrah', 'Rhône Valley, France', 210, 0],
  ['Felton Road Bannockburn Pinot Noir', 'Felton Road', 2021, 'Red', 'Pinot Noir', 'Central Otago, New Zealand', 68, 0],
  ['Quinta do Crasto Douro Red', 'Quinta do Crasto', 2020, 'Red', 'Touriga Nacional', 'Douro, Portugal', 24, 0],
  ['Franciacorta Cuvée Prestige', "Ca' del Bosco", null, 'Sparkling', 'Chardonnay', 'Lombardy, Italy', 44, 0],
  ['Eden Valley Riesling', 'Pewsey Vale', 2022, 'White', 'Riesling', 'South Australia', 21, 0],
  ['Bandol Rosé', 'Domaine Tempier', 2022, 'Rosé', 'Mourvèdre', 'Provence, France', 46, 0],
]
/** The first bottle on the wishlist: every bottle before it can be in a cellar. */
const WISHLIST_FROM = 24

const uuid = (kind, n) => `${String(kind).repeat(8)}-0000-4000-8000-${String(n).padStart(12, '0')}`

export function wineRow(n, status, userId, now) {
  const tried = status === 'tried'
  const bottle = tried ? (n < WISHLIST_FROM ? WINES[n] : null) : WINES[WISHLIST_FROM + n]
  // The free limits come from src/config.ts, so they can outgrow the list.
  if (!bottle) throw new Error('Harness: too few seeded wines; add more to scripts/harness/backend.mjs')
  const [name, winery, vintage, type, varietal, region, price, score] = bottle
  const rating = tried ? score : 0
  return {
    id: uuid(tried ? 2 : 3, n + 1), user_id: userId, name, winery, vintage, type, varietal, region,
    price, glass_price: null, bottle_price: price, rating, rating_enjoyment: rating, rating_value: null, rating_buy_again: null, rating_scale: 10,
    notes: tried && n === 0 ? 'Rose, tar and dried cherry. Needs an hour open.' : '', tasting_tags: [], with_friend_ids: [], compared_with_ids: [],
    purchased_at: '', tried_on: tried ? new Date(now - (n * 6 + 2) * DAY).toISOString().slice(0, 10) : null, pours: [], photo_urls: [],
    taste: {}, taste_source: 'typical', status, added_at: now - (n * 6 + 2) * DAY - (tried ? 0 : DAY),
  }
}

/** Tables the app reads that start empty here. Writes to them succeed. */
const EMPTY_TABLES = new Set([
  'activity_events', 'activity_milestone_reactions', 'activity_reactions', 'friendships', 'notifications', 'pro_trials',
  'top_list_shares', 'user_badge_tiers', 'user_blocks', 'user_journey_completions', 'user_reports', 'wine_shares',
])

/** The most rows Supabase's API gives in one answer, by default (#900). */
const MAX_ROWS = 1000

const RPC = {
  attach_referral_code: null, claim_signup_event: false, friend_profiles: [], list_my_blocks: [],
  // No ticket, so nothing of a guest's is ever handed in (#947). A check that wants one answers these itself.
  request_guest_move_ticket: null, hand_in_guest_move: false, finish_guest_move: false,
  register_my_device: null, retry_referral_qualification: null, return_scan: '"none"', tagged_friend_names: [],
}

/**
 * A wines answer with other rows. The count goes with them: the app takes rows
 * short of the count for a cellar that didn't all come.
 */
export const withRows = (answer, rows) => ({ ...answer, body: rows, headers: { ...answer.headers, 'content-range': `*/${rows.length}` } })

/** Edge functions with nothing to show. Scans have no default: pass the wines you want in `routes`. */
const FUNCTIONS = new Set(['log-scan-correction', 'register-push-token'])

const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')

/**
 * `handle({ method, url, headers, body })` answers one request with
 * `{ status, headers, body }`. `null` drops it like a lost connection;
 * `undefined` means nothing here knows it. `routes` answers come first: the key
 * is a path with an optional method (`'POST /functions/v1/scan-menu'`), or a
 * full URL for another host; the value is the JSON to return, or a function of
 * the request that returns `{ status, headers, body }`, null, or undefined for
 * the usual answer.
 *
 * `emailAccount` adds a second person, with that account's wines and plan: a
 * password or browser sign-in opens theirs, and each request is answered for whoever sent it.
 *
 * `clock` is the server's time: the harness's own by default, `Date.now` for a real phone (standIn.mjs).
 * `sessionSeconds` is asked for each session: how long its token lasts, a day by default.
 * `newProfile` leaves the profile as the database makes it for a new guest, with nothing answered.
 * `aiScan` is what the first account said about scan photos going to Google (#616):
 * 'allowed', so scans run as before, 'off', or 'unset', which asks. The second person has said nothing.
 */
export function createBackend({ account, routes = {}, emailAccount = null, userId = USER_ID, appleLogin = false, googleLogin = false, clock = () => NOW, sessionSeconds = () => 86_400, newProfile = false, aiScan = 'allowed' }) {
  const state = ACCOUNTS[account]
  const second = emailAccount && createBackend({ account: emailAccount, userId: SECOND_USER_ID, aiScan: 'unset', clock, sessionSeconds })
  const guest = userId === USER_ID && (account === 'guest' || account === 'signed-out')
  const wines = new Map()
  for (let n = 0; n < state.tried; n++) wines.set(uuid(2, n + 1), wineRow(n, 'tried', userId, clock()))
  for (let n = 0; n < state.wishlist; n++) wines.set(uuid(3, n + 1), wineRow(n, 'wishlist', userId, clock()))

  const email = guest ? '' : userId === USER_ID ? 'harness@example.com' : 'second@example.com'
  const user = {
    id: userId, aud: 'authenticated', role: 'authenticated', email, is_anonymous: guest,
    app_metadata: guest ? {} : { provider: 'email', providers: ['email'] }, user_metadata: aiScan === 'unset' ? {} : { ai_scan_consent: { allowed: aiScan === 'allowed', version: AI_SCAN_CONSENT_VERSION, at: NOW - DAY, account: userId } }, identities: [], created_at: '2026-01-05T15:00:00Z',
  }
  if (appleLogin) Object.assign(user, { app_metadata: { provider: 'apple', providers: ['apple'] }, identities: [{ provider: 'apple', id: 'harness-apple' }] })
  if (googleLogin) Object.assign(user, { app_metadata: { provider: 'google', providers: ['google'] }, identities: [{ provider: 'google', id: 'harness-google' }] })
  const profile = {
    id: userId, display_name: guest ? 'Guest' : userId === USER_ID ? 'Harper Ness' : 'Sam Vale', email, avatar_url: null, is_pro: state.pro, pro_until: null, bonus_pro_days: 0,
    // Answered, so the ranking question doesn't cover every screen.
    ranking_preference: 'balanced', referral_code: 'HARNESS1', referral_status: null, qualified_referral_count: 0, bonus_menu_scans: 0,
  }
  // As private.handle_new_user() does.
  if (newProfile) Object.assign(profile, { display_name: 'Wine lover', ranking_preference: null })
  const b64 = (value) => Buffer.from(JSON.stringify(value)).toString('base64url')
  const session = () => {
    const lasts = sessionSeconds()
    const exp = Math.floor(clock() / 1000) + lasts
    return {
      access_token: `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: userId, exp, role: 'authenticated', is_anonymous: user.is_anonymous })}.sig`,
      refresh_token: `harness-${userId[0]}-${++sessionsGiven}`, token_type: 'bearer', expires_in: lasts, expires_at: exp, user,
    }
  }

  /** Codes already traded for a session: Supabase takes each one once. */
  const spentCodes = new Set()
  /** The end of a browser sign-in. Codes come from `finishSignIn` in index.mjs. */
  function exchange({ auth_code: code, code_verifier: verifier }) {
    if (!verifier || spentCodes.has(code)) return reply({ code: 'flow_state_not_found', message: 'invalid flow state, no valid flow state found' }, 404)
    spentCodes.add(code)
    const [kind, provider] = code.split('-')
    // Linking saves the guest: the same person, with a login.
    if (kind === 'link') Object.assign(user, { is_anonymous: false, email: 'saved@example.com', app_metadata: { provider, providers: [provider] } })
    return reply(session())
  }

  const reply = (body, status = 200, headers = {}) => ({ status, headers, body })

  /** One row or a list, with only the columns asked for, the way PostgREST answers. */
  function rows(request, list) {
    const columns = request.url.searchParams.get('select')
    const shaped = !columns || columns.includes('*') || columns.includes('(')
      ? list
      : list.map((row) => Object.fromEntries(columns.split(',').map((name) => [name.trim(), row[name.trim()] ?? null])))
    if (request.headers.accept?.includes('pgrst.object')) {
      return shaped.length === 1 ? reply(shaped[0]) : reply({ code: 'PGRST116', message: 'The result contains 0 rows', details: '', hint: null }, 406)
    }
    return reply(shaped, 200, { 'content-range': `*/${shaped.length}` })
  }

  function table(name, request) {
    const { method, url, body } = request
    const filter = (column) => url.searchParams.get(column)
    if (method === 'HEAD' && (name === 'menu_scan_usage' || name === 'label_scan_usage')) {
      return reply('', 200, { 'content-range': `*/${name === 'menu_scan_usage' ? state.scansUsed : 0}` })
    }
    if (name === 'profiles') {
      if (method === 'GET') return rows(request, filter('id') === `eq.${userId}` ? [profile] : [])
      if (method === 'PATCH') return rows(request, [Object.assign(profile, body)])
    }
    if (name === 'wines') {
      if (method === 'GET') {
        if (filter('user_id') !== `eq.${userId}`) return rows(request, [])
        const after = filter('id')?.match(/^gt\.(.+)$/)?.[1] ?? ''
        const only = filter('id')?.match(/^in\.\((.*)\)$/)?.[1].replaceAll('"', '').split(',')
        const one = filter('id')?.match(/^eq\.(.+)$/)?.[1]
        const byId = filter('order')?.startsWith('id')
        const asked = [...wines.values()].filter((row) => row.id > after && (!only || only.includes(row.id)) && (!one || row.id === one)).sort((a, b) => (byId ? (a.id < b.id ? -1 : 1) : b.added_at - a.added_at))
        const answer = rows(request, asked.slice(0, Math.min(Number(filter('limit') ?? MAX_ROWS), MAX_ROWS)))
        return { ...answer, headers: { 'content-range': `*/${asked.length}` } }
      }
      if (method === 'POST') {
        for (const row of [body].flat()) wines.set(row.id, { ...wines.get(row.id), ...row })
        return reply('', 201)
      }
      if (method === 'PATCH') {
        const stored = filter('user_id') === `eq.${userId}` && wines.get(filter('id')?.replace(/^eq\./, ''))
        // Only while the photos are still these: how a copied photo's address is changed (#947).
        const photos = filter('photo_urls')
        if (stored && photos && photos !== `eq.{${stored.photo_urls.map((url) => `"${url}"`).join(',')}}`) return rows(request, [])
        // And only while the later dates are still these (#1015).
        const pours = filter('pours')
        if (stored && pours && pours !== `eq.${JSON.stringify(stored.pours)}`) return rows(request, [])
        return rows(request, stored ? [Object.assign(stored, body)] : [])
      }
      if (method === 'DELETE') {
        wines.delete(filter('id')?.replace(/^eq\./, ''))
        return reply('', 204)
      }
    }
    if (EMPTY_TABLES.has(name)) return method === 'GET' || method === 'HEAD' ? rows(request, []) : reply('', method === 'POST' ? 201 : 204)
    return undefined
  }

  function answer(request) {
    const { method, url, body } = request
    if (method === 'GET' && url.href === APP_VERSION_FILE) return reply({ ios: { minBuild: 0 }, android: { minBuild: 0 } })
    if (method === 'GET' && url.origin + url.pathname === PLACE_SEARCH) return reply({ type: 'FeatureCollection', features: [] })
    if (url.origin !== BACKEND) return undefined
    const [, area, , ...rest] = url.pathname.split('/')
    const path = rest.join('/')
    if (area === 'auth') {
      if (method === 'GET' && path === 'settings') return reply({ external: {} })
      if (method === 'GET' && path === 'user') return reply(user)
      if (method === 'PUT' && path === 'user') return reply(Object.assign(user, { user_metadata: { ...user.user_metadata, ...body?.data } }))
      if (method === 'POST' && path === 'token' && url.searchParams.get('grant_type') === 'pkce') return exchange(body)
      if (method === 'POST' && path === 'token') return reply(session())
      // Where linking a login to a guest sends the browser. A plain sign-in builds that address itself.
      if (method === 'GET' && path === 'user/identities/authorize') return reply({ url: `${BACKEND}/auth/v1/authorize?provider=${url.searchParams.get('provider')}&link=1` })
      // Anonymous sign-up only: a form sign-up sends an email address.
      if (method === 'POST' && path === 'signup' && !body?.email) return reply(session())
      if (method === 'POST' && path === 'logout') return reply('', 204)
    }
    if (area === 'rest' && rest[0] === 'rpc') return Object.hasOwn(RPC, rest[1]) ? reply(RPC[rest[1]]) : undefined
    if (area === 'rest') return table(path, request)
    if (area === 'functions' && path === 'find-friend') return reply({ profile: null })
    if (area === 'functions' && FUNCTIONS.has(path)) return reply({})
    if (area === 'storage' && rest[0] === 'object') {
      if (method === 'GET' && rest[1] === 'public') return reply(PIXEL, 200, { 'content-type': 'image/png' })
      if (method === 'POST' && rest[1] === 'list') return reply([])
      if (method === 'POST' || method === 'PUT') return reply({ Id: uuid(4, 1), Key: rest.slice(1).join('/') })
      if (method === 'DELETE') return reply([])
    }
    return undefined
  }

  /** Whether the second person sent this: signing in with a password or in the browser, or with a token of theirs. */
  function fromSecond({ url, headers, body }) {
    if (url.pathname === '/auth/v1/token') return url.searchParams.get('grant_type') === 'password' || String(body?.auth_code).startsWith('signin-') || String(body?.refresh_token).startsWith(`harness-${SECOND_USER_ID[0]}-`)
    const claims = headers.authorization?.split('.')[1]
    return Boolean(claims) && Buffer.from(claims, 'base64url').toString().includes(SECOND_USER_ID)
  }

  return {
    session,
    /** What the email account's profile says, to change before that person signs in. */
    emailProfile: second && second.profile,
    /** And what is in their cellar, by id. */
    emailWines: second && second.wines,
    wines,
    profile,
    handle({ method, url: rawUrl, headers = {}, body = null }) {
      const url = new URL(rawUrl)
      const request = { method, url, headers, body }
      const usual = () => (second && fromSecond(request) ? second.handle({ method, url: rawUrl, headers, body }) : answer(request))
      const place = url.origin === BACKEND ? url.pathname : url.origin + url.pathname
      for (const key of [`${method} ${place}`, place]) {
        if (!Object.hasOwn(routes, key)) continue
        const route = routes[key]
        const given = typeof route === 'function' ? route(request) : reply(route)
        // A route that only takes its time settles with undefined, and the usual answer follows.
        if (given instanceof Promise) return given.then((late) => (late === undefined ? usual() : late))
        if (given !== undefined) return given
      }
      return usual()
    },
  }
}
