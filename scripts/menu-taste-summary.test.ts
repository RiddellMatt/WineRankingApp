import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { tasteSummaryLine, tasteWord, toggleKey } from '../src/lib/tasteSummary.ts'
import { lookupTaste, REFERENCE_VARIETALS } from '../src/tasteData.ts'
import { TASTE_AXES, type TasteProfile, type WineType } from '../src/types.ts'

test('low values use the slider left label', () => {
  assert.equal(tasteWord('body', 10), 'Light')
  assert.equal(tasteWord('tannin', 0), 'Smooth')
  assert.equal(tasteWord('sweetness', 39), 'Dry')
  assert.equal(tasteWord('acidity', 20), 'Soft')
  assert.equal(tasteWord('fizz', 5), 'Gentle')
})

test('high values use the slider right label', () => {
  assert.equal(tasteWord('body', 90), 'Bold')
  assert.equal(tasteWord('tannin', 61), 'Tannic')
  assert.equal(tasteWord('sweetness', 100), 'Sweet')
  assert.equal(tasteWord('acidity', 75), 'Acidic')
  assert.equal(tasteWord('fizz', 95), 'Fizzy')
})

test('there is no middle band: 50 is the right label, 49 the left, like the sliders', () => {
  assert.equal(tasteWord('body', 49), 'Light')
  assert.equal(tasteWord('body', 50), 'Bold')
  assert.equal(tasteWord('body', 55), 'Bold')
  assert.equal(tasteWord('acidity', 45), 'Soft')
})

test('the line follows slider order and skips missing axes', () => {
  assert.equal(
    tasteSummaryLine({ body: 50, tannin: 80, sweetness: 10, acidity: 70 }),
    'Bold · Tannic · Dry · Acidic',
  )
  assert.equal(tasteSummaryLine({ sweetness: 10, body: 20 }), 'Light · Dry')
})

// The slider rule from TasteProfile.tsx (TasteDisplay): the left end label is
// strong below 50, the right one from 50. The line must say the same thing.
function sliderWords(taste: TasteProfile): string[] {
  return TASTE_AXES.filter((a) => taste[a.key] != null).map((a) => (taste[a.key]! < 50 ? a.left : a.right))
}

test('the line agrees with the sliders for every built-in profile', () => {
  const types: WineType[] = ['Red', 'White', 'Rosé', 'Sparkling', 'Orange', 'Dessert', 'Fortified']
  const profiles: TasteProfile[] = types.map((t) => lookupTaste('', '', t).taste)
  for (const v of REFERENCE_VARIETALS) profiles.push(lookupTaste(v, '', 'Red').taste)
  assert.ok(profiles.length > 30)
  for (const p of profiles) {
    assert.equal(tasteSummaryLine(p), sliderWords(p).join(' · '), JSON.stringify(p))
  }
})

test('toggleKey opens and closes one card without touching the others', () => {
  const open = toggleKey(new Set(['a']), 'b')
  assert.deepEqual([...open].sort(), ['a', 'b'])
  assert.deepEqual([...toggleKey(open, 'a')], ['b'])
})

test('missing taste data gives an empty line', () => {
  assert.equal(tasteSummaryLine({}), '')
  assert.equal(tasteSummaryLine(null), '')
  assert.equal(tasteSummaryLine(undefined), '')
  assert.equal(tasteWord('body', undefined), null)
})

// The card wiring. MenuScan needs a DOM and a scan to reach the results state, and this
// repo's test setup (tsx --test, no jsdom) has neither, so these read the source.
const menuScan = readFileSync(new URL('../src/components/MenuScan.tsx', import.meta.url), 'utf8')

test('the result card shows the summary and a Taste toggle only when unlocked and there is data', () => {
  // In the part a tap opens, which a locked wine never shows.
  assert.match(menuScan, /const open = !detailsLocked && isOpen\(key\)/)
  assert.match(menuScan, /\{open && \([^]*\{taste && lastTaste && \(/)
  assert.match(menuScan, /aria-expanded=\{tasteOpen\}/)
  assert.match(menuScan, /Typical \{taste\.basedOn\}:/)
  assert.match(menuScan, /<TasteDisplay taste=\{taste\.taste\} \/>/)
})

test('open taste panels reset when a new scan lands', () => {
  const resets = menuScan.match(/setOpenTaste\(new Set\(\)\)/g) ?? []
  assert.ok(resets.length >= 1)
  assert.match(menuScan, /setOpenTaste\(new Set\(\)\)\s*\n\s*setState\(\{ phase: 'results'/)
})
