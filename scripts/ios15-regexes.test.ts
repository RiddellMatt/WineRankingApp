import assert from 'node:assert/strict'
import test from 'node:test'
import { createServer, type ViteDevServer } from 'vite'

/**
 * Two expressions were rewritten without lookbehind, which iOS 15.0 can't parse
 * (#519). Node can, so the old ones are kept here and the new ones must agree.
 */

const server: ViteDevServer = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' })
const { dropServingSizes } = (await server.ssrLoadModule('/src/lib/wineWords.ts')) as typeof import('../src/lib/wineWords.ts')
const { splitDetailLine } = (await server.ssrLoadModule('/src/menuMatch.ts')) as typeof import('../src/menuMatch.ts')

test.after(async () => {
  await server.close()
})

const oldSizes = (text: string) => text.replace(/(?<![\p{L}\p{N}])(?:\d+(?:[.,]\d+)?\s*(?:oz|ml|cl|%)|\d[.,]\d+\s*l)(?![\p{L}'’])/giu, ' ')

function oldSplit(line: string): string[] {
  const parts = line.split(/(?<=\.)\s+(?=[A-Z])/).map((p) => p.trim()).filter((p) => p.length >= 6)
  return parts.length > 0 ? parts : [line]
}

/** Random lines from these pieces, the same on every run. */
function* randomLines(pieces: readonly string[], count: number): Generator<string> {
  let seed = 519
  const next = (below: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return Math.floor((seed / 2 ** 32) * below)
  }
  for (let i = 0; i < count; i++) yield Array.from({ length: 1 + next(10) }, () => pieces[next(pieces.length)]).join('')
}

test('serving sizes come out of a name', () => {
  const cases: [string, string][] = [
    ['Pinot Noir 6oz', 'Pinot Noir  '],
    ['6oz Pinot Noir', '  Pinot Noir'],
    ['Merlot 750 ml', 'Merlot  '],
    ['12.5%', ' '],
    ['Red 13,5% 1.5 l', 'Red    '],
    ['x12oz', 'x12oz'],
    ['é5cl', 'é5cl'],
    ['6oz 9oz', '   '],
    ['6oz/9oz', ' / '],
    ['13%6oz', '  '],
    ['6oz9oz', ' 9oz'],
    ['x1.5 oz', 'x1. '],
    ['(5oz)', '( )'],
    ['5oz’s', '5oz’s'],
    ['', ''],
  ]
  for (const [text, expected] of cases) {
    assert.equal(oldSizes(text), expected, `old: ${text}`)
    assert.equal(dropServingSizes(text), expected, `new: ${text}`)
  }
})

test('serving sizes come out as they did with the old expression, on 200,000 random names', () => {
  const pieces = [
    '1', '6', '12', '750', '٣', '½', '.', ',', ' ', '  ', '\n', '\u00a0', 'oz', 'OZ', 'ml', 'mL', 'cl', 'l', 'L', '%', "'", '’', '/', '(', ')', '-',
    'x', 'é', 'e\u0301', '\u0301', '𝐀', '🍷', '\ud835', 'Merlot', 'Pinot Noir', '6oz', '1.5 l', '13,5%', '_',
  ]
  let changed = 0
  for (const text of randomLines(pieces, 200_000)) {
    const expected = oldSizes(text)
    if (expected !== text) changed += 1
    assert.equal(dropServingSizes(text), expected, JSON.stringify(text))
  }
  // Enough of them held a size for this to mean something.
  assert.ok(changed > 40_000, String(changed))
})

test('a detail line splits into sentences, each keeping its period', () => {
  const cases: [string, string[]][] = [
    ['Bright cherry fruit. Long dry finish.', ['Bright cherry fruit.', 'Long dry finish.']],
    ['Bright cherry. Soft oak. Long finish', ['Bright cherry.', 'Soft oak.', 'Long finish']],
    ['Bright cherry. and soft oak', ['Bright cherry. and soft oak']],
    ['Bright cherry.Soft oak', ['Bright cherry.Soft oak']],
    ['Bright cherry.   Soft oak.\nLong finish', ['Bright cherry.', 'Soft oak.', 'Long finish']],
    ['Dry. Bright cherry fruit', ['Bright cherry fruit']],
    ['Plum. Dry. Oak.', ['Plum. Dry. Oak.']],
    ['Plums. Bright', ['Plums.', 'Bright']],
    ['', ['']],
  ]
  for (const [line, expected] of cases) {
    assert.deepEqual(oldSplit(line), expected, `old: ${line}`)
    assert.deepEqual(splitDetailLine(line), expected, `new: ${line}`)
  }
})

test('detail lines split as they did with the old expression, on 200,000 random lines', () => {
  const pieces = ['.', '. ', '.  ', '.\n', '.\u00a0', '...', ' ', '\n', ',', 'A', 'É', 'a', 'Oak', 'Bright cherry', 'long finish', 'St', 'No', '14', '🍷']
  let split = 0
  for (const line of randomLines(pieces, 200_000)) {
    const expected = oldSplit(line)
    if (expected.length > 1) split += 1
    assert.deepEqual(splitDetailLine(line), expected, JSON.stringify(line))
  }
  assert.ok(split > 10_000, String(split))
})
