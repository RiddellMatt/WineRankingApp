import assert from 'node:assert/strict'
import { execFileSync, execSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createServer, type Server, type ServerResponse } from 'node:http'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { extname, join } from 'node:path'
import test, { after, before } from 'node:test'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'

// Issue #515: the website's pages, opened in Chromium. Needs Playwright installed
// globally, as docs/RENDER_HARNESS.md does; without it these tests are skipped, which is
// what happens on the deploy's runner. Run them before a pull request that touches a page.

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const PAGES = [
  '', '404.html', 'share.html', 'top.html', 'support.html', 'privacy.html', 'terms.html', 'delete-account.html',
  'wine-journal.html', 'restaurant-wine-list.html', 'cellar-tracker.html', 'reset-password.html', 'login-callback.html',
]
const LONG = 'W'.repeat(60)
const AGENTS = {
  iPhone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
  Android: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36',
  desktop: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36',
}
const TYPES: Record<string, string> = {
  '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.png': 'image/png', '.webp': 'image/webp', '.ico': 'image/x-icon', '.woff2': 'font/woff2',
}

// Playwright isn't in package.json, so only what is used here is typed.
interface Page {
  goto(url: string, options?: object): Promise<unknown>
  evaluate<T>(run: () => T): Promise<T>
  waitForTimeout(ms: number): Promise<void>
  waitForFunction(run: () => unknown): Promise<unknown>
  addInitScript(script: string): Promise<void>
  route(url: string, run: (route: Route) => unknown): Promise<void>
  click(selector: string): Promise<void>
  focus(selector: string): Promise<void>
  on(event: 'request', run: (request: { url(): string }) => void): void
  emulateMedia(options: { media: 'print' }): Promise<void>
  pdf(options?: object): Promise<Buffer>
  close(): Promise<void>
}
interface Route {
  request(): { url(): string }
  fulfill(answer: object): Promise<void>
  abort(): Promise<void>
}
interface Browser {
  newPage(options?: object): Promise<Page>
  close(): Promise<void>
}

/** Playwright's Chromium with this default text size, or null where it isn't installed. */
async function launch(textSize = 16): Promise<Browser | null> {
  const require = createRequire(import.meta.url)
  for (const find of [() => 'playwright', () => join(execSync('npm root -g').toString().trim(), 'playwright')]) {
    let chromium
    try {
      ;({ chromium } = require(find()))
    } catch {
      continue
    }
    if (!existsSync(chromium.executablePath())) return null
    return chromium.launch({ args: ['--no-proxy-server', `--blink-settings=defaultFontSize=${textSize}`] })
  }
  return null
}

/** A new page that can run this file's functions: tsx wraps the named ones in a helper the page doesn't have. */
async function open(chromium: Browser, options: object): Promise<Page> {
  const page = await chromium.newPage(options)
  await page.addInitScript('globalThis.__name = (value) => value')
  await page.route(`${SUPABASE}/**`, supabase)
  return page
}

const SUPABASE = 'https://wqkllahjpusemdpznxfb.supabase.co'
const CORS = { 'access-control-allow-origin': '*' }
const uuid = (digit: number) => `${digit}`.repeat(8) + `-1111-4111-8111-${`${digit}`.repeat(12)}`
/** Shared lists by id, and the one id each kind of trouble has. Nothing here reaches the real project. */
const [TEN, ONE, MARKUP, GONE, FAILS, HANGS, OFFLINE, BROKEN] = [1, 2, 3, 4, 5, 6, 7, 8].map(uuid)
const WIDE = 'W'.repeat(120)
/** Long words that real wine names have. */
const NAMED = uuid(0)
const NAMES = ['Whispering Angel', 'Champagne Brut', 'Barolo Cannubi', 'Châteauneuf-du-Pape', 'Gewürztraminer', 'Brunello di Montalcino']
const row = (rank: number, more = {}) => ({ rank, name: `Wine ${rank}`, winery: 'Giacosa', vintage: '2018', type: 'Red', score: '9.5/10', ...more })
const LISTS: Record<string, object> = {
  [NAMED]: { title: 'Matt’s top 6 wines', items: NAMES.map((name, i) => row(i + 1, { name, winery: 'Marchesi Antinori', score: '9.75/10' })), referralCode: null },
  [TEN]: { title: 'Matt’s top 10 wines', items: Array.from({ length: 10 }, (_, i) => row(i + 1, i === 4 ? { name: WIDE, winery: WIDE } : {})), referralCode: 'K7H2M9QX' },
  [ONE]: { title: 'My top 1 wines', items: [row(1, { winery: '', vintage: '', type: '' })], referralCode: null },
  [MARKUP]: { title: '<img src=x onerror=alert(1)>', items: [row(1, { name: '<b>Bold</b> & "co"' })], referralCode: null },
}
const wine = (more = {}) => ({ wine: 'Barolo', winery: 'Giacosa', vintage: '2018', score: '9/10', hasCard: true, referralCode: 'K7H2M9QX', ...more })
const NO_CARD = uuid(9)
/** Shared wines by id. The other ids have the same trouble as above. */
const WINES: Record<string, object> = {
  [ONE]: wine(),
  [TEN]: wine({ wine: WIDE, score: '9.5/10' }),
  [MARKUP]: wine({ wine: '<img src=x onerror=alert(1)>', winery: '<b>Bold</b>', vintage: '', hasCard: false, referralCode: null }),
  [NO_CARD]: wine(),
}
/** The two share pages in each of their states. */
const SHARED = [
  'share.html?state=gone', ...[TEN, ONE, GONE, FAILS].map((id) => `share.html?id=${id}`),
  ...[TEN, ONE, GONE, FAILS].map((id) => `top.html?id=${id}`),
]
/** Trouble that is over: the next answer for these ids is the list. */
const fixed = new Set<string>()

async function supabase(route: Route): Promise<void> {
  const url = new URL(route.request().url())
  const id = url.searchParams.get('id') ?? ''
  const answers = url.pathname.endsWith('/wine-share') ? WINES : LISTS
  if (answers === WINES && url.searchParams.get('format') === 'card') {
    if (id === NO_CARD) return route.fulfill({ status: 503, json: {} })
    const card = sharp({ create: { width: 1080, height: 1350, channels: 3, background: '#7a1f35' } })
    return route.fulfill({ status: 200, contentType: 'image/png', body: await card.png().toBuffer() })
  }
  if (url.searchParams.get('format') !== 'json') return route.abort()
  if (id in answers || fixed.has(url.pathname + id)) return route.fulfill({ status: 200, headers: CORS, json: answers[id] ?? answers[ONE] })
  if (id === HANGS) return
  if (id === OFFLINE) return route.abort()
  if (id === BROKEN) return route.fulfill({ status: 200, headers: CORS, json: { title: 'No items' } })
  return route.fulfill({ status: id === FAILS ? 503 : 404, headers: CORS, json: {} })
}

let browser: Browser | null = null
let server: Server
let site = ''
/** What to do with a request for site.css or a font instead of answering it. */
let trouble: ((response: ServerResponse) => void) | null = null

before(async () => {
  browser = await launch()
  server = createServer((request, response) => {
    const path = new URL(request.url ?? '/', 'http://site').pathname
    if (trouble && !path.endsWith('.html')) return trouble(response)
    const file = join(ROOT, path === '/' ? 'site/index.html' : `${path.startsWith('/home/') ? 'site' : 'public'}${path}`)
    if (!existsSync(file)) return response.writeHead(404).end()
    response.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-store' })
    response.end(readFileSync(file))
  })
  await new Promise<void>((ready) => server.listen(0, '127.0.0.1', ready))
  site = `http://127.0.0.1:${(server.address() as { port: number }).port}`
})

after(async () => {
  await browser?.close()
  server.closeAllConnections()
  server.close()
})

const SKIPPED = "Playwright isn't installed globally"

test('the hand-over pages are styled while their redirect runs', async (t) => {
  if (!browser) return t.skip(SKIPPED)
  t.after(() => { trouble = null })
  const wrong: string[] = []
  for (const name of ['reset-password', 'login-callback']) {
    for (const [device, userAgent] of Object.entries(AGENTS)) {
      for (const [state, act] of [
        ['normal', null],
        ['files hang', () => {}],
        ['files are missing', (response: ServerResponse) => void response.writeHead(404).end()],
      ] as const) {
        const where = `${name} on ${device}, ${state}`
        const page = await open(browser, { userAgent, viewport: { width: 375, height: 667 } })
        const left: { url: string; after: number }[] = []
        const started = Date.now()
        page.on('request', (request) => {
          if (!request.url().startsWith('http')) left.push({ url: request.url(), after: Date.now() - started })
        })
        trouble = act
        // The redirect is not blocked: that is the point. It ends the load, so goto may reject.
        await page.goto(`${site}/${name}.html?code=abc`, { waitUntil: 'commit' }).catch(() => {})
        await page.waitForTimeout(400)
        const redirects = !(name === 'reset-password' && device === 'desktop')
        const target = `${device === 'Android' ? 'intent' : 'com.northline.decanti'}://${name}?code=abc`
        if (redirects ? !left[0]?.url.startsWith(target) : left.length > 0) wrong.push(`${where}: left for ${left[0]?.url}`)
        if (redirects && left[0]?.after > 2000) wrong.push(`${where}: the redirect took ${left[0].after}ms`)
        const seen = await page.evaluate(() => {
          const style = (selector: string) => getComputedStyle(document.querySelector(selector) as Element)
          const link = document.querySelector('#open') as HTMLElement
          const button = link.classList.contains('btn') && link.offsetParent !== null
          return {
            page: style('html').backgroundColor,
            text: style('body').color,
            font: style('body').fontFamily.split(',')[0],
            centred: style('main').textAlign,
            brand: style('.site-brand').textDecorationLine,
            logo: getComputedStyle(document.querySelector('.site-brand') as Element, '::before').width,
            link: button ? style('#open').backgroundColor : style('#open').color,
            height: button ? Math.min(44, link.getBoundingClientRect().height) : 44,
            // The home link is only as wide as the icon and the name, not the header row.
            narrowBrand: (document.querySelector('.site-brand') as Element).getBoundingClientRect().width < 160,
          }
        })
        const expected = {
          page: 'rgb(18, 8, 12)', text: 'rgb(247, 238, 241)', font: 'Inter', centred: 'center', brand: 'none', logo: '36px', height: 44, narrowBrand: true,
          link: name === 'login-callback' ? 'rgb(244, 213, 141)' : 'rgb(196, 30, 58)',
        }
        // On a desktop the reset button is hidden, but its colours still say the style applied.
        if (name === 'reset-password' && device === 'desktop') expected.link = 'rgb(255, 255, 255)'
        try {
          assert.deepEqual(seen, expected)
        } catch {
          wrong.push(`${where}: unstyled, ${JSON.stringify(seen)}`)
        }
        await page.close()
      }
    }
  }
  assert.deepEqual(wrong, [])
})

/** Everything that sticks out of the page sideways, and headings with a word broken in two. */
const measure = () => {
  for (const details of document.querySelectorAll('details')) details.open = true
  const width = window.innerWidth
  const out = [...document.body.querySelectorAll('*')].filter((element) => {
    const box = element.getBoundingClientRect()
    return box.width > 0 && (box.right > width + 0.5 || box.left < -0.5)
  })
  const broken: string[] = []
  for (const element of document.querySelectorAll('h1, h2, h3, .site-brand, .pricing th, .pricing td, .pricing b, .pricing thead span')) {
    const text = element.firstChild as Text
    for (const word of (text?.data ?? '').matchAll(/[\p{L}\d'.]+/gu)) {
      if (word[0].length >= 30) continue
      const range = document.createRange()
      range.setStart(text, word.index)
      range.setEnd(text, word.index + word[0].length)
      if (new Set([...range.getClientRects()].map((box) => Math.round(box.top))).size > 1) broken.push(word[0])
    }
  }
  return {
    scrolls: document.documentElement.scrollWidth - width,
    out: out.slice(0, 3).map((element) => `${element.tagName.toLowerCase()}.${element.className}`),
    broken,
  }
}

for (const textSize of [16, 32]) {
  test(`no page scrolls sideways or breaks a heading's words at ${(100 * textSize) / 16}% text`, async (t) => {
    if (!browser) return t.skip(SKIPPED)
    const chromium = await launch(textSize)
    assert.ok(chromium)
    const wrong: string[] = []
    try {
      for (const width of [320, 375, 768, 1280]) {
        for (const path of [...PAGES, ...SHARED, `share.html?wine=${LONG}`, `share.html?winery=${LONG}`, `share.html?score=${LONG}`]) {
          const page = await open(chromium, { viewport: { width, height: 760 } })
          // The hand-over pages never finish loading: their redirect stops them.
          const handoff = /reset-password|login-callback/.test(path)
          await page.goto(`${site}/${path}`, { waitUntil: handoff ? 'commit' : 'load' }).catch(() => {})
          await page.waitForFunction(() => document.querySelector('main'))
          await page.evaluate(() => document.fonts.ready.then(() => null))
          if (path.startsWith('share.html')) await page.waitForFunction(() => !document.querySelector('#share-message')?.textContent?.startsWith('Loading'))
          if (path.startsWith('top.html')) await page.waitForFunction(() => document.querySelector<HTMLElement>('#list-loading')?.hidden)
          const seen = await page.evaluate(measure)
          if (seen.scrolls > 0 || seen.out.length > 0 || seen.broken.length > 0) wrong.push(`/${path.slice(0, 30)} at ${width}: ${JSON.stringify(seen)}`)
          await page.close()
        }
      }
    } finally {
      await chromium.close()
    }
    assert.deepEqual(wrong, [])
  })
}

test('a shared top 10 keeps names, years and scores whole at every text size', async (t) => {
  if (!browser) return t.skip(SKIPPED)
  const wrong: string[] = []
  for (const textSize of [16, 20, 24, 28, 32]) {
    const chromium = await launch(textSize)
    assert.ok(chromium)
    try {
      for (const width of [320, 375, 430, 1280]) {
        const page = await open(chromium, { viewport: { width, height: 760 } })
        await page.goto(`${site}/top.html?id=${NAMED}`, { waitUntil: 'load' })
        await page.waitForFunction(() => document.querySelector('#list li'))
        await page.evaluate(() => document.fonts.ready.then(() => null))
        const broken = await page.evaluate(() => {
          const split: string[] = []
          for (const element of document.querySelectorAll('.top-list b, .top-list small, .top-list-rank, .top-list-score')) {
            const text = element.firstChild as Text
            // A hyphen is a fair place to break.
            for (const word of text.data.matchAll(/[^\s-]+/g)) {
              const range = document.createRange()
              range.setStart(text, word.index)
              range.setEnd(text, word.index + word[0].length)
              if (new Set([...range.getClientRects()].map((box) => Math.round(box.top))).size > 1) split.push(word[0])
            }
          }
          return [...new Set(split)]
        })
        if (broken.length > 0) wrong.push(`${textSize}px at ${width}: ${broken.join(', ')}`)
        await page.close()
      }
    } finally {
      await chromium.close()
    }
  }
  assert.deepEqual(wrong, [])
})

test('the share pages say what they are, and without JavaScript say why they are empty', async (t) => {
  if (!browser) return t.skip(SKIPPED)
  for (const [path, noscript, title] of [
    [`share.html?id=${ONE}`, 'Turn on JavaScript to see this wine.', 'Barolo on Decanti'],
    [`top.html?id=${TEN}`, 'Turn on JavaScript to see this list.', 'Matt’s top 10 wines on Decanti'],
  ]) {
    for (const javaScriptEnabled of [true, false]) {
      const page = await open(browser, { javaScriptEnabled, viewport: { width: 375, height: 667 } })
      await page.goto(`${site}/${path}`, { waitUntil: 'load' })
      if (javaScriptEnabled) await page.waitForFunction(() => document.querySelector('#list li, #wine-score:not([hidden])'))
      const seen = await page.evaluate(() => ({ text: (document.querySelector('main') as HTMLElement).innerText, title: document.title }))
      assert.match(seen.text, /Shared from Decanti, a wine journal/)
      assert.match(seen.text, /Already have Decanti\? Open it/)
      assert.equal(seen.text.includes(noscript), !javaScriptEnabled, path)
      if (javaScriptEnabled) assert.equal(seen.title, title)
      else assert.doesNotMatch(seen.text, /Loading|Their score/)
      await page.close()
    }
  }
})

test('the header starts at the same place on every page', async (t) => {
  if (!browser) return t.skip(SKIPPED)
  for (const width of [320, 375, 768, 1280]) {
    const edges = new Set<number>()
    for (const path of PAGES) {
      const page = await open(browser, { viewport: { width, height: 760 } })
      await page.goto(`${site}/${path}`, { waitUntil: 'commit' }).catch(() => {})
      // Styled as well as there: until site.css applies, the browser's own margin shows.
      await page.waitForFunction(() => document.querySelector('.site-brand') && getComputedStyle(document.body).marginLeft === '0px')
      edges.add(await page.evaluate(() => (document.querySelector('.site-brand') as Element).getBoundingClientRect().left))
      await page.close()
    }
    assert.equal(edges.size, 1, `${width}: ${[...edges].join(', ')}`)
  }
})

test('pages print as dark text on white, with the logo', async (t) => {
  if (!browser) return t.skip(SKIPPED)
  for (const path of [...PAGES, ...SHARED]) {
    const page = await open(browser, { viewport: { width: 1280, height: 760 } })
    await page.emulateMedia({ media: 'print' })
    // The hand-over pages never finish loading: their redirect stops them.
    await page.goto(`${site}/${path}`, { waitUntil: /reset-password|login-callback/.test(path) ? 'commit' : 'load' }).catch(() => {})
    await page.waitForFunction(() => document.querySelector('main'))
    const seen = await page.evaluate(() => {
      const channel = (value: number) => (value / 255 <= 0.04045 ? value / 255 / 12.92 : ((value / 255 + 0.055) / 1.055) ** 2.4)
      const pale: string[] = []
      const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
      while (walk.nextNode()) {
        const element = walk.currentNode.parentElement as HTMLElement
        if (!walk.currentNode.textContent?.trim() || !element.getClientRects().length) continue
        const [r, g, b] = (getComputedStyle(element).color.match(/[\d.]+/g) ?? []).map(Number)
        const contrast = 1.05 / (0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b) + 0.05)
        if (contrast < 4.5) pale.push(`${element.tagName}: ${walk.currentNode.textContent.trim().slice(0, 20)}`)
      }
      const painted = [...document.querySelectorAll('html, body, body *')].filter((element) => {
        const style = getComputedStyle(element)
        return element.getClientRects().length && !element.closest('.notice[hidden]') && (style.backgroundImage !== 'none' || !/rgba\(0, 0, 0, 0\)|rgb\(255, 255, 255\)/.test(style.backgroundColor))
      })
      const logo = getComputedStyle(document.querySelector('.site-brand') as Element, '::before')
      return { pale, painted: painted.map((element) => element.className || element.tagName), logo: `${logo.width} ${logo.printColorAdjust}` }
    })
    assert.deepEqual(seen, { pale: [], painted: [], logo: '36px exact' }, `/${path}`)
    await page.close()
  }
})

/** What a visitor sees on a share page: visible text by id, the rows, the card and the links. */
const shared = () => {
  const seen = (selector: string) => {
    const element = document.querySelector<HTMLElement>(selector)
    return element?.getClientRects().length ? element.innerText.trim() : null
  }
  const card = document.querySelector<HTMLImageElement>('main img:not(.store-badge img)')
  const box = card?.getBoundingClientRect()
  return {
    title: seen('h1'),
    message: seen('#list-status') || seen('#share-message'),
    again: seen('#try-again'),
    score: seen('#wine-score') || null,
    loading: seen('#list-loading') !== null,
    rows: [...document.querySelectorAll<HTMLElement>('#list:not([hidden]) li')].map((item) => item.innerText.replace(/\s+/g, ' ').trim()),
    medals: [...document.querySelectorAll('.top-list-rank')].map((rank) => getComputedStyle(rank).backgroundColor),
    card: box ? { ratio: Math.round((100 * box.width) / box.height) / 100, above: box.bottom <= (document.querySelector('h1') as Element).getBoundingClientRect().top } : null,
    app: document.querySelector('#open-app')?.getAttribute('href'),
    web: document.querySelector('#open-web')?.getAttribute('href'),
    soon: seen('#store-soon'),
    small: [...document.querySelectorAll('main a, main button, .site-foot a, .site-brand')].filter((element) => {
      const { width, height } = element.getBoundingClientRect()
      return width > 0 && (width < 44 || height < 44)
    }).map((element) => element.textContent),
  }
}

test('a shared wine loads by id, with its card, and each kind of trouble has its own message', async (t) => {
  if (!browser) return t.skip(SKIPPED)
  const wineShare = `${SUPABASE}/functions/v1/wine-share`
  const visit = async (query: string) => {
    const page = await open(browser as Browser, { viewport: { width: 375, height: 667 } })
    const others = new Set<string>()
    page.on('request', (request) => {
      if (!request.url().startsWith(site)) others.add(request.url())
    })
    await page.goto(`${site}/share.html${query}`, { waitUntil: 'load' })
    return { page, others }
  }
  const settled = async (page: Page) => {
    await page.waitForFunction(() => !document.querySelector('#share-message')?.textContent?.startsWith('Loading'))
    // Time for the card and the invite links.
    await page.waitForTimeout(300)
    return page.evaluate(shared)
  }

  const one = await visit(`?id=${ONE}`)
  const found = await settled(one.page)
  assert.deepEqual(found.card, { ratio: 0.8, above: true })
  assert.deepEqual([...one.others], [`${wineShare}?id=${ONE}&format=json`, `${wineShare}?id=${ONE}&format=card`])
  assert.deepEqual([found.title, found.score, found.message, found.again], ['Barolo', 'Their score 9/10', null, null])
  assert.deepEqual(await one.page.evaluate(() => [document.querySelector('#wine-meta')?.textContent, document.querySelector<HTMLImageElement>('.share-card')?.alt]), [
    '2018 · Giacosa', 'Share card for Barolo: 2018, Giacosa, their score 9/10',
  ])
  // The invite wasn't in the address: it comes with the wine.
  assert.equal(found.app, 'com.northline.decanti://invite?ref=K7H2M9QX')
  assert.equal(found.web, `${site}/?ref=K7H2M9QX`)
  assert.equal(found.soon, 'Coming soon to iPhone and Android.')
  assert.deepEqual(found.small, [])
  await one.page.close()

  const noCard = await visit(`?id=${NO_CARD}`)
  const without = await settled(noCard.page)
  assert.deepEqual([without.card, without.title, without.message], [null, 'Barolo', null], 'a card that fails to load leaves nothing')
  await noCard.page.close()

  const markup = await visit(`?id=${MARKUP}`)
  const asText = await settled(markup.page)
  assert.deepEqual([asText.title, asText.card, markup.others.size], ['<img src=x onerror=alert(1)>', null, 1])
  await markup.page.close()

  // Gone, also for an address with a wine added to it.
  for (const query of ['?state=gone', '?id=', `?id=${GONE}`, `?id=${GONE}&wine=Barolo&score=9/10`]) {
    const { page } = await visit(query)
    const gone = await settled(page)
    assert.deepEqual([gone.title, gone.message, gone.again, gone.score, gone.card], ['This share is no longer available', 'Ask the person who sent it for a new link.', null, null, null], query)
    await page.close()
  }

  for (const id of [FAILS, OFFLINE, BROKEN, HANGS]) {
    const { page } = await visit(`?id=${id}`)
    if (id === HANGS) {
      const waiting = await page.evaluate(shared)
      assert.deepEqual([waiting.message, waiting.again], ['Loading the wine…', null])
    }
    // The hanging one gives up by itself after 10 seconds.
    const failed = await settled(page)
    assert.deepEqual([failed.title, failed.message, failed.again, failed.score, failed.small], ['A wine on Decanti', "Couldn't load this wine. Try again.", 'Try again', null, []], id)
    fixed.add(`/functions/v1/wine-share${id}`)
    await page.focus('#try-again')
    await page.click('#try-again')
    const back = await settled(page)
    assert.deepEqual([back.title, back.message, back.again], ['Barolo', null, null], id)
    assert.equal(await page.evaluate(() => document.activeElement?.id), 'wine-name')
    await page.close()
  }

  // A link from someone signed out has the wine in it, and asks the server for nothing, whatever else is added.
  const old = await visit(`?wine=Barolo&winery=Giacosa&vintage=2018&score=9/10&ref=K7H2M9QX&card=${uuid(9)}/${uuid(1)}.png`)
  const plain = await settled(old.page)
  assert.deepEqual([plain.title, plain.score, plain.message, plain.card, old.others.size], ['Barolo', 'Their score 9/10', null, null, 0])
  assert.equal(plain.app, 'com.northline.decanti://invite?ref=K7H2M9QX')
  await old.page.close()
})

test('a shared top 10 shows its rows, and each kind of trouble its own message', async (t) => {
  if (!browser) return t.skip(SKIPPED)
  const visit = async (query: string) => {
    const page = await open(browser as Browser, { viewport: { width: 375, height: 667 } })
    const others = new Set<string>()
    page.on('request', (request) => {
      if (!request.url().startsWith(site)) others.add(new URL(request.url()).origin)
    })
    await page.goto(`${site}/top.html${query}`, { waitUntil: 'load' })
    return { page, others }
  }
  const settled = (page: Page) => page.waitForFunction(() => document.querySelector<HTMLElement>('#list-loading')?.hidden)

  const ten = await visit(`?id=${TEN}`)
  await settled(ten.page)
  // The invite wasn't in the address: it comes with the list.
  await ten.page.waitForFunction(() => document.querySelector('#open-app')?.getAttribute('href')?.includes('ref='))
  const seen = await ten.page.evaluate(shared)
  assert.equal(seen.title, 'Matt’s top 10 wines')
  assert.equal(seen.rows.length, 10)
  assert.equal(seen.rows[0], '1 Wine 1 2018 · Giacosa · Red 9.5/10')
  assert.equal(seen.rows[4], `5 ${WIDE} 2018 · ${WIDE} · Red 9.5/10`)
  assert.deepEqual([...seen.medals.slice(0, 3), new Set(seen.medals.slice(3)).size], ['rgb(232, 176, 75)', 'rgb(185, 192, 203)', 'rgb(201, 138, 90)', 1])
  assert.equal(seen.medals[3], 'rgba(0, 0, 0, 0)')
  assert.equal(seen.app, 'com.northline.decanti://invite?ref=K7H2M9QX')
  assert.equal(seen.web, `${site}/?ref=K7H2M9QX`)
  assert.deepEqual([seen.message, seen.again, seen.small], [null, null, []])
  assert.deepEqual([...ten.others], [SUPABASE])
  await ten.page.close()

  const one = await visit(`?id=${ONE}`)
  await settled(one.page)
  assert.deepEqual((await one.page.evaluate(shared)).rows, ['1 Wine 1 9.5/10'])
  await one.page.close()

  const markup = await visit(`?id=${MARKUP}`)
  await settled(markup.page)
  const asText = await markup.page.evaluate(shared)
  assert.deepEqual([asText.title, asText.rows[0], asText.card], ['<img src=x onerror=alert(1)>', '1 <b>Bold</b> & "co" 2018 · Giacosa · Red 9.5/10', null])
  await markup.page.close()

  for (const query of ['', '?id=', `?id=${GONE}&ref=K7H2M9QX`]) {
    const { page } = await visit(query)
    await settled(page)
    const gone = await page.evaluate(shared)
    assert.deepEqual([gone.title, gone.message, gone.again, gone.rows], ['This list is no longer available', 'Ask the person who sent it for a new link.', null, []], query)
    if (query.includes('ref')) assert.equal(gone.web, `${site}/?ref=K7H2M9QX`)
    await page.close()
  }

  for (const id of [FAILS, OFFLINE, BROKEN, HANGS]) {
    const { page } = await visit(`?id=${id}&ref=K7H2M9QX`)
    if (id === HANGS) {
      const waiting = await page.evaluate(shared)
      assert.deepEqual([waiting.loading, waiting.message, waiting.again], [true, 'Loading the list…', null])
    }
    // The hanging one gives up by itself after 10 seconds.
    await settled(page)
    const failed = await page.evaluate(shared)
    assert.deepEqual([failed.message, failed.again, failed.rows, failed.small], ["Couldn't load this list. Try again.", 'Try again', [], []], id)
    assert.equal(failed.app, 'com.northline.decanti://invite?ref=K7H2M9QX')
    fixed.add(`/functions/v1/top-list${id}`)
    await page.focus('#try-again')
    await page.click('#try-again')
    await page.waitForFunction(() => document.querySelector('#list li'))
    const back = await page.evaluate(shared)
    assert.deepEqual([back.message, back.again, back.rows.length], [null, null, 1], id)
    assert.equal(await page.evaluate(() => document.activeElement?.id), 'list-title')
    await page.close()
  }
})

test('text on the home page is readable on its band, with every notice showing', async (t) => {
  if (!browser) return t.skip(SKIPPED)
  for (const width of [375, 1280]) {
    const page = await open(browser, { viewport: { width, height: 760 } })
    await page.goto(`${site}/`, { waitUntil: 'networkidle' })
    const pale = await page.evaluate(() => {
      for (const hidden of document.querySelectorAll<HTMLElement>('main [hidden]')) hidden.hidden = false
      for (const details of document.querySelectorAll('details')) details.open = true
      const channel = (value: number) => (value / 255 <= 0.04045 ? value / 255 / 12.92 : ((value / 255 + 0.055) / 1.055) ** 2.4)
      const light = (colour: string) => {
        const [r, g, b] = (colour.match(/[\d.]+/g) ?? []).map(Number)
        return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b)
      }
      return [...document.querySelectorAll<HTMLElement>('body *')].filter((element) => {
        if (!element.getClientRects().length || ![...element.childNodes].some((node) => node.nodeType === 3 && node.textContent?.trim())) return false
        let behind: Element = element
        while (getComputedStyle(behind).backgroundColor === 'rgba(0, 0, 0, 0)') behind = behind.parentElement as Element
        const back = light(getComputedStyle(behind).backgroundColor)
        const text = light(getComputedStyle(element).color)
        return (Math.max(text, back) + 0.05) / (Math.min(text, back) + 0.05) < 4.5
      }).map((element) => element.textContent)
    })
    assert.deepEqual(pale, [], `${width}`)
    await page.close()
  }
})

test('text on the share pages is readable on its background', async (t) => {
  if (!browser) return t.skip(SKIPPED)
  for (const path of SHARED) {
    const page = await open(browser, { viewport: { width: 375, height: 667 } })
    await page.goto(`${site}/${path}`, { waitUntil: 'networkidle' })
    const pale = await page.evaluate(() => {
      const channel = (value: number) => (value / 255 <= 0.04045 ? value / 255 / 12.92 : ((value / 255 + 0.055) / 1.055) ** 2.4)
      const light = (colour: string) => {
        const [r, g, b] = (colour.match(/[\d.]+/g) ?? []).map(Number)
        return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b)
      }
      return [...document.querySelectorAll<HTMLElement>('main *, footer *')].filter((element) => {
        if (!element.getClientRects().length || ![...element.childNodes].some((node) => node.nodeType === 3 && node.textContent?.trim())) return false
        let behind: Element | null = element
        while (behind && getComputedStyle(behind).backgroundColor === 'rgba(0, 0, 0, 0)') behind = behind.parentElement
        // Over the page itself, the lightest the red glow at the top can make it.
        const back = light(!behind || behind === document.documentElement ? 'rgb(57, 14, 24)' : getComputedStyle(behind).backgroundColor)
        const text = light(getComputedStyle(element).color)
        return (Math.max(text, back) + 0.05) / (Math.min(text, back) + 0.05) < 4.5
      }).map((element) => element.textContent)
    })
    assert.deepEqual(pale, [], path.slice(0, 40))
    await page.close()
  }
})

test('regenerating the share card keeps its reds', async (t) => {
  if (!browser) return t.skip(SKIPPED)
  const folder = mkdtempSync(join(tmpdir(), 'decanti-card-'))
  try {
    const card = join(folder, 'og-image.png')
    execFileSync(process.execPath, [join(ROOT, 'scripts/generate-og-image.mjs'), card])
    const { data, info } = await sharp(card).removeAlpha().raw().toBuffer({ resolveWithObject: true })
    assert.deepEqual([info.width, info.height], [1200, 630])
    // The ground, --accent in site.css.
    const at = (40 * info.width + 40) * info.channels
    const ground = [...data.subarray(at, at + 3)]
    assert.ok([0xc4, 0x1e, 0x3a].every((value, i) => Math.abs(value - ground[i]) <= 6), `the ground is rgb(${ground.join(', ')})`)
    // The app's picture loaded: its own dark ground, not the crimson.
    const app = (80 * info.width + 850) * info.channels
    assert.ok(data[app] < 60, `the app is rgb(${[...data.subarray(app, app + 3)].join(', ')})`)
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
})
