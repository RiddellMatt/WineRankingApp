import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import vm from 'node:vm'
import {
  APP_ID,
  APP_STORE_LISTING_URL,
  APP_STORE_LIVE,
  APP_STORE_URL,
  PLAY_STORE_LISTING_URL,
  PLAY_STORE_LIVE,
  PLAY_STORE_URL,
} from '../src/brand.ts'
import { renderTopListHtml } from '../supabase/functions/_shared/topListHtml.ts'
import { renderWineShareHtml } from '../supabase/functions/_shared/wineShareHtml.ts'

// Issue #322: both store links are in the code, ready to switch on, and no page
// shows a store button until that store's listing is live.

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

const IPHONE_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1'
const ANDROID_UA =
  'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36'
const DESKTOP_UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'

const STORE_PAGES = [
  'site/index.html',
  'public/share.html',
  'public/wine-journal.html',
  'public/restaurant-wine-list.html',
  'public/cellar-tracker.html',
]

function bodyAttrs(html: string): Record<string, string> {
  const body = html.match(/<body\b([^>]*)>/)
  assert.ok(body, 'page has a body tag')
  const attrs: Record<string, string> = {}
  for (const m of body[1].matchAll(/\s([a-z-]+)="([^"]*)"/g)) {
    attrs[m[1]] = m[2].replace(/&amp;/g, '&')
  }
  return attrs
}

/** Runs the page's own scripts (store-routing.js, then landing.js) against a tiny DOM. */
function runPage(html: string, body: Record<string, string>, userAgent: string) {
  const ids = ['open-web', 'open-app', 'open-app-store', 'open-play-store', 'store-soon']
  const elements = new Map<string, { hidden: boolean; href: string; text: string }>()
  for (const id of ids) {
    const tag = html.match(new RegExp(`<[a-z]+[^>]*\\bid="${id}"[^>]*>`))
    if (tag) elements.set(id, { hidden: /\shidden[\s>]/.test(tag[0]), href: '', text: '' })
  }
  const document = {
    body: {
      getAttribute: (name: string) => (name in body ? body[name] : null),
    },
    getElementById(id: string) {
      const el = elements.get(id)
      if (!el) return null
      return {
        get hidden() {
          return el.hidden
        },
        set hidden(value: boolean) {
          el.hidden = value
        },
        set textContent(value: string) {
          el.text = value
        },
        setAttribute(name: string, value: string) {
          if (name === 'href') el.href = value
        },
      }
    },
  }
  const context = {
    document,
    navigator: { userAgent, maxTouchPoints: 0 },
    location: { search: '', hash: '', href: 'https://decantiwine.com/', pathname: '/' },
    history: { replaceState() {} },
    URL,
    URLSearchParams,
    encodeURIComponent,
  }
  vm.runInNewContext(read('public/store-routing.js'), context)
  vm.runInNewContext(read('public/landing.js'), context)
  return Object.fromEntries(elements)
}

test('brand carries both listing URLs, ready to switch on', () => {
  const appleId = read('codemagic.yaml').match(/APP_STORE_APPLE_ID:\s*(\d+)/)?.[1]
  assert.ok(appleId, 'codemagic.yaml has the App Store Apple ID')
  assert.equal(APP_STORE_LISTING_URL, `https://apps.apple.com/app/id${appleId}`)
  assert.equal(PLAY_STORE_LISTING_URL, `https://play.google.com/store/apps/details?id=${APP_ID}`)
})

test('brand publishes a store URL only when its switch is on', () => {
  assert.equal(APP_STORE_URL, APP_STORE_LIVE ? APP_STORE_LISTING_URL : '')
  assert.equal(PLAY_STORE_URL, PLAY_STORE_LIVE ? PLAY_STORE_LISTING_URL : '')
})

test('site pages carry both listing URLs and publish only the live ones', () => {
  for (const page of STORE_PAGES) {
    const attrs = bodyAttrs(read(page))
    assert.equal(attrs['data-app-store-listing'], APP_STORE_LISTING_URL, page)
    assert.equal(attrs['data-play-store-listing'], PLAY_STORE_LISTING_URL, page)
    assert.equal(attrs['data-app-store'], APP_STORE_URL, page)
    assert.equal(attrs['data-play-store'], PLAY_STORE_URL, page)
  }
})

test('the server-rendered share pages publish only live store URLs', () => {
  const wine = bodyAttrs(renderWineShareHtml({ wineName: 'Barolo', scoreLabel: '9/10' }))
  assert.equal(wine['data-app-store'], APP_STORE_URL)
  assert.equal(wine['data-play-store'], PLAY_STORE_URL)
  const topList = renderTopListHtml({ title: 'Top 10', items: [] })
  const top = bodyAttrs(topList)
  assert.equal(top['data-app-store'], APP_STORE_URL)
  assert.equal(top['data-play-store'], PLAY_STORE_URL)
})

test('before launch, no page shows a store button and each says "coming soon"', () => {
  const notLive = (page: string) => {
    const attrs = bodyAttrs(read(page))
    return { ...attrs, 'data-app-store': '', 'data-play-store': '' }
  }
  for (const page of STORE_PAGES) {
    const html = read(page)
    for (const ua of [IPHONE_UA, ANDROID_UA, DESKTOP_UA]) {
      const shown = runPage(html, notLive(page), ua)
      assert.equal(shown['open-app-store'].hidden, true, `${page} App Store`)
      assert.equal(shown['open-play-store'].hidden, true, `${page} Google Play`)
      assert.equal(shown['store-soon'].hidden, false, `${page} coming soon`)
      assert.equal(shown['store-soon'].text, 'Coming soon to iPhone and Android.', page)
    }
  }
})

test('once a listing is switched on, the matching phone sees its button and no "coming soon"', () => {
  for (const page of STORE_PAGES) {
    const html = read(page)
    const attrs = bodyAttrs(html)
    const appStoreOnly = {
      ...attrs,
      'data-app-store': attrs['data-app-store-listing'],
      'data-play-store': '',
    }
    const iphone = runPage(html, appStoreOnly, IPHONE_UA)
    assert.equal(iphone['open-app-store'].hidden, false, page)
    assert.equal(iphone['open-app-store'].href, APP_STORE_LISTING_URL, page)
    assert.equal(iphone['store-soon'].hidden, true, page)
    // iPhone live, Play not yet: Android visitors still see "coming soon", not a dead link.
    const android = runPage(html, appStoreOnly, ANDROID_UA)
    assert.equal(android['open-play-store'].hidden, true, page)
    assert.equal(android['open-app-store'].hidden, true, page)
    assert.equal(android['store-soon'].hidden, false, page)
    assert.equal(android['store-soon'].text, 'Coming soon to Android.', page)
    // Desktop sees the App Store button and is told what is still missing.
    const desktop = runPage(html, appStoreOnly, DESKTOP_UA)
    assert.equal(desktop['open-app-store'].hidden, false, page)
    assert.equal(desktop['store-soon'].hidden, false, page)
    assert.equal(desktop['store-soon'].text, 'Coming soon to Android.', page)

    // Play live, App Store not yet: the reverse.
    const playOnly = { ...attrs, 'data-app-store': '', 'data-play-store': attrs['data-play-store-listing'] }
    const iphonePlayOnly = runPage(html, playOnly, IPHONE_UA)
    assert.equal(iphonePlayOnly['store-soon'].hidden, false, page)
    assert.equal(iphonePlayOnly['store-soon'].text, 'Coming soon to iPhone.', page)
    assert.equal(runPage(html, playOnly, ANDROID_UA)['store-soon'].hidden, true, page)
    assert.equal(runPage(html, playOnly, DESKTOP_UA)['store-soon'].text, 'Coming soon to iPhone.', page)

    const both = {
      ...attrs,
      'data-app-store': attrs['data-app-store-listing'],
      'data-play-store': attrs['data-play-store-listing'],
    }
    const androidLive = runPage(html, both, ANDROID_UA)
    assert.equal(androidLive['open-play-store'].hidden, false, page)
    assert.equal(androidLive['open-play-store'].href, PLAY_STORE_LISTING_URL, page)
    assert.equal(androidLive['store-soon'].hidden, true, page)
    assert.equal(runPage(html, both, DESKTOP_UA)['store-soon'].hidden, true, page)
  }
})

test('the server-rendered share pages carry the same "coming soon" note', () => {
  const pages = [
    renderWineShareHtml({ wineName: 'Barolo', scoreLabel: '9/10' }),
    renderTopListHtml({ title: 'Top 10', items: [] }),
  ]
  for (const html of pages) {
    assert.match(html, /<p class="soon" id="store-soon">Coming soon to iPhone and Android\.<\/p>/)
    const attrs = bodyAttrs(html)
    const appStoreOnly = { ...attrs, 'data-app-store': APP_STORE_LISTING_URL, 'data-play-store': '' }
    assert.equal(runPage(html, appStoreOnly, ANDROID_UA)['store-soon'].text, 'Coming soon to Android.')
    assert.equal(runPage(html, appStoreOnly, IPHONE_UA)['store-soon'].hidden, true)
  }
})

test('the Smart App Banner waits for the App Store switch too', () => {
  // vite.config.ts builds the banner from APP_STORE_URL, which stays empty until live.
  assert.match(read('vite.config.ts'), /APP_STORE_URL\.match\(/)
  if (!APP_STORE_LIVE) assert.equal(APP_STORE_URL.match(/\/id(\d+)/), null)
})
