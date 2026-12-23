import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { SITE_URL } from '../src/brand.ts'
import { SHARE_SITE, cleanTopListItems, topListResponse, wineShareResponse } from '../supabase/functions/_shared/shareLinks.ts'

// Issue #516: Supabase shows HTML from its own domain as plain text, so the two share
// functions send visitors to pages on decantiwine.com and never answer with HTML.

const ID = '11111111-1111-4111-8111-111111111111'
const CARD = `22222222-2222-4222-8222-222222222222/${ID}.png`
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')
const call = (fn: string, query: string, method = 'GET') => new Request(`https://abc.supabase.co/functions/v1/${fn}${query}`, { method })

const WINE = { wine_name: 'Barolo', winery: 'Giacosa', vintage: '2018', score_label: '9/10', image_path: CARD, referral_code: 'K7H2M9QX', user_id: 'secret-user' }
const LIST = {
  title: 'Matt’s <b>top</b> 2 wines',
  items: [
    { name: '<script>alert(1)</script>', winery: 'W"x', vintage: '2019', type: 'Red', score: '9/10', notes: 'private note' },
    { name: '', score: '8/10' },
    'nope',
    { name: 'N'.repeat(300), score: '7/10' },
  ],
  referral_code: 'K7H2M9QX',
  user_id: 'secret-user',
}

const found = (row: Record<string, unknown>) => async () => row
const missing = async () => null
const broken = async () => {
  throw new Error('database is down')
}
/** The failure is logged on purpose; keep it out of the test output. */
const quietly = async <T>(run: () => Promise<T>): Promise<T> => {
  const { error } = console
  console.error = () => {}
  try {
    return await run()
  } finally {
    console.error = error
  }
}

function target(response: Response): URL {
  assert.equal(response.status, 302)
  assert.equal(response.body, null)
  assert.doesNotMatch(response.headers.get('content-type') ?? '', /html/)
  return new URL(response.headers.get('location') ?? '')
}

test('the functions send visitors to the site in src/brand.ts', () => {
  assert.equal(`${SHARE_SITE}/`, SITE_URL)
})

test('a shared wine goes to share.html with everything the page shows', async () => {
  for (const method of ['GET', 'HEAD']) {
    const url = target(await wineShareResponse(call('wine-share', `?id=${ID}`, method), found(WINE)))
    assert.equal(url.origin + url.pathname, 'https://decantiwine.com/share.html')
    assert.deepEqual(Object.fromEntries(url.searchParams), {
      ref: 'K7H2M9QX', wine: 'Barolo', winery: 'Giacosa', vintage: '2018', score: '9/10', card: CARD,
    })
  }
})

test('wine names arrive unchanged, and empty details are left out', async () => {
  for (const name of ['Smith & Sons', '#1 Red', '100% Merlot', 'A+B=C?', `"Clos" d'Été`, '🍷 Rosé 🇫🇷', '獺祭', 'Саперави', '<b>Bold</b>', 'a\nb']) {
    const response = await wineShareResponse(call('wine-share', `?id=${ID}`), found({ ...WINE, wine_name: name, winery: name, vintage: '', referral_code: null }))
    assert.match(response.headers.get('location') ?? '', /^[\x21-\x7e]+$/)
    const { searchParams } = target(response)
    assert.equal(searchParams.get('wine'), name)
    assert.equal(searchParams.get('winery'), name)
    assert.equal(searchParams.has('vintage'), false)
    assert.equal(searchParams.has('ref'), false)
  }
  // The column has no length limit; an address does.
  const long = target(await wineShareResponse(call('wine-share', `?id=${ID}`), found({ ...WINE, wine_name: '🍷'.repeat(5000) })))
  assert.equal(long.searchParams.get('wine'), '🍷'.repeat(300))
})

test('a wine share that is gone and one that failed go to different states', async () => {
  const never = async () => assert.fail('a bad id reached the database')
  const gone = 'https://decantiwine.com/share.html?state=gone'
  for (const method of ['GET', 'HEAD']) {
    for (const query of ['', '?id=', '?id=nope', `?id=${ID}x`]) {
      assert.equal(target(await wineShareResponse(call('wine-share', query, method), never)).href, gone)
    }
    const unknown = await wineShareResponse(call('wine-share', `?id=${ID}`, method), missing)
    assert.equal(target(unknown).href, gone)
    assert.equal(unknown.headers.get('cache-control'), 'no-store')
    const failed = await quietly(() => wineShareResponse(call('wine-share', `?id=${ID}`, method), broken))
    assert.equal(target(failed).href, `https://decantiwine.com/share.html?state=error&id=${ID}`)
    assert.equal(failed.headers.get('cache-control'), 'no-store')
  }
})

test('a shared top 10 goes to top.html with its id and invite', async () => {
  for (const method of ['GET', 'HEAD']) {
    const url = target(await topListResponse(call('top-list', `?id=${ID}`, method), found(LIST)))
    assert.equal(url.href, `https://decantiwine.com/top.html?id=${ID}&ref=K7H2M9QX`)
  }
  const noInvite = await topListResponse(call('top-list', `?id=${ID}`), found({ ...LIST, referral_code: null }))
  assert.equal(target(noInvite).href, `https://decantiwine.com/top.html?id=${ID}`)
})

test('a list that is gone goes to the page without an id; a failure keeps the id, so the page tries itself', async () => {
  const gone = 'https://decantiwine.com/top.html'
  assert.equal(target(await topListResponse(call('top-list', '?id=nope'), missing)).href, gone)
  assert.equal(target(await topListResponse(call('top-list', `?id=${ID}`), missing)).href, gone)
  assert.equal(target(await topListResponse(call('top-list', `?id=${ID}`), found({ ...LIST, items: [{ name: '' }, 'nope'] }))).href, gone)
  const failed = await quietly(() => topListResponse(call('top-list', `?id=${ID}`), broken))
  assert.equal(target(failed).href, `https://decantiwine.com/top.html?id=${ID}`)
  assert.equal(failed.headers.get('cache-control'), 'no-store')
})

test('the list as JSON has only what the page shows, for decantiwine.com', async () => {
  const response = await topListResponse(call('top-list', `?id=${ID}&format=json`), found(LIST))
  assert.equal(response.status, 200)
  assert.match(response.headers.get('content-type') ?? '', /^application\/json/)
  assert.equal(response.headers.get('access-control-allow-origin'), 'https://decantiwine.com')
  assert.deepEqual(await response.json(), {
    title: LIST.title,
    items: [
      { rank: 1, name: '<script>alert(1)</script>', winery: 'W"x', vintage: '2019', type: 'Red', score: '9/10' },
      { rank: 4, name: 'N'.repeat(120), winery: '', vintage: '', type: '', score: '7/10' },
    ],
    referralCode: 'K7H2M9QX',
  })
  const head = await topListResponse(call('top-list', `?id=${ID}&format=json`, 'HEAD'), found(LIST))
  assert.equal(head.status, 200)
  assert.equal(head.body, null)
  assert.equal(cleanTopListItems(Array.from({ length: 12 }, () => ({ name: 'A', score: '9/10' }))).length, 10)
  assert.deepEqual(cleanTopListItems('nope'), [])
})

test('as JSON, an unknown list is 404 and a failure 503, and the page can tell them apart', async () => {
  const cases: [Response, number][] = [
    [await topListResponse(call('top-list', '?format=json'), missing), 404],
    [await topListResponse(call('top-list', `?id=${ID}&format=json`), missing), 404],
    [await topListResponse(call('top-list', `?id=${ID}&format=json`), found({ ...LIST, items: [] })), 404],
    [await quietly(() => topListResponse(call('top-list', `?id=${ID}&format=json`), broken)), 503],
  ]
  for (const [response, status] of cases) {
    assert.equal(response.status, status)
    assert.equal(response.headers.get('access-control-allow-origin'), 'https://decantiwine.com')
    assert.equal(response.headers.get('cache-control'), 'no-store')
  }
})

test('other methods are refused', async () => {
  assert.equal((await wineShareResponse(call('wine-share', `?id=${ID}`, 'POST'), missing)).status, 405)
  assert.equal((await topListResponse(call('top-list', `?id=${ID}`, 'POST'), missing)).status, 405)
})

test('both functions answer only through shareLinks.ts, without sign-in', () => {
  const config = read('supabase/config.toml')
  for (const name of ['wine-share', 'top-list']) {
    const source = read(`supabase/functions/${name}/index.ts`)
    assert.doesNotMatch(source, /new Response|text\/html/, name)
    assert.match(source, /if \(error\) throw error/, name)
    assert.match(config, new RegExp(`\\[functions\\.${name}\\]\\nverify_jwt = false`), name)
  }
})
