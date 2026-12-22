import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { isCrowdedCard, isTightCard } from '../src/lib/tightCards.ts'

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

// A card at the default text size, in px as Chromium measured it: 375 wide has 310.6
// inside its padding, 390 has 325.6, 402 has 337.6 and 430 has 365.6.
const card = (inner: number, price: number, more = {}) =>
  isCrowdedCard({ inner, gap: 16, score: 44, price, buttons: 2, buttonGap: 7.2, button: 99.8, word: 90, ...more })

test('a price that leaves too little room for both buttons gives them the full card width (#405)', () => {
  // [price, its width, crowded at 375, 390, 402, 430]
  const prices: [string, number, boolean, boolean, boolean, boolean][] = [
    ['none', 0, false, false, false, false],
    ['$72', 27, false, false, false, false],
    ['$185', 34.4, true, false, false, false],
    ['$1,250', 49.9, true, true, false, false],
    ['$18 / $72', 65.2, true, true, true, false],
    ['$118 / $1,250', 94.1, true, true, true, true],
    ['$18 glass / $72 bottle', 153.3, true, true, true, true],
  ]
  for (const [name, price, ...crowded] of prices) {
    assert.deepEqual([310.6, 325.6, 337.6, 365.6].map((inner) => card(inner, price)), crowded, name)
  }
})

test('a locked card has no buttons, so only a word that does not fit crowds it (#405)', () => {
  const locked = { buttons: 0, button: 0 }
  assert.equal(card(310.6, 65.2, locked), false)
  assert.equal(card(310.6, 153.3, locked), true)
  assert.equal(card(310.6, 153.3, { ...locked, word: 60 }), false)
})

test('a list with no width yet is not crowded', () => {
  assert.equal(card(0, 65.2), false)
})

test('the result cards use the tight layout, and stacked tap areas stay apart', () => {
  assert.match(menuScan, /menu-result\$\{tightCards\.has\(i\) \? ' is-tight' : ''\}/)
  const main = css.match(/\.menu-result\.is-tight \.menu-result-main \{([^}]*)\}/)
  assert.ok(main, 'tight .menu-result-main rule not found')
  assert.match(main[1], /flex-basis:\s*100%/)
  const actions = css.match(/\.menu-result\.is-tight \.menu-result-actions \{([^}]*)\}/)
  assert.ok(actions, 'tight .menu-result-actions rule not found')
  // .btn.small::after reaches 6px past the border on each side.
  assert.match(actions[1], /row-gap:\s*max\(0\.75rem, 12px\)/)
})
