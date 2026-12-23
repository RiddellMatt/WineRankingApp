/**
 * What the public share links answer (#516). Supabase serves HTML from its own domain
 * as plain text, so these functions send visitors to pages on decantiwine.com instead:
 * wine-share to public/share.html, top-list to public/top.html, which loads the list
 * from top-list as JSON. The links the app sends stay the function URLs.
 *
 * `load` resolves null when there is no such share, and throws when it can't tell, so a
 * server failure never reads as "no longer available".
 */

/** SITE_URL in src/brand.ts. Repeated so a deploy needs only supabase/functions. */
export const SHARE_SITE = 'https://decantiwine.com'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

/** Longest name or winery put in an address. Nobody's wine is this long; the column has no limit. */
const MAX_TEXT = 300

const FOUND_CACHE = 'public, max-age=300'

type Load = (id: string) => Promise<Record<string, unknown> | null>

function redirect(page: string, params: Record<string, unknown>, cache: string): Response {
  const url = new URL(page, SHARE_SITE)
  for (const [name, value] of Object.entries(params)) {
    const text = [...String(value ?? '').trim()].slice(0, MAX_TEXT).join('')
    if (text) url.searchParams.set(name, text)
  }
  return new Response(null, { status: 302, headers: { Location: url.toString(), 'Cache-Control': cache } })
}

const notAllowed = (req: Request) =>
  req.method === 'GET' || req.method === 'HEAD' ? null : new Response('Method not allowed', { status: 405 })

/** GET /functions/v1/wine-share?id=<uuid> */
export async function wineShareResponse(req: Request, load: Load): Promise<Response> {
  const refused = notAllowed(req)
  if (refused) return refused
  const id = new URL(req.url).searchParams.get('id') ?? ''
  const gone = () => redirect('/share.html', { state: 'gone' }, 'no-store')
  if (!UUID_RE.test(id)) return gone()
  try {
    const share = await load(id)
    if (!share) return gone()
    return redirect(
      '/share.html',
      {
        ref: share.referral_code,
        wine: share.wine_name,
        winery: share.winery,
        vintage: share.vintage,
        score: share.score_label,
        // The path in the share-cards bucket. The page checks it and adds the address.
        card: share.image_path,
      },
      FOUND_CACHE,
    )
  } catch (err) {
    console.error('wine-share failed', err)
    // The id lets the page's "Try again" open this link again.
    return redirect('/share.html', { state: 'error', id }, 'no-store')
  }
}

export interface TopListItem {
  rank: number
  name: string
  winery: string
  vintage: string
  type: string
  score: string
}

/** Keep only the fields the page shows, as short strings. Stored JSON is never trusted as-is. */
export function cleanTopListItems(raw: unknown): TopListItem[] {
  if (!Array.isArray(raw)) return []
  const text = (value: unknown, max: number) => (typeof value === 'string' ? value.trim().slice(0, max) : '')
  return raw.slice(0, 10).flatMap((row, index) => {
    if (!row || typeof row !== 'object') return []
    const o = row as Record<string, unknown>
    const name = text(o.name, 120)
    const score = text(o.score, 16)
    if (!name || !score) return []
    return [
      {
        rank: index + 1,
        name,
        winery: text(o.winery, 120),
        vintage: text(o.vintage, 8),
        type: text(o.type, 16),
        score,
      },
    ]
  })
}

function json(req: Request, body: unknown, status: number): Response {
  return new Response(req.method === 'HEAD' ? null : JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': status === 200 ? FOUND_CACHE : 'no-store',
      'Access-Control-Allow-Origin': SHARE_SITE,
    },
  })
}

/** GET /functions/v1/top-list?id=<uuid>, and the same with &format=json for the page. */
export async function topListResponse(req: Request, load: Load): Promise<Response> {
  const refused = notAllowed(req)
  if (refused) return refused
  const params = new URL(req.url).searchParams
  const id = params.get('id') ?? ''
  const asJson = params.get('format') === 'json'
  // With no id the page says the list is no longer available.
  const gone = () => (asJson ? json(req, { error: 'not_found' }, 404) : redirect('/top.html', {}, 'no-store'))
  if (!UUID_RE.test(id)) return gone()
  try {
    const share = await load(id)
    const items = cleanTopListItems(share?.items)
    if (!share || !items.length) return gone()
    if (!asJson) return redirect('/top.html', { id, ref: share.referral_code }, FOUND_CACHE)
    return json(
      req,
      {
        title: String(share.title ?? '').trim(),
        items,
        referralCode: share.referral_code ? String(share.referral_code) : null,
      },
      200,
    )
  } catch (err) {
    console.error('top-list failed', err)
    // The page asks for the list itself, and says it couldn't load if that fails too.
    return asJson ? json(req, { error: 'unavailable' }, 503) : redirect('/top.html', { id }, 'no-store')
  }
}
