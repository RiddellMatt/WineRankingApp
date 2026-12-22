import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { toastLiftOverSheet } from '../src/lib/toastLift'

const read = (path: string) => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8')
const css = read('index.css')

/** The declarations of the first rule with exactly this selector. */
function rule(selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const found = css.match(new RegExp(`(?:^|\\n)${escaped} \\{([^}]*)\\}`))
  assert.ok(found, `no rule for ${selector}`)
  return found[1]
}

test('the share sheet fits the screen: the middle scrolls, title and buttons stay (#406)', () => {
  assert.match(rule('.share-sheet-panel'), /flex-direction: column;[\s\S]*max-height: calc\(100dvh - var\(--safe-top\)/)
  assert.match(rule('.share-sheet-body'), /min-height: 0;\s*overflow-y: auto;\s*overscroll-behavior: contain/)
  const source = read('components/ShareWineCardSheet.tsx')
  assert.match(source, /<h2 id="share-sheet-title"[\s\S]*className="share-sheet-body"[\s\S]*share-destination-row[\s\S]*<\/div>\s*<div className="share-sheet-secondary">/)
})

test('the share preview gives up height, and is the same size before and after it loads (#406)', () => {
  const frame = rule('.share-sheet-body > .share-sheet-preview-frame')
  assert.match(frame, /flex-shrink: 1/)
  assert.match(frame, /aspect-ratio: 4 \/ 5/)
  assert.match(read('components/ShareWineCardSheet.tsx'), /share-sheet-preview-frame">\s*\{previewUrl \? \(/)
})

test('the rank reveal and upload sheets pin their buttons online too (#406, #419)', () => {
  assert.match(rule('.rank-reveal-panel:has(> .rank-reveal-footer)'), /flex-direction: column;\s*max-height: calc\(100dvh/)
  assert.match(rule('.rank-reveal-panel > .rank-reveal-body'), /display: block;[\s\S]*min-height: 0;\s*overflow-y: auto/)
  assert.match(rule('.rank-reveal-footer > .rank-reveal-actions'), /flex-wrap: wrap/)
  assert.match(rule('.rank-reveal-footer > .rank-reveal-actions > .btn'), /white-space: nowrap/)
})

test('the 21+ dialog scrolls its text, never its buttons (#406)', () => {
  assert.match(rule('.shop-age-gate'), /flex-direction: column/)
  assert.match(rule('.shop-age-body'), /min-height: 0;\s*overflow-y: auto/)
  assert.match(read('components/ShopAgeGate.tsx'), /className="shop-age-body">[\s\S]*<\/div>\s*<div className="modal-actions">/)
})

test('wine details, badge tiers and quiz grapes wrap instead of overflowing (#414)', () => {
  assert.match(rule('.wine-detail-footer'), /flex-wrap: wrap/)
  assert.doesNotMatch(rule('.badge-tiers-goal-steps'), /nowrap/)
  assert.match(rule('.taste-quiz-grapes li'), /flex-wrap: wrap/)
  assert.match(rule('.taste-quiz-grape-name'), /flex: 1 1 6rem/)
})

test('layouts that give way to large text are unchanged at the default size', () => {
  assert.match(css, /--text-growth: max\(0px, 1rem - 16px\)/)
  assert.match(rule('.shop-age-backdrop'), /calc\(15dvh - var\(--text-growth\) \* /)
})

/** A sheet along the bottom of a 667px screen, with pinned buttons unless `footer` is 0. */
function openSheet(footer: number, footerClass = '.rank-reveal-footer') {
  class El {
    offsetTop = 0
    offsetHeight = 0
    clientTop = 0
    offsetParent: El | null = null
    parentElement: El | null = null
    children: El[] = []
    selector = ''
    matches(list: string) {
      return list.split(', ').includes(this.selector)
    }
    querySelector() {
      return null
    }
    getBoundingClientRect() {
      return { top: 0 }
    }
  }
  const panel = new El()
  panel.offsetTop = 60
  panel.offsetHeight = 607
  if (footer) {
    const buttons = new El()
    buttons.selector = footerClass
    buttons.offsetParent = panel
    buttons.offsetTop = 607 - footer
    panel.children = [buttons]
  }
  const backdrop = new El()
  panel.offsetParent = panel.parentElement = backdrop
  Object.assign(globalThis, {
    HTMLElement: El,
    document: { querySelectorAll: () => [panel] },
    getComputedStyle: (el: El) => ({ position: el === backdrop ? 'fixed' : 'static', zIndex: '400' }),
  })
}

test('a toast rises above the pinned buttons it would cover, and no further (#406)', () => {
  const rest = { top: 440, bottom: 500 }
  openSheet(230)
  assert.equal(toastLiftOverSheet(rest), 500 + 8 - (667 - 230))
  openSheet(150)
  assert.equal(toastLiftOverSheet(rest), 0, 'already above them')
  openSheet(0)
  assert.equal(toastLiftOverSheet(rest), 0, 'nothing pinned')
  openSheet(230, '.pro-paywall-footer')
  assert.equal(toastLiftOverSheet(rest), 0, 'the Pro sheet is left as it was')
  openSheet(640)
  assert.equal(toastLiftOverSheet(rest), 440, 'never off the top of the screen')
})
