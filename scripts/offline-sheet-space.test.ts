import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import {
  OFFLINE_BANNER_GAP_PX,
  OFFLINE_FOOTER_GAP_PX,
  OFFLINE_MIN_CONTENT_PX,
  offlineBannerLiftPx,
  solveOfflineSheet,
  type OfflineSheetLayout,
} from '../src/lib/offlineBannerSpace'
import { clearOfflineSheetSpace, fitOfflineSheets, type OfflineSheet } from '../src/lib/offlineSheetSpace'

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
    return { contentTop: top, scrolls: content + space + footer > available, contentEnd: bottom - footer, footerTop: footer ? bottom - footer : null, sheetBottom: bottom }
  }
}

/** Solves, then checks the last line of content and the footer against the banner. */
function solved(measure: (space: number) => OfflineSheetLayout) {
  const { space, lift, unpin } = solveOfflineSheet(measure, REST)
  if (unpin) return { space, lift, unpin }
  const layout = measure(space)
  const banner = { top: REST.top - lift, bottom: REST.bottom - lift }
  if (layout.sheetBottom > banner.top) {
    assert.ok(layout.contentEnd - space <= banner.top - OFFLINE_BANNER_GAP_PX, 'the content ends clear of the banner')
    if (layout.footerTop != null) {
      assert.ok(layout.footerTop >= banner.bottom + OFFLINE_FOOTER_GAP_PX, 'the footer is clear of the banner')
    }
  }
  return { space, lift, unpin }
}

test('a full-height sheet with a short footer keeps the banner in place and gets the room it covers', () => {
  // Footer from 547: the banner (453–506) is over the scroll area.
  assert.deepEqual(solved(sheet({ anchor: 'bottom', content: 900, footer: 120 })), {
    space: 547 - 453 + OFFLINE_BANNER_GAP_PX,
    lift: 0,
    unpin: false,
  })
})

test('the banner rises above a tall pinned footer, and the room follows it', () => {
  // Footer from 417, behind the banner.
  const { space, lift } = solved(sheet({ anchor: 'bottom', content: 900, footer: 250 }))
  assert.equal(lift, 506 + OFFLINE_FOOTER_GAP_PX - 417)
  assert.equal(space, 53 + OFFLINE_FOOTER_GAP_PX + OFFLINE_BANNER_GAP_PX)
})

test('a sheet that scrolls whole gets room up to the banner', () => {
  assert.deepEqual(solved(sheet({ anchor: 'bottom', content: 900 })), { space: 667 - 453 + OFFLINE_BANNER_GAP_PX, lift: 0, unpin: false })
  assert.deepEqual(solved(sheet({ anchor: 'bottom', content: 200 })), { space: 667 - 453 + OFFLINE_BANNER_GAP_PX, lift: 0, unpin: false })
})

test('a dialog that ends above the banner is left alone', () => {
  for (const anchor of ['top', 'middle'] as const) {
    assert.deepEqual(solved(sheet({ anchor, content: 200, bottomGap: 99 })), { space: 0, lift: 0, unpin: false })
    assert.deepEqual(solved(sheet({ anchor, content: 150, footer: 60, bottomGap: 99 })), { space: 0, lift: 0, unpin: false })
  }
})

test('dialogs that grow with the room still end up clear of the banner, footer included', () => {
  for (const anchor of ['top', 'middle', 'bottom'] as const) {
    for (const footer of [0, 60, 120, 200]) {
      for (let content = 40; content <= 900; content += 13) solved(sheet({ anchor, content, footer, bottomGap: 20 }))
    }
  }
})

test('a footer too tall to fit the banner above is unpinned, not covered from above', () => {
  // The Pro sheet at 375×667 and large text: raising the banner above the
  // footer would put it over the close button, or off the top of the screen.
  for (const footer of [510, 540, 560]) {
    assert.equal(solveOfflineSheet(sheet({ anchor: 'bottom', content: 900, footer, topGap: 38 }), REST).unpin, true)
  }
})

test('a short sheet keeps its footer pinned: the banner sits between its little content and the buttons', () => {
  // The rank reveal at 430×932: about 100px of text above the buttons.
  const { lift, unpin } = solveOfflineSheet(sheet({ anchor: 'bottom', content: 90, footer: 250 }), REST)
  assert.ok(lift > 0)
  assert.equal(unpin, false)
})

test('a raised banner always leaves the top of the sheet on screen and uncovered', () => {
  for (let footer = 0; footer <= 640; footer += 7) {
    const measure = sheet({ anchor: 'bottom', content: 900, footer, topGap: 38 })
    const { space, lift, unpin } = solveOfflineSheet(measure, REST)
    if (!unpin && lift > 0) assert.ok(REST.top - lift - measure(space).contentTop >= OFFLINE_MIN_CONTENT_PX, `footer ${footer}`)
  }
})

test('the rank reveal and upload sheets pin their buttons, so the banner and toasts sit above them', () => {
  assert.match(sheetSpace.match(/const BODIES = \[([^\]]*)\]/)![1], /'\.rank-reveal-body'/)
  for (const file of ['RankReveal', 'UploadLocalWinesSheet']) {
    const source = readFileSync(new URL(`../src/components/${file}.tsx`, import.meta.url), 'utf8')
    assert.match(source, /className="rank-reveal-body"[\s\S]*className="rank-reveal-footer"[\s\S]*className="rank-reveal-actions"[\s\S]*rank-reveal-done/, file)
  }
})

test('an unpinned sheet scrolls whole, and nothing is left on it back online', () => {
  assert.match(css, /html:root \.footer-unpinned\s*\{\s*overflow-x:\s*hidden !important;\s*overflow-y:\s*auto !important/)
  // As a flex item the room would shrink to nothing and nothing would scroll clear.
  assert.match(css, /\.footer-unpinned::after\s*\{\s*flex:\s*none/)
  assert.match(sheetSpace, /clearOfflineSheetSpace[\s\S]*classList\.remove\(UNPINNED\)/)
})

test('the banner only rises for a footer it would cover', () => {
  const at = { contentTop: 0, scrolls: false }
  assert.equal(offlineBannerLiftPx({ ...at, contentEnd: 400, footerTop: null, sheetBottom: 667 }, REST), 0)
  assert.equal(offlineBannerLiftPx({ ...at, contentEnd: 380, footerTop: 380, sheetBottom: 440 }, REST), 0)
  assert.equal(offlineBannerLiftPx({ ...at, contentEnd: 514, footerTop: 514, sheetBottom: 667 }, REST), 0)
  assert.equal(offlineBannerLiftPx({ ...at, contentEnd: 508, footerTop: 508, sheetBottom: 667 }, REST), 6)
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

test('on a small phone the banner may leave only the header above it, and the footer stays pinned', () => {
  // The Pro sheet at 375×667, iOS tab bar, normal text: 93px between the body's top and the raised banner.
  const layout: OfflineSheetLayout = { contentTop: 47, scrolls: true, contentEnd: 201, footerTop: 201, sheetBottom: 667 }
  assert.equal(solveOfflineSheet(() => layout, REST).unpin, false)
})

/**
 * Enough of a sheet for the measuring to run: a fixed panel over the whole
 * screen, a scrolling body and a footer, whose height can be changed between
 * measurements.
 */
function fakeSheet(footerHeight: number) {
  class El {
    classes = new Set<string>()
    classList = {
      add: (name: string) => void this.classes.add(name),
      remove: (name: string) => void this.classes.delete(name),
      contains: (name: string) => this.classes.has(name),
    }
    style = { setProperty() {}, removeProperty() {} }
    scrollTop = 0
    clientTop = 0
    offsetTop = 0
    offsetHeight = 0
    scrollHeight = 2000
    clientHeight = 500
    offsetParent: El | null = null
    parentElement: El | null = null
    nextElementSibling: El | null = null
    children: El[] = []
    title = 0
    rows: number[] = []
    querySelector(): unknown {
      return this.title ? { getBoundingClientRect: () => ({ bottom: this.title }) } : null
    }
    querySelectorAll() {
      return this.rows.map((height) => ({ getBoundingClientRect: () => ({ height }) }))
    }
    getBoundingClientRect() {
      return { top: 0 }
    }
  }
  const panel = new El()
  panel.offsetHeight = SCREEN
  const body = new El()
  const footer = new El()
  body.offsetParent = footer.offsetParent = panel
  body.offsetTop = 40
  body.nextElementSibling = footer
  panel.children = [body, footer]
  const resize = (height: number) => {
    footer.offsetHeight = height
    footer.offsetTop = SCREEN - height
    body.offsetHeight = SCREEN - height - body.offsetTop
  }
  resize(footerHeight)
  Object.assign(globalThis, {
    HTMLElement: El,
    window: { innerWidth: 375, innerHeight: SCREEN },
    document: { documentElement: new El() },
    getComputedStyle: (el: El) => ({ position: el === panel ? 'fixed' : 'static', paddingBottom: '0', borderBottomWidth: '0', zIndex: '1' }),
  })
  const sheetOf = { panel, scroller: body } as unknown as OfflineSheet
  const unpinned = () => panel.classes.has('footer-unpinned')
  return { panel, body, sheet: sheetOf, resize, unpinned }
}

test('reconnecting puts a sheet that was scrolled whole back at its top', () => {
  const { panel, sheet: open, unpinned } = fakeSheet(600)
  fitOfflineSheets([open], REST)
  assert.equal(unpinned(), true)
  panel.scrollTop = 500
  clearOfflineSheetSpace(open)
  assert.equal(unpinned(), false)
  assert.equal(panel.scrollTop, 0)
})

test('a re-measure that pins the footer again puts the sheet back at its top', () => {
  const { panel, sheet: open, resize, unpinned } = fakeSheet(600)
  fitOfflineSheets([open], REST)
  panel.scrollTop = 500
  // A smaller footer on a different screen, as turning to smaller text gives.
  resize(120)
  fitOfflineSheets([open], { top: REST.top + 1, bottom: REST.bottom })
  assert.equal(unpinned(), false)
  assert.equal(panel.scrollTop, 0)
})

test('staying unpinned keeps the scroll position; a footer that fits again is pinned at once', () => {
  const { panel, sheet: open, resize, unpinned } = fakeSheet(600)
  fitOfflineSheets([open], REST)
  panel.scrollTop = 300
  resize(580)
  fitOfflineSheets([open], REST)
  assert.equal(unpinned(), true)
  assert.equal(panel.scrollTop, 300)
  // The same rule as online (#416). A sheet that doesn't say what must show has
  // no choice in it, so nothing is remembered for it.
  resize(400)
  fitOfflineSheets([open], REST)
  assert.equal(unpinned(), false)
  assert.equal(panel.scrollTop, 0)
})

/** A Pro sheet whose rows above the plans change with the plan, as the trial steps do. */
function choiceSheet(footerHeight: number) {
  const open = fakeSheet(footerHeight)
  open.body.title = 29
  open.body.rows = [45]
  return open
}

// 66px between the body's top and the banner raised above a 500px footer.
test('choosing a plan never pins or unpins the footer, though what must show changes', () => {
  for (const [first, second, unpin] of [[[88], [45], true], [[45], [88], false]] as const) {
    const { body, sheet: open, unpinned } = choiceSheet(500)
    const room = REST.top - (REST.bottom + OFFLINE_FOOTER_GAP_PX - (SCREEN - 500)) - body.offsetTop
    assert.ok(room >= 45 && room < 88, `${room}px of room`)
    body.rows = [...first]
    fitOfflineSheets([open], REST)
    assert.equal(unpinned(), unpin)
    for (const rows of [second, first, second]) {
      body.rows = [...rows]
      fitOfflineSheets([open], REST)
      assert.equal(unpinned(), unpin, `rows ${rows}`)
    }
  }
})

test('a new footer height, a new screen or a reconnection decides again', () => {
  const { body, sheet: open, resize, unpinned } = choiceSheet(500)
  const lower = { ...REST, top: REST.top - 1 }
  body.rows = [88]
  fitOfflineSheets([open], REST)
  assert.equal(unpinned(), true)
  body.rows = [45]
  resize(499)
  fitOfflineSheets([open], REST)
  assert.equal(unpinned(), false, 'the footer changed')
  body.rows = [88]
  fitOfflineSheets([open], lower)
  assert.equal(unpinned(), true, 'the banner changed')
  body.rows = [45]
  clearOfflineSheetSpace(open)
  fitOfflineSheets([open], lower)
  assert.equal(unpinned(), false, 'back online and off again')
})

test('a sheet that says what must show is held to that, not to the default', () => {
  // 93px between the body's top and the raised banner.
  const layout: OfflineSheetLayout = { contentTop: 47, scrolls: true, contentEnd: 201, footerTop: 201, sheetBottom: 667 }
  const { lift } = solveOfflineSheet(() => layout, REST)
  const room = REST.top - lift - layout.contentTop
  assert.equal(solveOfflineSheet(() => ({ ...layout, keep: room }), REST).unpin, false)
  assert.equal(solveOfflineSheet(() => ({ ...layout, keep: room + 1 }), REST).unpin, true)
})
