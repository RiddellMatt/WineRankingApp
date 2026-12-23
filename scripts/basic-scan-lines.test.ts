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
  assert.equal(match!.line, 'Sancerre, Domaine Vacheron')
  assert.equal(match!.price, '14 / 52')
})

test('a dessert heading is food, a dessert wine heading is not', () => {
  for (const heading of ['Dessert Wine', 'DESSERT WINES', 'Dessert Wines by the Glass']) {
    assert.deepEqual(show(`${heading}\nInniskillin Vidal 18`), [' ; Inniskillin Vidal ; 18'], heading)
  }
  assert.deepEqual(show('WINES BY THE GLASS\nMeiomi Pinot Noir 14\nDESSERT\nChocolate Torte 12'), [' ; Meiomi Pinot Noir ; 14'])
})

test('a space groups thousands only where it cannot part two prices', () => {
  const wine = 'Château Margaux'
  assert.deepEqual(show(`${wine} 2015 1 200 €`), [`2015 ; ${wine} ; 1 200 €`])
  assert.deepEqual(show(`2015 ${wine} €1 200`), [`2015 ; ${wine} ; €1 200`])
  assert.deepEqual(show(`${wine} 2015 1 200`), [`2015 ; ${wine} ; 1 200`])
  assert.deepEqual(show(`${wine} 14 52`), [` ; ${wine} ; 14 / 52`])
  assert.deepEqual(show(`${wine} 14 120 €`), [` ; ${wine} ; 14 / 120 €`])
  // 1200, or a name that ends in 1? Not read, rather than shown at 200.
  assert.deepEqual(show(`${wine} 1 200`), [])
  assert.deepEqual(show('Penfolds Shiraz Bin 2 200'), [' ; Penfolds Shiraz Bin 2 ; 200'])
  assert.deepEqual(show('Riesling «Cuvée n°4»  120 €'), [' ; Riesling Cuvée n 4 ; 120 €'])

  const saved: [string, number][] = [
    ['1 200 €', 1200],
    ['1\u00a0200 €', 1200],
    ['1\u202f200 €', 1200],
    ['€1 200', 1200],
    ['1 200', 1200],
    ["1'200", 1200],
    ['12 500 €', 12500],
    ['300 € / 1 200 €', 1200],
    ['14 52', 52],
    ['14 120 €', 120],
    ['14 52 120', 120],
    ['10/13 380', 380],
    ['$45 750 ml', 45],
  ]
  for (const [raw, value] of saved) assert.equal(parseMenuPrice(raw), value, raw)
})

test('a short year is the vintage however OCR read its apostrophe', () => {
  for (const mark of ['"', '*', "'", '`', '‘', '’', '”', '´']) {
    assert.deepEqual(show(`CHABLIS Domaine du Colombier ${mark}22 26`), ['2022 ; CHABLIS Domaine du Colombier ; 26'], mark)
    assert.deepEqual(show(`CHABLIS Domaine du Colombier ${mark}21 .... 18`), ['2021 ; CHABLIS Domaine du Colombier ; 18'], mark)
    assert.deepEqual(show(`CHABLIS Domaine du Colombier${mark}19....... 22`), ['2019 ; CHABLIS Domaine du Colombier ; 22'], mark)
  }
  assert.deepEqual(show('“19 Crimes” Red Blend 10 38'), [' ; 19 Crimes Red Blend ; 10 / 38'])
  assert.deepEqual(show('Chablis Dampt *14.50'), [' ; Chablis Dampt ; 14.50'])
})

test('list 01 as the on-device OCR read it: no year becomes a price', () => {
  // OCR of a drawn copy of the list, from the UX test: apostrophes read as " or * or dropped, dots as letters.
  const ocr = [
    'WINE BY THE GLASS',
    '3272} SANCERRE “Le Mont” Foucher-Lebrun "22................... 26',
    '9834) BOURGOGNE Pinot Noir M Lapalus 21. 22',
    '3298} POUILLY-FUME C Bardin 21... 24',
    '4146) BORDEAUX BLANC La Freynelle 22. 19 4522} SAUMUR Cabernet Franc Famille Duveau "20. ............... 18',
    '3524} CHABLIS Domaine du Colombier 20 22 5657) ST EMILION Chateau Clos Castelot "19. .............oovn.. 22',
    '“Petite Parcelle” Marjolet "21. 18 Chateau Grand Portail "20... .........oooieeeeienaen.. 21',
    'ROSE 5820} SAINT-ESTEPHE Chateau Coutelin-Merville *15............... 26',
    'Chablis VDampt "22... o.oo sie 65)',
  ].join('\n')
  assert.deepEqual(show(ocr), [
    '2022 ; SANCERRE Le Mont Foucher-Lebrun ; 26',
    '2021 ; BOURGOGNE Pinot Noir M Lapalus ; 22',
    '2021 ; POUILLY-FUME C Bardin ; 24',
    '2022 ; BORDEAUX BLANC La Freynelle ; 19',
    '2020 ; SAUMUR Cabernet Franc Famille Duveau ; 18',
    // A bare "20 22" is left as two prices: a year shown as a price is better than a wrong vintage saved.
    ' ; CHABLIS Domaine du Colombier ; 20 / 22',
    '2019 ; ST EMILION Chateau Clos Castelot ; 22',
    '2021 ; Petite Parcelle Marjolet ; 18',
    '2020 ; Chateau Grand Portail ; 21',
    '2015 ; SAINT-ESTEPHE Chateau Coutelin-Merville ; 26',
    '2022 ; Chablis VDampt ; 65',
  ])
})

test('letters OCR made of leader dots are not part of a name', () => {
  assert.deepEqual(show('Veuve Clicquot Brut Champagne (France) cccoeurevrrevvreeen 30'), [' ; Veuve Clicquot Brut Champagne (France) ; 30'])
  assert.deepEqual(show('Whispering Angel, Provence ...... rose 14'), [' ; Whispering Angel, Provence rose ; 14'])
})

test('under a wine heading, a grape or a place and a price is a wine', () => {
  const casual = ['Pinot Grigio 11', 'Chardonnay 12', 'Sauvignon Blanc 12', 'Prosecco 10', 'Pinot Noir 13', 'Merlot 11', 'Cabernet Sauvignon 14', 'House Red 9', 'House White 9']
  assert.deepEqual(show(['WINES BY THE GLASS', ...casual].join('\n')), casual.map((line) => line.replace(/^(.+) (\d+)$/, ' ; $1 ; $2')))
  assert.deepEqual(show('RED WINE glass / bottle\nMalbec, Mendoza 12 / 44\nChianti Classico 13 / 48\nMerlot, Washington 10 / 36'), [
    ' ; Malbec, Mendoza ; 12 / 44',
    ' ; Chianti Classico ; 13 / 48',
    ' ; Merlot, Washington ; 10 / 36',
  ])
  assert.deepEqual(show('Whites\nPinot Grigio 12\nChardonnay 11'), [' ; Pinot Grigio ; 12', ' ; Chardonnay ; 11'])
})

test('a known food or drink heading ends the wine section', () => {
  const headings = [
    'On Tap', 'Taps', 'Bottles & Cans', 'Bottled', 'Brews', 'Local Craft', 'Lagers & Ales', 'Libations', 'Mixed Drinks',
    'Signature Drinks', 'Specialty Drinks', 'Classics', 'Mules', 'Tapas', 'To Share', 'From the Sea', 'First Course',
    'Chef Specials', 'Land & Sea', 'Dessert', 'DESSERT', 'Sweets', 'Sweet Endings',
  ]
  for (const heading of headings) {
    assert.deepEqual(
      show(`Red Wine\nMeiomi Pinot Noir 14 52\n${heading}\nPaloma 14\nBlue Moon 8\nCoq au Vin 32\nAffogato 9`),
      [' ; Meiomi Pinot Noir ; 14 / 52'],
      heading,
    )
  }
})

test('the food, drink and shop headings of a restaurant menu end the wine section', () => {
  const headings = [
    'Charcuterie', 'CHARCUTERIE', 'Flatbreads', 'Primi', 'Secondi', 'Caviar', 'Crudo', 'Handhelds', 'Amari', 'Steaks', 'Oysters',
    'Boards', 'Toasts', 'Wood Fired', 'Butcher\'s Block', 'Garde Manger', 'Antipasti', 'Contorni', 'Dolci', 'Aperitivi', 'Aperitivo',
    'Extras', 'Add Ons', 'Add-Ons', 'Kids', 'For the Kids', 'Kids Menu', 'Merchandise', 'Retail', 'Gift Cards', 'Cheese Board',
    'Cheese & Charcuterie', 'Caviar & Crudo', 'Raw Bar', 'From the Grill', 'Small Plates', 'Large Plates', 'Entrées', 'Sushi',
    'Sashimi & Nigiri', 'Tacos', 'Bar Snacks', 'Nibbles', 'Zero Proof', 'Non-Alcoholic', 'Spirit Free', 'Digestivi', 'Grappa',
    'Vermouth', 'Single Malts', 'N/A Beverages', 'Frozen', 'Kombucha', 'Sake', 'Cider',
  ]
  const items = ['Mortadella 12', 'Margherita 16', 'The Classic 18', 'Kumamoto 24', 'Porterhouse 98']
  for (const heading of headings) {
    assert.deepEqual(
      show(['Red Wine', 'Meiomi Pinot Noir 14 52', heading, ...items].join('\n')),
      [' ; Meiomi Pinot Noir ; 14 / 52'],
      heading,
    )
  }
})

test('a heading made of wine words keeps the wine section', () => {
  const headings = [
    'Port', 'Sherry', 'Madeira', 'Champagne', 'Sparkling', 'Sparkling & Champagne', 'Rosé', 'Bubbles', 'Dessert Wine', 'Fortified',
    'Sweet Wines', 'Reserve', 'Half Bottles', 'Burgundy', 'Napa Valley', 'Pinot Noir', 'White', 'France', 'Large Format',
  ]
  for (const heading of headings) {
    assert.deepEqual(
      show(['Red Wine', 'Meiomi Pinot Noir 14', heading, 'Silver Oak 160'].join('\n')),
      [' ; Meiomi Pinot Noir ; 14', ' ; Silver Oak ; 160'],
      heading,
    )
  }
  for (const name of ['Bread & Butter Chardonnay', 'Oyster Bay Sauvignon Blanc', 'Honey Moon Viognier', 'Butcher\'s Block Shiraz']) {
    assert.deepEqual(show(`${name} 12`), [` ; ${name} ; 12`], name)
  }
})

test('food under a heading the reader does not know is not read as wine', () => {
  // From the QA tests. Don't add these to the heading words: they pass by being unknown.
  const sections: [string, ...string[]][] = [
    ['Wings', 'Buffalo 14', 'Carolina Gold 14'],
    ['Sliders', 'The Original 13', 'Nashville 14'],
    ['Nachos', 'Loaded 15', 'Supreme 16'],
    ['Salads', 'Cobb 15', 'Caesar 13'],
    ['House Favorites', 'Meatloaf 19', 'Pot Pie 18'],
    ['Fajitas', 'Carnitas 21', 'Trio 24'],
    ['BBQ', 'Burnt Ends 22', 'Pulled Pork 18'],
    ['From the Smoker', 'Burnt Ends 22'],
    ['Insalate', 'Caprese 15', 'Rucola 13'],
    ['Stuzzichini', 'Arancini 12', 'Suppli 11'],
    ['Pizze Rosse', 'Diavola 18', 'Marinara 14'],
    ['Carne', 'Tagliata 36', 'Saltimbocca 30'],
    ['Pesce', 'Branzino 38', 'Orata 34'],
    ['Risotti', 'Milanese 26'],
    ['Plats Principaux', 'Steak Frites 34', 'Coq au Vin 29'],
    ['Les Entrées', 'Escargots 16', 'Terrine 15'],
    ['Plats du Jour', 'Cassoulet 32'],
    ['Tartines', 'Croque Madame 17'],
    ['Salades', 'Niçoise 22', 'Lyonnaise 16'],
    ['Prime Cuts', 'Kansas City Strip 62', 'Tomahawk 140'],
    ['Potatoes', 'Au Gratin 13', 'Lyonnaise 12'],
    ['Seafood Tower', 'The Grand 120', 'The Petit 65'],
    ['Surf & Turf', 'The Admiral 89'],
    ['Tinned Fish', 'Ortiz Bonito 18', 'Matiz Sardines 14'],
    ['Conservas', 'Ramon Pena Mussels 19'],
    ['Cured Meats', 'Coppa 13', 'Bresaola 15'],
    ['Eggs', 'Florentine 18', 'Shakshuka 17'],
    ['Benedicts', 'Classic 17', 'Crab Cake 22'],
    ['Bloody Marys', 'The Classic 13', 'Bacon Mary 15'],
    ['Pancakes & Waffles', 'Buttermilk Stack 14', 'Belgian 15'],
  ]
  for (const [heading, ...items] of sections) {
    for (const printed of [heading, heading.toUpperCase()]) {
      assert.deepEqual(
        show(['Red Wine', 'Meiomi Pinot Noir 14 52', printed, ...items].join('\n')),
        [' ; Meiomi Pinot Noir ; 14 / 52'],
        printed,
      )
    }
  }
})

test('under an unknown sub-heading, only lines with their own wine signal are read (accepted limit, #522)', () => {
  const headings = [
    'Special Selection', 'Left Bank', 'LEFT BANK', 'Staff Picks', 'STAFF PICKS', 'Staff Favorites', 'Cellar Selections',
    'From the Cellar', 'Captain\'s List', 'Big & Bold', 'Light & Crisp', 'Splurge', 'Library Releases', 'Around the World',
    'Stags Leap District', 'Penfolds', 'PENFOLDS', 'Ridge', 'Cornas', 'Morgon', 'Vacheron', 'Vieux Village', 'Cellar', 'Flights',
  ]
  // Skipped: a brand alone, or a grape alone.
  const skipped = ['The Prisoner 75', 'Far Niente 140', 'Silver Oak 160', 'Insignia 340', 'Merlot 11']
  for (const heading of headings) {
    assert.deepEqual(
      show(['White Wine', 'Meiomi Chardonnay 14 52', heading, ...skipped, 'Franz Keller Merlot 62', '2019 Guy Amiot et Fils 245'].join('\n')),
      [' ; Meiomi Chardonnay ; 14 / 52', ' ; Franz Keller Merlot ; 62', '2019 ; Guy Amiot et Fils ; 245'],
      heading,
    )
  }
  // The next wine heading opens the section again.
  assert.deepEqual(show('White Wine\nStaff Picks\nSilver Oak 160\nRed Wine\nInsignia 340'), [' ; Insignia ; 340'])
})

test('a bare number pair is never made into a vintage, even where the list prints short years', () => {
  const years = 'CHABLIS Domaine du Colombier ’22 26\nSANCERRE Vacheron ’21 30\n'
  const pairs = ['Meiomi Pinot Noir, California 12 18', 'La Marca Prosecco 11 16', 'Kim Crawford Sauvignon Blanc 14 20', 'Josh Cellars Cabernet 13 19']
  for (const line of pairs) {
    const [, name, glass, bottle] = line.match(/^(.+) (\d+) (\d+)$/)!
    assert.deepEqual(show(years + line).slice(2), [` ; ${name} ; ${glass} / ${bottle}`], line)
  }
  // A printed dot or leader dots after the number still make it the year.
  assert.deepEqual(show(`${years}BOURGOGNE Pinot Noir Lapalus 21. 22`).slice(2), ['2021 ; BOURGOGNE Pinot Noir Lapalus ; 22'])
  assert.deepEqual(show(`${years}POUILLY-FUME Bardin 21... 24`).slice(2), ['2021 ; POUILLY-FUME Bardin ; 24'])
})

test('a producer named with a food or notice word is read when the line prints a grape', () => {
  assert.deepEqual(show('Bread & Butter Chardonnay 12 44'), [' ; Bread & Butter Chardonnay ; 12 / 44'])
  assert.deepEqual(show('Honey Moon Viognier 9 32'), [' ; Honey Moon Viognier ; 9 / 32'])
  assert.deepEqual(show('Open Claim Chardonnay 2019 88'), ['2019 ; Open Claim Chardonnay ; 88'])
  assert.deepEqual(show('Peach Canyon Cabernet, Paso Robles 60'), [' ; Peach Canyon Cabernet, Paso Robles ; 60'])
  assert.deepEqual(show('Our Daily Red Blend, California 11 / 42'), [' ; Our Daily Red Blend, California ; 11 / 42'])
})

test('pour labels joined to a price, and two years', () => {
  assert.deepEqual(show('Sterling Napa Cabernet 18gl 70btl'), [' ; Sterling Napa Cabernet ; 18 / 70'])
  assert.deepEqual(show('Daou Cabernet, Paso Robles 6oz 16 9oz 23 btl 62'), [' ; Daou Cabernet, Paso Robles ; 16 / 23 / 62'])
  assert.deepEqual(show('Domaine Vacheron Sancerre 2021 / 2022 95'), ['2021 ; Domaine Vacheron Sancerre ; 95'])
})

test('no saved name is a place code, a fragment or starts with punctuation', () => {
  const code = /^(?:[A-Z]{2,3}|[\p{L} ]*(?:Valley|County|Coast|Hills),? [A-Z]{2,3})$/u
  let saved = 0
  for (const list of lists) {
    for (const match of matchMenu(list.text, [])) {
      const { name, winery } = menuMatchToWishlist(match)
      const where = `${list.id}: "${name}" by "${winery}"`
      saved++
      assert.match(name, /^[\p{L}\p{N}]/u, where)
      assert.ok(wordsOf(name).replace(/ /g, '').length >= 3, where)
      // A place and nothing else, unless that is all the line printed.
      if (winery) assert.doesNotMatch(name, code, where)
      // Nothing the card showed is lost.
      assert.equal(wordsOf(`${winery} ${name}`), wordsOf(`${match.winery ?? ''} ${match.wineName ?? ''}`), where)
      assert.equal(menuMatchToTriedDraft(match).name, name)
    }
  }
  assert.equal(saved, 250)
})

test('the producer is split from the wine, not from its place', () => {
  const save = (name: string, winery?: string) => {
    const match: MenuMatch = { line: name, winery, wineName: name, vintage: '', price: null, score: 50, reasons: [] }
    const wine = menuMatchToWishlist(match)
    return [wine.winery, wine.name]
  }
  const card = 'Duckhorn Cabernet Sauvignon - Napa Valley, CA'
  assert.deepEqual(save(card), ['', card])
  assert.deepEqual(save('Radovič Terrano ‘Raro,’ Carso ITA'), ['', 'Radovič Terrano ‘Raro,’ Carso ITA'])
  assert.deepEqual(save('Kendall Jackson, Chardonnay, Sonoma, CA'), ['Kendall Jackson', 'Chardonnay, Sonoma, CA'])
  assert.deepEqual(save('Chablis, Domaine Grossot'), ['', 'Chablis, Domaine Grossot'])
  // As before: a producer, then the wine, even when the wine is an appellation.
  assert.deepEqual(save('Brovia, Barolo'), ['Brovia', 'Barolo'])
  assert.deepEqual(save('Domaine Vacheron, Sancerre'), ['Domaine Vacheron', 'Sancerre'])
  assert.deepEqual(save('E. Guigal, Côtes du Rhône'), ['E. Guigal', 'Côtes du Rhône'])
  assert.deepEqual(save('Joseph Phelps, Insignia, CA'), ['Joseph Phelps', 'Insignia, CA'])
  assert.deepEqual(save('Marchesi di Barolo Barolo Riserva'), ['Marchesi di Barolo', 'Barolo Riserva'])
  // The AI scan sends the producer on its own, and that is never touched.
  assert.deepEqual(save('CA', 'Duckhorn'), ['Duckhorn', 'CA'])
})
