import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { APP_STORE_LIVE, APP_STORE_URL, PLAY_STORE_LIVE, PLAY_STORE_URL } from '../src/brand.ts'
import { LABEL_SCAN_CONFIG, MENU_SCAN_CONFIG } from '../src/config.ts'
import { FREE_AI_SCANS, GUEST_AI_SCANS } from '../supabase/functions/_shared/scanQuota.ts'

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

function bodyAttr(html: string, name: string): string {
  const body = html.match(/<body\b([^>]*)>/)
  assert.ok(body, 'page has a body tag')
  const attr = body[1].match(new RegExp(`\\s${name}="([^"]*)"`))
  assert.ok(attr, name)
  return attr[1].replace(/&amp;/g, '&')
}

const STORE_PAGES = [
  'site/index.html',
  'public/share.html',
  'public/top.html',
  'public/wine-journal.html',
  'public/restaurant-wine-list.html',
  'public/cellar-tracker.html',
]

test('site pages link to the store listings from brand', () => {
  for (const page of STORE_PAGES) {
    const html = read(page)
    assert.equal(bodyAttr(html, 'data-app-store'), APP_STORE_URL, page)
    assert.equal(bodyAttr(html, 'data-play-store'), PLAY_STORE_URL, page)
    assert.match(html, /src="\.?\/store-routing\.js"/, page)
    assert.match(html, /src="\.?\/landing\.js"/, page)
    assert.match(html, /id="store-soon"/, page)
    assert.match(html, /<!-- decanti:app-banner -->/, page)
  }
})

test('the home page says the app is in the stores only once it is', () => {
  const html = read('site/index.html')
  const live = APP_STORE_LIVE && PLAY_STORE_LIVE
  const saysLive = /is on the App Store|Download it from the App Store/.test(html)
  const saysSoon = /coming soon to the App Store/i.test(html)
  if (live) {
    assert.ok(saysLive && !saysSoon, 'both stores are live: change the "Where can I get it?" answers (page and FAQ data) from "coming soon"')
  } else {
    assert.ok(saysSoon && !saysLive, 'a store is not live yet: "Where can I get it?" must say coming soon')
  }
})

test('the website never offers the web app', () => {
  for (const page of STORE_PAGES) {
    const html = read(page)
    assert.doesNotMatch(html, />\s*Open Decanti\s*</, page)
    assert.doesNotMatch(html, /home screen|on the web/i, page)
  }
})

test('the app shell is not indexed; the landing page is', () => {
  assert.match(read('index.html'), /<meta name="robots" content="noindex"/)
  assert.doesNotMatch(read('site/index.html'), /noindex/)
  assert.match(read('site/index.html'), /<link rel="canonical" href="https:\/\/decantiwine\.com\/"/)
})

test('Google Play has a public account deletion page', () => {
  const html = read('public/delete-account.html')
  assert.match(html, /Delete account/)
  assert.match(html, /mailto:info@decantiwine\.com/)
  assert.match(read('public/sitemap.xml'), /delete-account\.html/)
})

/** The page's visible text inside <main>, on one line. */
function mainText(html: string): string {
  const main = html.match(/<main>([\s\S]*)<\/main>/)
  assert.ok(main, 'page has a main element')
  return main[1].replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim()
}

test('the support page ships, answers its questions and shows the contact address', () => {
  // Everything in public/ is copied into the website build as is.
  const html = read('public/support.html')
  assert.match(read('public/sitemap.xml'), /<loc>https:\/\/decantiwine\.com\/support\.html<\/loc>/)
  assert.match(html, /<link rel="canonical" href="https:\/\/decantiwine\.com\/support\.html"/)
  // <wbr> only says where a long address may break.
  assert.match(html.replace(/<wbr \/>/g, ''), /<a href="mailto:info@decantiwine\.com">info@decantiwine\.com<\/a>/)
  assert.deepEqual(
    [...html.matchAll(/<h2>([^<]*)<\/h2>/g)].map((m) => m[1]),
    [
      'How do I get help?',
      'How many free AI scans do I get?',
      'How do I restore a purchase?',
      'How do I cancel my subscription?',
      'How do I delete my account?',
    ],
  )
  // No price or trial length, and no script or third-party request.
  assert.doesNotMatch(mainText(html), /\$|\d+[- ]day/)
  assert.doesNotMatch(html, /<script|<img|<iframe|src=/)
})

test('every footer is the same, with the support page in it', () => {
  const footer = (page: string) => read(page).match(/<footer[\s\S]*<\/footer>/)?.[0].replace(/href="\.\//g, 'href="/')
  const home = footer('site/index.html') ?? ''
  assert.match(home, /href="\/support\.html">Support</)
  assert.match(home, /<a href="\/">© Decanti<\/a>/)
  for (const page of ALL_PAGES) assert.equal(footer(page), HANDOFF_PAGES.includes(page) ? undefined : home, page)
})

test('scan counts on the site match the real allowances', () => {
  const support = mainText(read('public/support.html'))
  const restaurant = mainText(read('public/restaurant-wine-list.html'))
  const answer = support.match(/How many free AI scans do I get\?(.*?)How do I restore/)?.[1] ?? ''

  assert.match(answer, new RegExp(`includes ${FREE_AI_SCANS} AI scans in total`))
  assert.match(answer, new RegExp(`use ${GUEST_AI_SCANS} of them before you save your account`))
  assert.match(answer, new RegExp(`${LABEL_SCAN_CONFIG.monthlyLimit} label scans`))
  assert.match(answer, new RegExp(`${MENU_SCAN_CONFIG.monthlyLimit} menu or shelf scans a month`))
  assert.match(
    restaurant,
    new RegExp(`${FREE_AI_SCANS} AI scans in total \\(${GUEST_AI_SCANS} before you save your account\\)`),
  )

  // Those are the only counts, so a second, stale one can't sit beside them.
  assert.equal(answer.match(/\d+/g)?.length, 4)
  assert.equal(restaurant.match(/\d+/g)?.length, 2)
  assert.deepEqual(support.replace(answer, '').match(/\d+/g), ['24'], 'only the 24-hour cancellation notice')
  for (const text of [answer, restaurant]) {
    assert.doesNotMatch(text, /\b(one|two|three|four|five|six|ten)\b[^.]*\bscans?\b/i)
  }
})

test('guide pages describe Pro scans and ranking truthfully', () => {
  // Free accounts have label scans, so Pro may only add "more" of them.
  assert.doesNotMatch(
    mainText(read('public/cellar-tracker.html')),
    /\b(adds?|unlocks?)\s+(?!more\b)(\w+\s+){0,2}label[- ]scan/i,
  )
  const journal = read('public/wine-journal.html')
  assert.match(mainText(journal), /ranks the list by your scores/)
  assert.doesNotMatch(journal, /buy again sit at the top|ranked journal of what you would buy again/)
})

// Issue #515: one style for the whole site.

const ALL_PAGES = [
  ...STORE_PAGES,
  'public/404.html',
  'public/support.html',
  'public/privacy.html',
  'public/terms.html',
  'public/delete-account.html',
  'public/reset-password.html',
  'public/login-callback.html',
]

/**
 * The one exception to "no styles in a page". Their script leaves for the app at once,
 * and leaving stops the page from loading: a stylesheet linked after the script never
 * applies, and one linked before it holds the redirect up. So their styles are inline.
 */
const HANDOFF_PAGES = ['public/reset-password.html', 'public/login-callback.html']

test('every page has the same header brand and, but for the hand-over pages, takes its look from site.css', () => {
  for (const page of ALL_PAGES) {
    const html = read(page)
    const handoff = HANDOFF_PAGES.includes(page)
    const sheets = [...html.matchAll(/<link rel="stylesheet" href="([^"]+)"/g)].map((m) => m[1].replace(/^\.?\//, ''))
    assert.deepEqual(sheets, handoff ? [] : ['site.css'], page)
    assert.equal(html.match(/<style/g)?.length ?? 0, handoff ? 1 : 0, page)
    assert.doesNotMatch(html, /\sstyle=/, page)
    assert.match(html, /<header class="site-bar">\s*<a class="site-brand" href="\.?\/">Decanti<\/a>/, page)
  }
})

test("site.css uses the Red theme's colours and the type scale", () => {
  const app = read('src/index.css')
  const css = read('public/site.css')
  const token = (source: string, name: string) => source.match(new RegExp(`${name}: ([^;]+);`))?.[1]
  // The first block in src/index.css with each name is the Red theme or the shared scale.
  for (const name of ['--bg', '--bg-soft', '--surface', '--border', '--text', '--text-dim', '--text-faint', '--accent', '--accent-hover', '--gold']) {
    assert.equal(token(css, name), token(app, name), name)
  }
  assert.equal(token(css, '--gold-soft'), token(app, '--brand-gold-soft'))
  for (const step of [11, 12, 13, 15, 16, 17, 20, 22, 24, 28, 34]) assert.equal(token(css, `--fs-${step}`), token(app, `--fs-${step}`))
  // The first --name in site.css is the screen's; print sets its own, below it.
  const sizes = [...css.matchAll(/font-size: ([^;]+);/g)].map((m) => m[1]).filter((size) => !/^var\(--fs-\d+\)$/.test(size))
  assert.deepEqual(sizes.sort(), ['var(--headline-hero)', 'var(--headline-poster)', 'var(--headline-section)'], "only the home page's headlines are off the scale")
  assert.doesNotMatch(css, /Georgia|(?<!sans-)serif|prefers-color-scheme/)
})

test('pages that name Apple or Android credit the trademarks once', () => {
  const credit = 'Android is a trademark of Google LLC. Apple and iPhone are trademarks of Apple Inc., registered in the U.S. and other countries. App Store is a service mark of Apple Inc.'
  for (const page of ALL_PAGES) {
    const html = read(page)
    const text = html.replace(/<(head|script)\b[\s\S]*?<\/\1>/g, '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ')
    const names = /iPhone|Android|App Store/.test(text)
    assert.equal(text.split(credit).length - 1, names ? 1 : 0, page)
  }
})

test('the hand-over pages keep their redirect, and nothing can hold it up', () => {
  for (const [page, hash] of [
    ['public/reset-password.html', '5dd0f7af55e73d7a93fd8974e8c7bd2bc89d72853c230eac07f3ed3edf85d71e'],
    ['public/login-callback.html', '3a3550ff90d70a80ea39680bfd7918d4e27a0ceaf2325fb69aa7da490a6dfd4f'],
  ]) {
    const html = read(page)
    const script = html.match(/<script>([\s\S]*?)<\/script>/)?.[1] ?? ''
    assert.equal(createHash('sha256').update(script).digest('hex'), hash, `${page}: the redirect changed. Check sign-in and password reset on both phones before updating this.`)
    assert.doesNotMatch(html, /rel="stylesheet"|@import|<script src/, `${page}: a file the redirect waits for`)
    assert.match(html, />Open Decanti<\/a>/, page)
  }
})

// scripts/site-render.test.ts opens both pages with the redirect live and looks at the result.
test("the hand-over pages' inline style is one block, with site.css's values", () => {
  const style = (page: string) => read(page).match(/<head>[\s\S]*<style>([\s\S]*?)<\/style>[\s\S]*<\/head>/)?.[1] ?? ''
  const [inline, other] = HANDOFF_PAGES.map(style)
  assert.ok(inline, 'the style is in the head, before the redirect')
  assert.equal(other, inline)
  const css = read('public/site.css')
  // The screen's colours and sizes, then print's.
  const [screen, print] = inline.split('@media print')
  const [cssScreen, cssPrint] = css.split('@media print')
  for (const [ours, theirs] of [[screen, cssScreen], [print, cssPrint]]) {
    const tokens = [...ours.matchAll(/(--[\w-]+): ([^;]+);/g)]
    assert.ok(tokens.length > 5)
    for (const [, name, value] of tokens) assert.equal(theirs.match(new RegExp(`${name}: ([^;]+);`))?.[1], value, name)
  }
  for (const [, size] of inline.matchAll(/font-size: ([^;]+);/g)) assert.match(size, /^var\(--fs-\d+\)$/)
  // The page's look and the header are the same rules, so they can't drift apart.
  const rule = (source: string, selector: string) =>
    source.match(new RegExp(`(?:^|\\n) *${selector.replace(/[.:]/g, '\\$&')} \\{([^}]*)\\}`))?.[1].split('\n').map((line) => line.trim()).filter((line) => line && !/^(\/\*|\*|.*\*\/$)/.test(line)) ?? []
  for (const selector of ['.site-brand', '.site-brand::before']) assert.deepEqual(rule(inline, selector), rule(css, selector), selector)
  for (const line of rule(css, 'body')) assert.ok(rule(inline, 'body').includes(line), `body: ${line}`)
  for (const [, url] of inline.matchAll(/url\('?([^')]+)'?\)/g)) assert.match(url, /^\.\/(fonts|icons)\//)
})
