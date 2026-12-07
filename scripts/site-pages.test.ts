import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { APP_STORE_URL, PLAY_STORE_URL } from '../src/brand.ts'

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
