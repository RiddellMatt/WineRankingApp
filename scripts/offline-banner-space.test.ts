import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { OFFLINE_BANNER_GAP_PX, offlineBannerSpacePx } from '../src/lib/offlineBannerSpace'

const css = readFileSync(new URL('../src/index.css', import.meta.url), 'utf8')
const host = readFileSync(new URL('../src/components/FeedbackHost.tsx', import.meta.url), 'utf8')

test('room covers what the banner hides below the end of the scroll area, plus a gap', () => {
  // iOS system tab bar: the scroll area keeps 8px padding, but the banner
  // floats over its last 135px.
  assert.equal(offlineBannerSpacePx({ bannerTop: 524, bannerHeight: 53, scrollAreaInnerBottom: 659 }), 135 + OFFLINE_BANNER_GAP_PX)
  assert.equal(offlineBannerSpacePx({ bannerTop: 524.4, bannerHeight: 53, scrollAreaInnerBottom: 659 }), 135 + OFFLINE_BANNER_GAP_PX)
})

test('a shell whose padding already clears the banner only gets the gap', () => {
  assert.equal(offlineBannerSpacePx({ bannerTop: 524, bannerHeight: 53, scrollAreaInnerBottom: 500 }), 0)
  assert.equal(offlineBannerSpacePx({ bannerTop: 524, bannerHeight: 53, scrollAreaInnerBottom: 520 }), 8)
})

test('when the page itself scrolls, the room is the banner height plus a gap', () => {
  assert.equal(offlineBannerSpacePx({ bannerTop: 600, bannerHeight: 36, scrollAreaInnerBottom: null }), 36 + OFFLINE_BANNER_GAP_PX)
  assert.equal(offlineBannerSpacePx({ bannerTop: 600, bannerHeight: 53.2, scrollAreaInnerBottom: null }), 54 + OFFLINE_BANNER_GAP_PX)
})

test('no room is kept for a banner that has no height', () => {
  assert.equal(offlineBannerSpacePx({ bannerTop: 0, bannerHeight: 0, scrollAreaInnerBottom: 659 }), 0)
  assert.equal(offlineBannerSpacePx({ bannerTop: 0, bannerHeight: Number.NaN, scrollAreaInnerBottom: null }), 0)
})

test('scroll areas end with room for the banner only while offline', () => {
  const rule = css.match(/html\.is-offline \.content::after\s*\{([^}]*)\}/)
  assert.ok(rule, 'html.is-offline .content::after rule is missing')
  assert.match(rule[1], /height:\s*var\(--offline-banner-space/)
})

test('the banner keeps role="status" and its text, and toasts stack above it', () => {
  assert.match(host, /className="offline-banner" role="status"/)
  assert.match(host, /You're offline\. Some things won't load or save until you reconnect\./)
  const offset = css.match(/\.offline-banner \+ \.toast-region\s*\{([^}]*)\}/)
  assert.ok(offset, 'toast offset rule is missing')
  // Toasts clear the measured banner; the fallback keeps the old 3.6rem offset.
  assert.match(offset[1], /0\.5rem \+ var\(--offline-banner-height, 2\.6rem\) \+ 0\.5rem/)
})

test('the offline class and height are cleared when the connection returns', () => {
  assert.match(host, /root\.classList\.add\('is-offline'\)/)
  assert.match(host, /root\.classList\.remove\('is-offline'\)/)
  assert.match(host, /root\.style\.removeProperty\('--offline-banner-space'\)/)
  assert.match(host, /root\.style\.removeProperty\('--offline-banner-height'\)/)
})
