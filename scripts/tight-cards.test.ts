import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { isTightCard } from '../src/lib/tightCards.ts'

const css = readFileSync(new URL('../src/index.css', import.meta.url), 'utf8')
const menuScan = readFileSync(new URL('../src/components/MenuScan.tsx', import.meta.url), 'utf8')

// Card widths measured in Chromium; scripts/render-menu-cards.mjs checks the real layout.
test('the default text size keeps the one-row card on 375 and 430 wide phones (#388)', () => {
  assert.equal(isTightCard(347.8, 16), false)
  assert.equal(isTightCard(402.8, 16), false)
})

test('large text gives the buttons the full card width (#388)', () => {
  for (const [scale, at375, at430] of [[1.18, 342.9, 397.9], [1.3, 339.7, 394.7], [1.5, 334.2, 389.2], [1.6, 331.5, 386.5], [2, 320.6, 375.6]]) {
    assert.equal(isTightCard(at375, 16 * scale), true, `375 wide at ${scale}`)
    assert.equal(isTightCard(at430, 16 * scale), true, `430 wide at ${scale}`)
  }
})

test('a list with no width yet, or an unreadable root size, is not tight', () => {
  assert.equal(isTightCard(0, 16), false)
  assert.equal(isTightCard(340, Number.NaN), false)
})

test('the result list uses the tight layout, and stacked tap areas stay apart', () => {
  assert.match(menuScan, /menu-results\$\{tightCards \? ' is-tight' : ''\}/)
  const main = css.match(/\.menu-results\.is-tight \.menu-result-main \{([^}]*)\}/)
  assert.ok(main, 'tight .menu-result-main rule not found')
  assert.match(main[1], /flex-basis:\s*100%/)
  const actions = css.match(/\.menu-results\.is-tight \.menu-result-actions \{([^}]*)\}/)
  assert.ok(actions, 'tight .menu-result-actions rule not found')
  // .btn.small::after reaches 6px past the border on each side.
  assert.match(actions[1], /row-gap:\s*max\(0\.75rem, 12px\)/)
})
