import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { OFFLINE_BANNER_GAP_PX, isOfflineSpaceMeasurable, offlineBannerSpacePx } from '../src/lib/offlineBannerSpace'

const css = readFileSync(new URL('../src/index.css', import.meta.url), 'utf8')
const host = readFileSync(new URL('../src/components/FeedbackHost.tsx', import.meta.url), 'utf8')

test('room covers what the banner hides below the end of the scroll area, plus a gap', () => {
  // iOS system tab bar: the scroll area keeps 8px padding, but the banner
  // floats over its last 135px.
  assert.equal(offlineBannerSpacePx({ bannerTop: 524, bannerHeight: 53, scrollAreaInnerBottom: 659 }), 135 + OFFLINE_BANNER_GAP_PX)
  assert.equal(offlineBannerSpacePx({ bannerTop: 524.4, bannerHeight: 53, scrollAreaInnerBottom: 659 }), 135 + OFFLINE_BANNER_GAP_PX)
})

test('a shell whose padding already clears the banner needs no room, or just the gap when it nearly does', () => {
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
  assert.match(host, /You're offline\. Some things won't load until you reconnect\./)
  // Changes made offline are saved on the phone, so it must not say they won't be (#452).
  assert.doesNotMatch(host, /won't load or save/)
  const offset = css.match(/\.offline-banner \+ \.toast-region\s*\{([^}]*)\}/)
  assert.ok(offset, 'toast offset rule is missing')
  // Toasts clear the measured banner; the resting place already ends in a gap.
  assert.match(css, /--toast-rest: calc\([^;]* \+ 0\.5rem\);/)
  assert.match(offset[1], /var\(--toast-rest\)[^;]* \+ var\(--offline-banner-height, 2\.6rem\) \+ 0\.5rem/)
})

test('the offline class and height are cleared when the connection returns', () => {
  assert.match(host, /root\.classList\.add\('is-offline'\)/)
  assert.match(host, /root\.classList\.remove\('is-offline'\)/)
  assert.match(host, /root\.style\.removeProperty\('--offline-banner-space'\)/)
  assert.match(host, /root\.style\.removeProperty\('--offline-banner-height'\)/)
})

const classes = (names: string[]) => ({ contains: (name: string) => names.includes(name) })

test('nothing is measured while a sheet scroll-locks the scroll area', () => {
  assert.equal(isOfflineSpaceMeasurable(classes(['native-app', 'native-ios-tab-bar'])), true)
  assert.equal(isOfflineSpaceMeasurable(classes(['native-app', 'app-scroll-locked'])), false)
  // The class is the one lockAppScroll sets.
  assert.match(readFileSync(new URL('../src/lib/lockAppScroll.ts', import.meta.url), 'utf8'), /'app-scroll-locked'/)
})

test('the measurement re-runs when .content appears and when root classes change, and stops when back online', () => {
  assert.match(host, /new MutationObserver\(/)
  assert.match(host, /observe\(root, \{ attributes: true, attributeFilter: \['class'\] \}\)/)
  assert.match(host, /observe\(document\.body, \{ childList: true, subtree: true \}\)/)
  assert.match(host, /classObserver\.disconnect\(\)/)
  assert.match(host, /treeObserver\.disconnect\(\)/)
  assert.match(host, /isOfflineSpaceMeasurable\(root\.classList\)/)
})

test('nothing is measured while the guide shows, with the banner at the top of the screen (#412)', () => {
  assert.equal(isOfflineSpaceMeasurable(classes(['native-app', 'user-guide-open'])), false)
  // The class is the one App.tsx toggles.
  assert.match(readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8'), /toggle\('user-guide-open', guideOpen\)/)
})

/** Every rule after the #412 heading, as [selector, body]. */
function offlineWelcomeAndGuideRules(): [string, string][] {
  const start = css.indexOf('/* Offline on the welcome screen (#412).')
  const end = css.indexOf('@keyframes toast-in', start)
  assert.ok(start > 0 && end > start, 'the #412 block is missing')
  const block = css.slice(start, end).replace(/\/\*[\s\S]*?\*\//g, '')
  return [...block.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => [m[1].trim(), m[2]])
}

test('the welcome and guide rules apply only while offline, so online stays as it was (#412)', () => {
  const rules = offlineWelcomeAndGuideRules()
  assert.ok(rules.length > 10)
  for (const [selector] of rules) assert.match(selector, /^html\.is-offline/, selector)
  // Or after a connection message showed while offline (#428); nothing else sets that class.
  for (const [selector] of rules) {
    for (const also of selector.split(/,\n/).slice(1)) assert.match(also, /^html\.holds-offline-room \.auth-choices/, also)
  }
  const room = readFileSync(new URL('../src/lib/offlineRoom.ts', import.meta.url), 'utf8')
  assert.match(room, /if \(!root\.classList\.contains\('is-offline'\)/)
})

test('the welcome screen ends above the banner, and the save-account sheet is left alone (#412)', () => {
  const rules = new Map(offlineWelcomeAndGuideRules())
  assert.match(rules.get('html.is-offline .auth-welcome') ?? '', /--offline-room:[^;]*var\(--offline-banner-height/)
  assert.match(rules.get('html.is-offline .auth-welcome') ?? '', /padding-bottom: calc\(var\(--offline-room\)/)
  const auth = readFileSync(new URL('../src/components/AuthScreen.tsx', import.meta.url), 'utf8')
  assert.match(auth, /save \? ` auth-save\$\{saveSheet\.closingClass\}` : ' auth-welcome'/)
  assert.match(auth, /phone && !showEmail && !save \? ' auth-choices' : ''/)
})

test('with the guide open the banner is at the top, and toasts sit under it (#412)', () => {
  const rules = new Map(offlineWelcomeAndGuideRules())
  const banner = rules.get('html.is-offline.user-guide-open .offline-banner') ?? ''
  assert.match(banner, /top:[^;]*var\(--safe-top\)/)
  assert.match(banner, /bottom: auto/)
  assert.match(rules.get('html.is-offline.user-guide-open .offline-banner + .toast-region') ?? '', /top:[^;]*var\(--offline-banner-height/)
})
