import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { tasteSummaryLine, tasteWord } from '../src/lib/tasteSummary.ts'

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

test('values around the middle read as medium', () => {
  assert.equal(tasteWord('body', 50), 'Medium body')
  assert.equal(tasteWord('body', 40), 'Medium body')
  assert.equal(tasteWord('body', 60), 'Medium body')
  assert.equal(tasteWord('tannin', 45), 'Medium tannin')
  assert.equal(tasteWord('sweetness', 55), 'Off-dry')
  assert.equal(tasteWord('acidity', 50), 'Medium acidity')
})

test('the line follows slider order and skips missing axes', () => {
  assert.equal(
    tasteSummaryLine({ body: 50, tannin: 80, sweetness: 10, acidity: 70 }),
    'Medium body · Tannic · Dry · Acidic',
  )
  assert.equal(tasteSummaryLine({ sweetness: 10, body: 20 }), 'Light · Dry')
})

test('missing taste data gives an empty line', () => {
  assert.equal(tasteSummaryLine({}), '')
  assert.equal(tasteSummaryLine(null), '')
  assert.equal(tasteSummaryLine(undefined), '')
  assert.equal(tasteWord('body', undefined), null)
})

// The card wiring: summary + toggle, never on locked cards, reset per scan.
const menuScan = readFileSync(new URL('../src/components/MenuScan.tsx', import.meta.url), 'utf8')

test('the result card shows the summary and a Taste toggle only when unlocked and there is data', () => {
  assert.match(menuScan, /!detailsLocked && tasteLine && \(/)
  assert.match(menuScan, /aria-expanded=\{tasteOpen\}/)
  assert.match(menuScan, /<TasteDisplay taste=\{taste\.taste\} \/>/)
})

test('open taste panels reset when a new scan lands', () => {
  const resets = menuScan.match(/setOpenTaste\(new Set\(\)\)/g) ?? []
  assert.ok(resets.length >= 1)
  assert.match(menuScan, /setOpenTaste\(new Set\(\)\)\s*\n\s*setState\(\{ phase: 'results'/)
})
