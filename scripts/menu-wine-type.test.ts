import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { matchMenu, matchParsedMenuWines, parseMenuWines, type MenuMatch, type ParsedMenuWine } from '../src/menuMatch.ts'
import { hasType, menuMatchTaste, menuMatchToTriedDraft, menuMatchToWishlist } from '../src/lib/wishlist.ts'

/** A menu wine's type comes from its line or its heading, and is unknown otherwise, never Red (#537). */

const scan = (wine: Partial<ParsedMenuWine> & { name: string }): MenuMatch =>
  matchParsedMenuWines([{ vintage: '2021', price: '$60', ...wine }], [])[0]!
const typeOf = (wine: string | (Partial<ParsedMenuWine> & { name: string })) =>
  menuMatchToWishlist(scan(typeof wine === 'string' ? { name: wine } : wine)).type
const check = (cases: Record<string, unknown>) => {
  for (const [name, type] of Object.entries(cases)) assert.equal(typeOf(name), type, name)
}
const basic = (text: string) => Object.fromEntries(parseMenuWines(text).map((wine) => [wine.name, wine.type ?? null]))

test('a wine nothing says the type of stays unknown, on the card and when saved', () => {
  for (const name of ['Opus One', 'Ridge, Monte Bello', 'Domaine Roulot', 'Kistler, Sonoma Coast']) {
    const match = scan({ name })
    assert.equal(menuMatchToWishlist(match).type, null, name)
    assert.equal(menuMatchToTriedDraft(match).type, null, name)
    assert.equal(menuMatchTaste(match), null, `${name}: no taste line`)
    assert.deepEqual(menuMatchToTriedDraft(match).taste, {})
    assert.equal(hasType(menuMatchToWishlist(match)), false)
    assert.doesNotMatch(JSON.stringify(match), /\bred\b/i)
  }
})

test('places that are white are White, unless the line says otherwise', () => {
  check({
    'Vacheron, Sancerre': 'White',
    'CHABLIS 1ER CRU, Raveneau': 'White',
    'Guigal Condrieu': 'White',
    'Roulot, Meursault': 'White',
    'Pieropan Soave Classico': 'White',
    'POUILLY FUME Ladoucette': 'White',
    'Leflaive, Puligny-Montrachet': 'White',
    'Vacheron, Sancerre Rouge': 'Red',
    'Vacheron, Sancerre Rosé': 'Rosé',
    'Vacheron, Sancerre, Pinot Noir': 'Red',
  })
})

test('places that make both colours are not guessed, nor given a red taste', () => {
  for (const name of ['Muga, Rioja', 'Ramonet, Chassagne-Montrachet', 'Drouhin, Beaune', 'Chave, Hermitage', 'Szepsy, Tokaji', 'Haut-Bailly, Pessac-Léognan', 'Lapierre, Beaujolais']) {
    assert.equal(typeOf(name), null, name)
    assert.equal(menuMatchTaste(scan({ name })), null, name)
  }
  assert.equal(menuMatchTaste(scan({ name: 'Muga, Rioja', type: 'Red' }))!.basedOn, 'Rioja')
  assert.equal(menuMatchTaste(scan({ name: 'Muga, Rioja Blanco' }))!.basedOn, 'White wines')
})

test('one-colour red places, grapes and styles', () => {
  check({
    'Vietti Barolo': 'Red',
    'Guigal, Côte-Rôtie': 'Red',
    'Ch. Figeac, St. Emilion': 'Red',
    'Tablas Creek, Grenache Blanc': 'White',
    'Merry Edwards, Late Harvest Sauvignon Blanc': 'Dessert',
    'Billecart-Salmon Brut Rosé': 'Sparkling',
    'Raventós, Cava Rosado': 'Sparkling',
    'Ridge Three Valleys Red, Sonoma': 'Red',
    'Pinot Noir / Chardonnay, Anywhere': null,
  })
})

test('whole words, and names that hold a colour, a place or a style', () => {
  check({
    'Cascina delle Rose, Barbaresco': 'Red',
    'CASCINA DELLE ROSE TRE STELLE': null,
    'Poderi Colla Bussia Dardi le Rose': null,
    'Rose & Arrow Hopewell Hills': null,
    'Rose Rock Zephirine': null,
    'MIRAVAL ROSE': 'Rosé',
    'Sparkling Rose, Languedoc': 'Sparkling',
    'Cavallotto Vignolo': null,
    'Porter Creek, Russian River Valley': null,
    'Niepoort Coche, Portugal': null,
    'Hedges, Red Mountain': null,
    'Red Car, Chardonnay': 'White',
    'Giuseppe Cortese, Barbaresco': 'Red',
    'Marchesi di Barolo, Gavi': 'White',
    "Domaine de la Grand'Cour, Champagne, Fleurie": 'Red',
  })
  // A producer the scan names on its own never gives a colour or a style.
  assert.equal(typeOf({ winery: 'Cascina delle Rose', name: 'Tre Stelle' }), null)
  assert.equal(typeOf({ winery: 'White Rock', name: 'Claret Reserve' }), 'Red')
  // Portugal isn't Port on the taste line either.
  assert.equal(menuMatchTaste(scan({ name: 'Niepoort Coche, Portugal', type: 'White' }))!.basedOn, 'White wines')
})

test('a blurb is not a colour', () => {
  assert.equal(typeOf({ name: 'Domaine Roulot', description: 'White peach, rose petals and a red apple finish, aged in port barrels' }), null)
  assert.equal(typeOf({ name: 'Leviathan', description: 'Cabernet Sauvignon, Napa Valley' }), 'Red')
})

test('the type the AI scan returns is used, and the line can correct it', () => {
  assert.equal(typeOf({ winery: 'Kistler', name: 'Les Noisetiers', type: 'White', varietal: 'Chardonnay' }), 'White')
  assert.equal(menuMatchTaste(scan({ winery: 'Kistler', name: 'Les Noisetiers', type: 'White', varietal: 'Chardonnay' }))!.basedOn, 'Chardonnay')
  assert.equal(typeOf({ winery: 'Vacheron', name: 'Belle Dame', region: 'Sancerre' }), 'White')
  assert.equal(typeOf({ name: 'Whispering Angel', type: 'Rosé', varietal: 'Grenache' }), 'Rosé')
  assert.equal(typeOf({ name: 'Schramsberg', type: 'Sparkling', varietal: 'Chardonnay' }), 'Sparkling')
  assert.equal(typeOf({ name: 'Caymus Cabernet Sauvignon', type: 'White' }), 'Red')
  // Not one of the app's types: ignored.
  for (const type of ['Rouge', '', null, 'constructor']) assert.equal(typeOf({ name: 'Opus One', type }), null)
})

test('the older scan-menu, without the new fields, still works', () => {
  assert.equal(typeOf({ winery: 'Vacheron', name: 'Sancerre', description: undefined }), 'White')
  assert.equal(typeOf({ winery: 'Opus One', name: 'Opus One' }), null)
  // The shelf scan has always put the type last in its description.
  assert.equal(typeOf({ winery: 'Kistler', name: 'Estate', description: 'Sonoma · White' }), 'White')
  assert.equal(typeOf({ winery: 'Kistler', name: 'Estate', description: 'Sonoma' }), null)
})

test('the new fields do not change a score yet: that is the second pull request', () => {
  const plain = scan({ name: 'Kistler Les Noisetiers' })
  const typed = scan({ name: 'Kistler Les Noisetiers', type: 'White', varietal: 'Chardonnay', region: 'Sonoma' })
  assert.deepEqual([typed.score, typed.reasons, typed.fallback], [plain.score, plain.reasons, plain.fallback])
})

test('basic scan: a colour heading reaches the wines under it, until the next one', () => {
  assert.deepEqual(
    basic('WHITE WINES\n2021 Domaine Roulot 90\nBURGUNDY\n2020 Domaine Leflaive 120\nRED WINES\n2019 Opus One 450\n2018 Caymus Estate 160\nCOCKTAILS\n2019 Ridge Estate Merlot 80'),
    { 'Domaine Roulot': 'White', 'Domaine Leflaive': 'White', 'Opus One': 'Red', 'Caymus Estate': 'Red', 'Ridge Estate Merlot': null },
  )
  const [match] = matchMenu('WHITE WINES\n2021 Domaine Roulot 90', [])
  assert.equal(menuMatchToWishlist(match!).type, 'White')
})

test('basic scan: grape and place headings count inside a colour, and end with the next', () => {
  assert.deepEqual(
    basic('CHARDONNAY\n2021 Kistler Estate 90\n2020 Aubert Estate 120\nPINOT NOIR\n2019 Littorai Estate 95\n2018 Hirsch Estate 85\nCALIFORNIA\n2017 Ridge Estate 75\n2017 Heitz Estate 70'),
    { 'Kistler Estate': 'White', 'Aubert Estate': 'White', 'Littorai Estate': 'Red', 'Hirsch Estate': 'Red', 'Ridge Estate': null, 'Heitz Estate': null },
  )
})

test('basic scan: mixed headings and shared lines give no type', () => {
  assert.deepEqual(basic('WHITE & ROSÉ\n2021 Domaine Tempier 90'), { 'Domaine Tempier': null })
  assert.deepEqual(basic('RED WINES\n2021 Opus One 450\nHALF BOTTLES\n2021 Domaine Roulot 90'), { 'Opus One': 'Red', 'Domaine Roulot': null })
  assert.deepEqual(basic('WHITE WINES\n2021 Domaine Roulot $90   2019 Opus One $450'), { 'Domaine Roulot': null, 'Opus One': null })
})

test('basic scan: a place printed under a wine is not a heading for the next', () => {
  assert.deepEqual(
    basic('2021 Vacheron Estate 90\nSancerre\n2019 Opus One 450\nNapa Valley\n2020 Trimbach Estate 60\nChablis, France\n2018 Heitz Estate 80\n2018 Caymus Estate 85'),
    { 'Vacheron Estate': null, 'Opus One': null, 'Trimbach Estate': null, 'Heitz Estate': null, 'Caymus Estate': null },
  )
})

test('the menu prompt asks for grape, region and type, and never for headings as wines', () => {
  const source = readFileSync('supabase/functions/scan-menu/index.ts', 'utf8')
  const prompt = source.match(/const MENU_PROMPT = `([\s\S]*?)`/)![1]!
  for (const field of ['varietal', 'region', 'type']) assert.match(prompt, new RegExp(`"${field}":`))
  assert.match(prompt, /Use the section heading the wine sits under/)
  assert.match(prompt, /never guess/)
  assert.match(prompt, /Section headings are never wines: do not return them/)
})
