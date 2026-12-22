/**
 * The harness's fake Supabase: answers every request the app makes, from
 * memory. A request it doesn't know returns undefined, and index.mjs fails the
 * run and names it. When the app starts using a new table, function or column,
 * add it here. No Playwright in this file, so `npm test` can check it.
 */
import { FREE_WINE_LIMIT, FREE_WISHLIST_LIMIT } from '../../src/config.ts'
import { FREE_AI_SCANS } from '../../supabase/functions/_shared/scanQuota.ts'
import { HARNESS_ENV } from './env.ts'

export const BACKEND = HARNESS_ENV.VITE_SUPABASE_URL
export const USER_ID = '11111111-1111-4111-8111-111111111111'
/** Every run starts at this moment: noon in New York, outside December's recap season. */
export const NOW = Date.UTC(2026, 5, 17, 16)
const DAY = 86_400_000

/** What each account state holds. */
export const ACCOUNTS = {
  guest: { tried: 3, wishlist: 1, pro: false, scansUsed: 0 },
  free: { tried: FREE_WINE_LIMIT, wishlist: FREE_WISHLIST_LIMIT, pro: false, scansUsed: FREE_AI_SCANS },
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
]

const uuid = (kind, n) => `${String(kind).repeat(8)}-0000-4000-8000-${String(n).padStart(12, '0')}`

function wineRow(n, status) {
  const [name, winery, vintage, type, varietal, region, price, score] = WINES[n % WINES.length]
  const round = Math.floor(n / WINES.length)
  const tried = status === 'tried'
  const rating = tried && score ? Math.max(1, score - round * 0.5) : 0
  return {
    id: uuid(tried ? 2 : 3, n + 1), user_id: USER_ID, name, winery, vintage: vintage && vintage - round, type, varietal, region,
    price, glass_price: null, bottle_price: price, rating, rating_enjoyment: rating, rating_value: null, rating_buy_again: null, rating_scale: 10,
    notes: tried && n === 0 ? 'Rose, tar and dried cherry. Needs an hour open.' : '', tasting_tags: [], with_friend_ids: [], compared_with_ids: [],
    purchased_at: '', tried_on: tried ? new Date(NOW - (n * 6 + 2) * DAY).toISOString().slice(0, 10) : null, pours: [], photo_urls: [],
    taste: {}, taste_source: 'typical', status, added_at: NOW - (n * 6 + 2) * DAY - (tried ? 0 : DAY),
  }
}

/** Tables the app reads that start empty here. Writes to them succeed. */
const EMPTY_TABLES = new Set([
  'activity_events', 'activity_milestone_reactions', 'activity_reactions', 'friendships', 'notifications', 'pro_trials',
  'top_list_shares', 'user_badge_tiers', 'user_blocks', 'user_journey_completions', 'user_reports', 'wine_shares',
])

const RPC = {
  attach_referral_code: null, claim_signup_event: false, find_profile_by_email: [], list_my_blocks: [],
  register_my_device: null, retry_referral_qualification: null, tagged_friend_names: [],
}

/** Edge functions with nothing to show. Scans have no default: pass the wines you want in `routes`. */
const FUNCTIONS = new Set(['log-scan-correction', 'register-push-token'])

const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')

/**
 * `handle({ method, url, headers, body })` answers one request with
 * `{ status, headers, body }`. `null` drops it like a lost connection;
 * `undefined` means nothing here knows it. `routes` answers come first: the key
 * is a path with an optional method (`'POST /functions/v1/scan-menu'`), or a
 * full URL for another host; the value is the JSON to return, or a function of
 * the request that returns `{ status, headers, body }` or null.
 */
export function createBackend({ account, routes = {} }) {
  const state = ACCOUNTS[account]
  const guest = account === 'guest'
  const wines = new Map()
  for (let n = 0; n < state.tried; n++) wines.set(uuid(2, n + 1), wineRow(n, 'tried'))
  // Different bottles from the newest tried ones.
  for (let n = 0; n < state.wishlist; n++) wines.set(uuid(3, n + 6), wineRow(n + 5, 'wishlist'))

  const email = guest ? '' : 'harness@example.com'
  const user = {
    id: USER_ID, aud: 'authenticated', role: 'authenticated', email, is_anonymous: guest,
    app_metadata: guest ? {} : { provider: 'email', providers: ['email'] }, user_metadata: {}, identities: [], created_at: '2026-01-05T15:00:00Z',
  }
  const profile = {
    id: USER_ID, display_name: guest ? 'Guest' : 'Harper Ness', email, avatar_url: null, is_pro: state.pro, pro_until: null, bonus_pro_days: 0,
    // Answered, so the ranking question doesn't cover every screen.
    ranking_preference: 'balanced', referral_code: 'HARNESS1', referral_status: null, qualified_referral_count: 0, bonus_menu_scans: 0,
  }
  const b64 = (value) => Buffer.from(JSON.stringify(value)).toString('base64url')
  const exp = NOW / 1000 + 86_400
  const session = () => ({
    access_token: `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: USER_ID, exp, role: 'authenticated', is_anonymous: guest })}.sig`,
    refresh_token: 'harness', token_type: 'bearer', expires_in: 86_400, expires_at: exp, user,
  })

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
      if (method === 'GET') return rows(request, filter('id') === `eq.${USER_ID}` ? [profile] : [])
      if (method === 'PATCH') return rows(request, [Object.assign(profile, body)])
    }
    if (name === 'wines') {
      if (method === 'GET') {
        const mine = filter('user_id') === `eq.${USER_ID}`
        return rows(request, mine ? [...wines.values()].sort((a, b) => b.added_at - a.added_at) : [])
      }
      if (method === 'POST') {
        for (const row of [body].flat()) wines.set(row.id, { ...wines.get(row.id), ...row })
        return reply('', 201)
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
    if (url.origin !== BACKEND) return undefined
    const [, area, , ...rest] = url.pathname.split('/')
    const path = rest.join('/')
    if (area === 'auth') {
      if (method === 'GET' && path === 'settings') return reply({ external: {} })
      if (method === 'GET' && path === 'user') return reply(user)
      if (method === 'PUT' && path === 'user') return reply(Object.assign(user, { user_metadata: { ...user.user_metadata, ...body?.data } }))
      if (method === 'POST' && path === 'token') return reply(session())
      if (method === 'POST' && path === 'logout') return reply('', 204)
    }
    if (area === 'rest' && rest[0] === 'rpc') return Object.hasOwn(RPC, rest[1]) ? reply(RPC[rest[1]]) : undefined
    if (area === 'rest') return table(path, request)
    if (area === 'functions' && FUNCTIONS.has(path)) return reply({})
    if (area === 'storage' && rest[0] === 'object') {
      if (method === 'GET' && rest[1] === 'public') return reply(PIXEL, 200, { 'content-type': 'image/png' })
      if (method === 'POST' && rest[1] === 'list') return reply([])
      if (method === 'POST' || method === 'PUT') return reply({ Id: uuid(4, 1), Key: rest.slice(1).join('/') })
      if (method === 'DELETE') return reply([])
    }
    return undefined
  }

  return {
    session,
    handle({ method, url: rawUrl, headers = {}, body = null }) {
      const url = new URL(rawUrl)
      const request = { method, url, headers, body }
      const place = url.origin === BACKEND ? url.pathname : url.origin + url.pathname
      for (const key of [`${method} ${place}`, place]) {
        if (!Object.hasOwn(routes, key)) continue
        const route = routes[key]
        return typeof route === 'function' ? route(request) : reply(route)
      }
      return answer(request)
    },
  }
}
