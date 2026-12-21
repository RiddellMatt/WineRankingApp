import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import {
  OFFLINE_BANNER_GAP_PX,
  OFFLINE_FOOTER_GAP_PX,
  offlineBannerLiftPx,
  solveOfflineSheet,
  type OfflineSheetLayout,
} from '../src/lib/offlineBannerSpace'

const css = readFileSync(new URL('../src/index.css', import.meta.url), 'utf8')
const host = readFileSync(new URL('../src/components/FeedbackHost.tsx', import.meta.url), 'utf8')
const sheetSpace = readFileSync(new URL('../src/lib/offlineSheetSpace.ts', import.meta.url), 'utf8')

const SCREEN = 667
/** The banner at rest at 375×667 with the iOS tab bar. */
const REST = { top: 453, bottom: 506 }

interface Sheet {
  anchor: 'bottom' | 'top' | 'middle'
  content: number
  footer?: number
  /** Space the sheet keeps clear above and below itself. */
  topGap?: number
  bottomGap?: number
}

/** A sheet as CSS lays it out: it grows with its content up to a limit, then scrolls. */
function sheet({ anchor, content, footer = 0, topGap = 100, bottomGap = 0 }: Sheet) {
  return (space: number): OfflineSheetLayout => {
    const available = SCREEN - topGap - bottomGap
    const height = Math.min(available, content + space + footer)
    const top = anchor === 'top' ? topGap : anchor === 'bottom' ? SCREEN - bottomGap - height : topGap + (available - height) / 2
    const bottom = top + height
    return { contentEnd: bottom - footer, footerTop: footer ? bottom - footer : null, sheetBottom: bottom }
  }
}

/** Solves, then checks the last line of content and the footer against the banner. */
function solved(measure: (space: number) => OfflineSheetLayout) {
  const { space, lift } = solveOfflineSheet(measure, REST)
  const layout = measure(space)
  const banner = { top: REST.top - lift, bottom: REST.bottom - lift }
  if (layout.sheetBottom > banner.top) {
    assert.ok(layout.contentEnd - space <= banner.top - OFFLINE_BANNER_GAP_PX, 'the content ends clear of the banner')
    if (layout.footerTop != null) {
      assert.ok(layout.footerTop >= banner.bottom + OFFLINE_FOOTER_GAP_PX, 'the footer is clear of the banner')
    }
  }
  return { space, lift }
}

test('a full-height sheet with a short footer keeps the banner in place and gets the room it covers', () => {
  // Footer from 547: the banner (453–506) is over the scroll area.
  assert.deepEqual(solved(sheet({ anchor: 'bottom', content: 900, footer: 120 })), {
    space: 547 - 453 + OFFLINE_BANNER_GAP_PX,
    lift: 0,
  })
})

test('the banner rises above a tall pinned footer, and the room follows it', () => {
  // Footer from 417, behind the banner.
  const { space, lift } = solved(sheet({ anchor: 'bottom', content: 900, footer: 250 }))
  assert.equal(lift, 506 + OFFLINE_FOOTER_GAP_PX - 417)
  assert.equal(space, 53 + OFFLINE_FOOTER_GAP_PX + OFFLINE_BANNER_GAP_PX)
})

test('a sheet that scrolls whole gets room up to the banner', () => {
  assert.deepEqual(solved(sheet({ anchor: 'bottom', content: 900 })), { space: 667 - 453 + OFFLINE_BANNER_GAP_PX, lift: 0 })
  assert.deepEqual(solved(sheet({ anchor: 'bottom', content: 200 })), { space: 667 - 453 + OFFLINE_BANNER_GAP_PX, lift: 0 })
})

test('a dialog that ends above the banner is left alone', () => {
  for (const anchor of ['top', 'middle'] as const) {
    assert.deepEqual(solved(sheet({ anchor, content: 200, bottomGap: 99 })), { space: 0, lift: 0 })
    assert.deepEqual(solved(sheet({ anchor, content: 150, footer: 60, bottomGap: 99 })), { space: 0, lift: 0 })
  }
})

test('dialogs that grow with the room still end up clear of the banner, footer included', () => {
  for (const anchor of ['top', 'middle', 'bottom'] as const) {
    for (const footer of [0, 60, 120, 200]) {
      for (let content = 40; content <= 900; content += 13) solved(sheet({ anchor, content, footer, bottomGap: 20 }))
    }
  }
})

test('the banner only rises for a footer it would cover', () => {
  assert.equal(offlineBannerLiftPx({ contentEnd: 400, footerTop: null, sheetBottom: 667 }, REST), 0)
  assert.equal(offlineBannerLiftPx({ contentEnd: 380, footerTop: 380, sheetBottom: 440 }, REST), 0)
  assert.equal(offlineBannerLiftPx({ contentEnd: 514, footerTop: 514, sheetBottom: 667 }, REST), 0)
  assert.equal(offlineBannerLiftPx({ contentEnd: 508, footerTop: 508, sheetBottom: 667 }, REST), 6)
})

test('every scroll area the measuring looks for gets the room in CSS, only while offline', () => {
  const rule = css.match(/html\.is-offline :is\(([^{]*)\)::after\s*\{([^}]*)\}/)
  assert.ok(rule, 'the sheet room rule is missing')
  assert.match(rule[2], /height:\s*var\(--offline-sheet-space, 0px\)/)
  const bodies = sheetSpace.match(/const BODIES = \[([^\]]*)\]/)
  assert.ok(bodies)
  for (const [, name] of bodies[1].matchAll(/'(\.[\w-]+)'/g)) {
    // The ranking dialog's ::after is its scroll fade, so its room is a margin.
    if (name === '.ranking-onboarding-body') assert.match(css, /html\.is-offline \.ranking-onboarding-body > :last-child\s*\{\s*margin-bottom: var\(--offline-sheet-space/)
    else assert.ok(rule[1].includes(name), `${name} has no room rule`)
  }
})

test('the banner and the toasts above it both rise by the lift', () => {
  assert.match(css.match(/\n\.offline-banner\s*\{([^}]*)\}/)?.[1] ?? '', /bottom:[^;]*var\(--offline-banner-lift, 0px\)/)
  assert.match(css.match(/\.offline-banner \+ \.toast-region\s*\{([^}]*)\}/)?.[1] ?? '', /bottom:[^;]*var\(--offline-banner-lift, 0px\)/)
})

test("back online, sheets lose the room and the page's own room was measured with the banner at rest", () => {
  assert.match(host, /sheets\.forEach\(clearOfflineSheetSpace\)/)
  assert.match(host, /root\.style\.removeProperty\('--offline-banner-lift'\)/)
  const measure = host.slice(host.indexOf('const measure = () =>'))
  assert.ok(measure.indexOf("'--offline-banner-lift', '0px'") < measure.indexOf('measurePage()'))
  assert.ok(measure.indexOf('measurePage()') < measure.indexOf('fitOfflineSheets('))
})
