import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { UNPINNED, footerStaysPinned, pinSheetFooter } from '../src/lib/sheetFooterPin'

const css = readFileSync(new URL('../src/index.css', import.meta.url), 'utf8')
const sheet = readFileSync(new URL('../src/components/ProPaywallSheet.tsx', import.meta.url), 'utf8')

test('the footer stays pinned while what must show fits above it', () => {
  assert.equal(footerStaysPinned(62, 59), true)
  assert.equal(footerStaysPinned(59, 59), true)
  assert.equal(footerStaysPinned(58.7, 59), true, 'a rounding difference is not a lack of room')
  assert.equal(footerStaysPinned(49, 59), false)
  assert.equal(footerStaysPinned(-90, 29), false, 'a footer taller than the sheet')
})

/** The Pro sheet as `pinSheetFooter` reads it: 631px at most, with a 70px grabber and header. */
function proSheet({ footer, title = 29, rows = [45] }: { footer: number; title?: number; rows?: number[] }) {
  const at = { footer, title, rows, fontSize: '16px' }
  const classes = new Set<string>()
  const block = (height: () => number, top = 0) => ({ getBoundingClientRect: () => ({ top, bottom: top + height(), height: height() }) })
  const body = {
    ...block(() => 100),
    scrollTop: 0,
    querySelector: () => block(() => at.title),
    querySelectorAll: () => at.rows.map((height) => block(() => height)),
  }
  const panel = {
    scrollTop: 0,
    clientWidth: 373,
    children: [block(() => 70), body, block(() => at.footer)],
    classList: {
      contains: (name: string) => classes.has(name),
      toggle: (name: string, on: boolean) => void (on ? classes.add(name) : classes.delete(name)),
    },
  }
  Object.assign(globalThis, {
    document: { documentElement: at },
    getComputedStyle: (el: unknown) => (el === panel ? { maxHeight: '632px', borderTopWidth: '1px', borderBottomWidth: '0px' } : { fontSize: at.fontSize }),
  })
  const fit = () => {
    pinSheetFooter(panel as unknown as HTMLElement, body as unknown as HTMLElement)
    return !classes.has(UNPINNED)
  }
  return { at, panel, body, fit }
}

test('default text keeps the footer pinned; a footer that hides the title, or leaves a row no room, scrolls', () => {
  assert.equal(proSheet({ footer: 412 }).fit(), true)
  assert.equal(proSheet({ footer: 540 }).fit(), false, '21px for a 29px title')
  assert.equal(proSheet({ footer: 512, rows: [45, 88] }).fit(), false, '49px for an 88px line, which could never be read whole')
  assert.equal(proSheet({ footer: 759 }).fit(), false)
})

test('an error, a trial or a new text size decides again, and a sheet pinned again is at its top', () => {
  const { at, panel, fit } = proSheet({ footer: 500 })
  assert.equal(fit(), true)
  at.footer = 560
  assert.equal(fit(), false)
  panel.scrollTop = 300
  assert.equal(fit(), false)
  assert.equal(panel.scrollTop, 300, 'the same answer moves nothing')
  at.footer = 500
  assert.equal(fit(), true)
  assert.equal(panel.scrollTop, 0)
  at.rows = [90]
  at.fontSize = '24px'
  assert.equal(fit(), false)
})

test('the rows above the plans, which change with the plan, never flip it', () => {
  const { at, fit } = proSheet({ footer: 500, rows: [45] })
  assert.equal(fit(), true)
  at.rows = [90]
  assert.equal(fit(), true)
})

test("choosing a plan can't resize the footer: the other plan's terms hold their room", () => {
  assert.match(sheet, /className="pro-paywall-terms" data-other=\{termsFor\(plan === 'annual' \? 'monthly' : 'annual'\)\}/)
  assert.match(css, /\.pro-paywall-terms::after\s*\{\s*content: attr\(data-other\);\s*visibility: hidden/)
  assert.match(css, /\.pro-paywall-terms > span,\s*\.pro-paywall-terms::after\s*\{\s*grid-area: 1 \/ 1/)
})

test('close is outside the scroll area, and sticks when the whole sheet scrolls', () => {
  assert.ok(sheet.indexOf('<CloseButton') < sheet.indexOf('className="pro-paywall-body"'))
  assert.match(css, /\.pro-paywall\.footer-unpinned > \.modal-header\s*\{\s*position: sticky/)
})

test('prices and the savings badge stay on one line, and the cards stack to make room', () => {
  for (const name of ['pro-paywall-plan-price', 'pro-paywall-save']) {
    assert.match(css.match(new RegExp(`\\n\\.${name} \\{([^}]*)\\}`))?.[1] ?? '', /white-space: nowrap/, name)
  }
  assert.match(css.match(/\n\.pro-paywall-plans \{([^}]*)\}/)?.[1] ?? '', /flex-wrap: wrap/)
})

test('the cue to the plans takes no room, and shows only on a sheet that scrolls whole', () => {
  assert.match(css, /\n\.pro-paywall-cue \{\s*display: none;/)
  const shown = css.match(/\.pro-paywall\.footer-unpinned > \.pro-paywall-cue \{([^}]*)\}/)?.[1] ?? ''
  // No height, so pinSheetFooter doesn't count it; above the tab bar and the offline pill.
  assert.match(shown, /height: 0/)
  assert.match(shown, /bottom: max\(var\(--safe-bottom\), var\(--offline-sheet-space, 0px\)\)/)
  assert.match(shown, /visibility: hidden/)
  const cue = readFileSync(new URL('../src/components/PlansCue.tsx', import.meta.url), 'utf8')
  assert.match(cue, /aria-label="Go to plans"/)
  assert.match(cue, /behavior: reduced \? 'auto' : 'smooth'/)
})

test('the cue paints only its own box, so it never hides a card that can still be tapped', () => {
  for (const [, rule] of css.matchAll(/\n\.pro-paywall-cue[^{]*\{([^}]*)\}/g)) assert.doesNotMatch(rule, /box-shadow/)
})

test('an error already seen is not scrolled to again when the connection changes', () => {
  assert.match(sheet, /if \(checkout\.error === errorSeen\.current\) return\s+errorSeen\.current = checkout\.error/)
})
