import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { matchMenu, parseMenuWines, type MenuMatch } from '../src/menuMatch.ts'
import { priceAmounts } from '../src/lib/menuPrice.ts'
import { menuMatchToTriedDraft, menuMatchToWishlist, parseMenuPrice } from '../src/lib/wishlist.ts'

/**
 * The basic (on-device) menu scan reads the common wine-list line shapes (#497).
 * The lists and the hand-written wines are in scripts/fixtures/menu-lists.
 */

type Entry = { vintage: string; prices: string; name: string }

const DIR = new URL('./fixtures/menu-lists/', import.meta.url)
const fixture = (name: string) => readFileSync(new URL(name, DIR), 'utf8')

/** A name's words, without accents, case or punctuation. */
const wordsOf = (name: string) =>
  (name.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).join(' ')
/** Exactly the wine's printed words, its vintage (blank if none) and every printed price. */
const keyOf = (wine: Entry) => [wine.vintage, wine.prices.replace(/\s/g, ''), wordsOf(wine.name)].join(' ; ')
const read = (text: string): Entry[] => parseMenuWines(text).map(({ vintage, price, name }) => ({ vintage, prices: price, name }))
const show = (text: string) => read(text).map((wine) => [wine.vintage, wine.name, wine.prices].join(' ; '))

interface List {
  id: string
  text: string
  expected: Entry[]
  correct: string[]
  wrong: Entry[]
}

const lists: List[] = fixture('expected.txt')
  .trim()
  .split(/\n\n+/)
  .map((block) => {
    const [title, ...rows] = block.split('\n')
    const id = title!.match(/^## (\S+) https:\/\/\S+$/)![1]!
    const expected = rows.map((row) => {
      const [vintage, prices, ...name] = row.split(' ; ')
      return { vintage: vintage!.trim(), prices: prices!.trim(), name: name.join(' ; ') }
    })
    const text = fixture(`${id}.txt`)
    const left = expected.map(keyOf)
    const correct: string[] = []
    const wrong: Entry[] = []
    for (const wine of read(text)) {
      const at = left.indexOf(keyOf(wine))
      if (at < 0) wrong.push(wine)
      else correct.push(...left.splice(at, 1))
    }
    return { id, text, expected, correct, wrong }
  })

const total = (count: (list: List) => number) => lists.reduce((sum, list) => sum + count(list), 0)

test('the fixtures hold 20 lists and 328 hand-counted wines', () => {
  assert.equal(lists.length, 20)
  assert.equal(total((list) => list.expected.length), 328)
})

test('at least 220 of the 328 wines are read correctly', (t) => {
  for (const list of lists) t.diagnostic(`${list.id}: ${list.correct.length}/${list.expected.length}, wrong ${list.wrong.length}`)
  const correct = total((list) => list.correct.length)
  t.diagnostic(`total: ${correct}/328`)
  // 243 when written. The spec's floor is 220; this holds the ground gained.
  assert.ok(correct >= 243, `${correct} of 328`)
})

for (const id of ['03', '04', '05', '07', '09', '10', '13', '15']) {
  test(`list ${id} reaches 80%`, () => {
    const list = lists.find((candidate) => candidate.id.startsWith(id))!
    assert.ok(list.correct.length / list.expected.length >= 0.8, `${list.correct.length}/${list.expected.length}`)
  })
}

test('no more than 7 wrong entries across the lists', () => {
  const wrong = lists.flatMap((list) => list.wrong.map((wine) => `${list.id}: ${keyOf(wine)}`))
  assert.ok(wrong.length <= 7, wrong.join('\n'))
})

test('the 30 wines read before are still read', () => {
  // Year first, a bare price of 8 to 99 (a € was dropped): what the old reader took from each list.
  const before: Record<string, number> = { '05-pinch': 7, '07-frontera': 17, '14-tableparis': 6 }
  for (const [id, count] of Object.entries(before)) {
    const list = lists.find((candidate) => candidate.id === id)!
    const old = list.expected.filter((wine) => wine.vintage && /^\d{2}(?:\s?€)?$/.test(wine.prices))
    // Pinch's "MV" wines were not read, and neither is under 100 there.
    assert.equal(old.length, count, id)
    for (const wine of old) assert.ok(list.correct.includes(keyOf(wine)), `${id}: ${keyOf(wine)}`)
  }
})

test('no name is empty, a number, punctuation, or only a heading or format word', () => {
  for (const list of lists) {
    for (const wine of read(list.text)) {
      assert.match(wine.name, /\p{L}{3}/u, list.id)
      assert.doesNotMatch(wine.name, /\.{2}|^[\s,.&/–—-]/u, list.id)
      assert.ok(wine.prices)
    }
  }
  assert.deepEqual(show('White\nHalf Bottle 48\nHalf Bottles 2021 48\n7, 14 50\n. . . . . 26\nBy the Glass 12\nWhites 14\n2021 White 14'), [])
})

const PRICES: [string, string][] = [
  ['$18', '$18'],
  ['18 €', '18 €'],
  ['£14.00', '£14.00'],
  ['8.50', '8.50'],
  ['17,50', '17,50'],
  ['120', '120'],
  ['1200', '1200'],
  ['14 / 52', '14 / 52'],
  ['10/13 38', '10 / 13 / 38'],
  ['13 | 60', '13 / 60'],
]
for (const [printed, price] of PRICES) {
  test(`price shape: ${printed}`, () => {
    assert.deepEqual(show(`Sancerre, Domaine Vacheron ${printed}`), [` ; Sancerre, Domaine Vacheron ; ${price}`])
    assert.deepEqual(show(`2021 Sancerre, Domaine Vacheron ${printed}`), [`2021 ; Sancerre, Domaine Vacheron ; ${price}`])
  })
}

const VINTAGES: [string, string, string][] = [
  ['before the name', '2021 Sancerre, Domaine Vacheron $18', '2021'],
  ['after the name', 'Sancerre, Domaine Vacheron 2021 $18', '2021'],
  ['a short year', 'Sancerre, Domaine Vacheron ’22 $18', '2022'],
  ['a short year with the other apostrophe', 'Sancerre, Domaine Vacheron ‘22 . . . . $18', '2022'],
  ['a short year joined to the name', 'Sancerre, Domaine Vacheron’22 $18', '2022'],
  ['a short year last century', "Sancerre, Domaine Vacheron '98 $18", '1998'],
  ['NV', 'Sancerre, Domaine Vacheron NV $18', 'NV'],
  ['none', 'Sancerre, Domaine Vacheron $18', ''],
]
for (const [what, line, vintage] of VINTAGES) {
  test(`vintage: ${what}`, () => assert.deepEqual(show(line), [`${vintage} ; Sancerre, Domaine Vacheron ; $18`]))
}

test('a year is never read as a price', () => {
  assert.deepEqual(show('Sancerre, Domaine Vacheron 2021'), [])
  assert.deepEqual(show('Whites\nJosh Cellars 2021'), [])
})

test('numbers in a name stay in the name', () => {
  assert.deepEqual(show('Penfolds Bin 389 Cabernet Shiraz 120'), [' ; Penfolds Bin 389 Cabernet Shiraz ; 120'])
  assert.deepEqual(show('Shiraz, Penfolds Bin 28 60'), [' ; Shiraz, Penfolds Bin 28 ; 60'])
  assert.deepEqual(show('19 Crimes Red Blend 10 38'), [' ; 19 Crimes Red Blend ; 10 / 38'])
  assert.deepEqual(show('Graham’s 20 Year Old Tawny Port 18'), [' ; Graham’s 20 Year Old Tawny Port ; 18'])
})

test('two columns read as one line become two wines, each with its own year and price', () => {
  assert.deepEqual(show('2021 Silver Oak Cabernet 24 2020 Caymus Cabernet 30'), [
    '2021 ; Silver Oak Cabernet ; 24',
    '2020 ; Caymus Cabernet ; 30',
  ])
})

test('a name with no grape or place needs a wine heading, and never follows another one', () => {
  assert.deepEqual(show('Red Diamond 54'), [])
  assert.deepEqual(show('Whites – Chardonnay\nRed Diamond 54'), [' ; Red Diamond ; 54'])
  assert.deepEqual(show('Whites – Chardonnay\nCOCKTAILS\nRed Diamond 54'), [])
  assert.deepEqual(show('BEER\nPinot Noir Barrel Sour 9'), [])
})

for (const [i, menu] of fixture('negatives.txt').trim().split(/\n\n+/).entries()) {
  test(`no wine in: ${menu.split('\n')[0]} (${i + 1})`, () => {
    assert.deepEqual(show(menu), [])
    // And each line on its own, as in a cropped photo.
    for (const line of menu.split('\n')) assert.deepEqual(show(line), [], line)
  })
}

test('saving stores one sensible number, the bottle when there is a glass price too', () => {
  const cases: [string | null, number | null][] = [
    ['14 / 52', 52],
    ['$14 / $52', 52],
    ['17,50', 17.5],
    ['1,200', 1200],
    ['$1,200.00', 1200],
    ['1.200 €', 1200],
    ['10 / 13 / 38', 38],
    ['£14.00 / £23.00 / £125.00', 125],
    ['$24.99', 24.99],
    ['18 €', 18],
    ['45', 45],
    ['$14 glass, $52 bottle', 52],
    ['$45 (750ml)', 45],
    ['MP', null],
    ['', null],
    [null, null],
  ]
  for (const [raw, value] of cases) assert.equal(parseMenuPrice(raw), value, String(raw))
  assert.deepEqual(priceAmounts('2021, $18'), [18])

  const match: MenuMatch = { line: 'Josh Cabernet', wineName: 'Josh Cabernet', vintage: '', price: '14 / 52', score: 50, reasons: [] }
  assert.equal(menuMatchToWishlist(match).price, 52)
  assert.equal(menuMatchToTriedDraft(match).price, 52)
  assert.equal(menuMatchToWishlist(match).vintage, null)
})

test('a wine with no year goes through scoring with nothing in front of its name', () => {
  const [match] = matchMenu('Sancerre, Domaine Vacheron 14 / 52', [])
  assert.equal(match!.line, 'Sancerre Domaine Vacheron')
  assert.equal(match!.price, '14 / 52')
})
