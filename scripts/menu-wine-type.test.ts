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

test('basic scan: Champagne, Sparkling and Rosé headings end at the next region, and never beat a grape on the line', () => {
  const saved = (text: string) => Object.fromEntries(matchMenu(text, []).map((match) => [match.scanned.name, menuMatchToWishlist(match).type]))
  assert.deepEqual(
    saved(
      'CHAMPAGNE\n2012 Dom Perignon 390\nBURGUNDY\n2019 Domaine Roulot, Les Tillets 290\n2018 Domaine Dujac, Morey 310\nCALIFORNIA\n2018 Ridge Monte Bello 280\n2019 Kistler Chardonnay 140\n2017 Caymus Cabernet Sauvignon 190',
    ),
    {
      'Dom Perignon': 'Sparkling',
      'Domaine Roulot, Les Tillets': null,
      'Domaine Dujac, Morey': null,
      'Ridge Monte Bello': null,
      'Kistler Chardonnay': 'White',
      'Caymus Cabernet Sauvignon': 'Red',
    },
  )
  assert.deepEqual(saved('SPARKLING\n2015 Schramsberg Estate 90\nFRANCE\n2019 Domaine Dujac 200\nITALY\n2016 Tenuta Ornellaia 300'), {
    'Schramsberg Estate': 'Sparkling',
    'Domaine Dujac': null,
    'Tenuta Ornellaia': null,
  })
  assert.deepEqual(saved('ROSÉ\n2022 Miraval Estate 60\nNAPA VALLEY\n2019 Opus One 400\nSONOMA\n2019 Hirsch Estate 90'), {
    'Miraval Estate': 'Rosé',
    'Opus One': null,
    'Hirsch Estate': null,
  })
  // Right under "Sparkling", a grape that says otherwise leaves it open: the still wines' heading can be lost.
  const disputed = 'SPARKLING\n2022 Domaine Tempier, Mourvèdre 90\n2022 Schramsberg Estate 60'
  assert.deepEqual(saved(disputed), { 'Domaine Tempier, Mourvèdre': null, 'Schramsberg Estate': 'Sparkling' })
  assert.equal(menuMatchTaste(matchMenu(disputed, []).find((match) => match.line.includes('Tempier'))!), null)
  // White and Red carry on past a region.
  assert.deepEqual(saved('WHITE WINES\n2021 Domaine Roulot 90\nBURGUNDY\n2020 Domaine Leflaive 120'), { 'Domaine Roulot': 'White', 'Domaine Leflaive': 'White' })
})

test('basic scan: a Rosé heading directly above a wine is trusted over a grape rosé is made from', () => {
  const saved = (text: string) => Object.fromEntries(matchMenu(text, []).map((match) => [match.scanned.name, menuMatchToWishlist(match).type]))
  assert.deepEqual(
    saved(
      'ROSÉ\n2022 Domaine Tempier, Mourvèdre 90\n2022 Domaine Trinquevedel, Grenache 55\n2022 Lucien Crochet Pinot Noir, Sancerre 60\n2022 Chateau Estate, Grenache Syrah Cinsault 40',
    ),
    {
      'Domaine Tempier, Mourvèdre': 'Rosé',
      'Domaine Trinquevedel, Grenache': 'Rosé',
      'Lucien Crochet Pinot Noir, Sancerre': 'Rosé',
      'Chateau Estate, Grenache Syrah Cinsault': 'Rosé',
    },
  )
  // Any other red cue, or a white one, leaves it open: the next section's heading can be lost.
  for (const name of [
    'Caymus Cabernet Sauvignon',
    'Caparzo Sangiovese',
    'Chateau Estate, Grenache Cabernet',
    'Domaine Pavelot Pinot Noir, Volnay',
    'Vacheron Pinot Noir, Sancerre Rouge',
    'Trimbach Pinot Gris',
    'Kistler Chardonnay',
    'Tablas Creek Grenache Blanc',
  ]) {
    assert.deepEqual(saved(`ROSÉ\n2022 ${name} 90`), { [name]: null }, name)
  }
  // It still ends at the next region heading.
  assert.deepEqual(saved('ROSÉ\n2022 Domaine Tempier, Mourvèdre 90\nNAPA VALLEY\n2019 Caymus Cabernet Sauvignon 190\n2019 Opus One 400'), {
    'Domaine Tempier, Mourvèdre': 'Rosé',
    'Caymus Cabernet Sauvignon': 'Red',
    'Opus One': null,
  })
})

test('basic scan: a two-column page read straight across does not turn reds and whites into Rosé', () => {
  // As the app's text reader returned one list page: the red and white headings were merged into wine lines.
  const page = [
    'ROSE',
    'Louis Latour, Gevrey-Chambertin, FFaNCe, 2022..........wrerne snes 245',
    "Domaine Bitouzet-Prieur, Volnay Mitans, Premier Cru, France, 2020............o..cwrvrrnrrns 270",
    'Trimbach, Pinot Gris, RESEIVe, France, 2017... wrens 74',
    'Masi, AMarone Classico, Italy, 2019... 152',
    'Selbach, Riesling, GErMany, 2023 .......msessnsssnesse 40',
  ].join('\n')
  const types = matchMenu(page, []).map((match) => menuMatchToWishlist(match).type)
  assert.deepEqual(types, [null, null, null, null, null])
})

test('basic scan: one wine under a grape heading never takes the heading before it', () => {
  assert.deepEqual(
    basic('CHARDONNAY\n2021 Kistler Estate 90\n2020 Rombauer Carneros 80\nPINOT NOIR\n2019 Belle Glos, Clark & Telephone 95\nMALBEC\n2020 Catena, Mendoza 60'),
    { 'Kistler Estate': 'White', 'Rombauer Carneros': 'White', 'Belle Glos, Clark & Telephone': null, 'Catena, Mendoza': null },
  )
  assert.deepEqual(basic('WHITE WINES\n2021 Kistler Estate 90\nPINOT NOIR\n2019 Belle Glos Estate 95'), { 'Kistler Estate': 'White', 'Belle Glos Estate': null })
  assert.deepEqual(basic('RED WINES\n2021 Opus One 450\nMALBEC\n2020 Catena Estate 60'), { 'Opus One': 'Red', 'Catena Estate': 'Red' })
})

test('basic scan: a column label is not a heading, and does not end one', () => {
  for (const label of ['GLASS BOTTLE', 'Glass | Bottle', '5oz 8oz btl', '6oz 9oz', 'BOTTLE']) {
    assert.deepEqual(basic(`WHITE WINES\n${label}\n2021 Domaine Roulot 14 52\n2020 Domaine Leflaive 16 60`), { 'Domaine Roulot': 'White', 'Domaine Leflaive': 'White' }, label)
    assert.deepEqual(basic(`PINOT NOIR\n${label}\n2021 Littorai Estate 14 52\n2020 Hirsch Estate 16 60`), { 'Littorai Estate': 'Red', 'Hirsch Estate': 'Red' }, label)
  }
  assert.deepEqual(basic('WHITE WINES\n2021 Domaine Roulot 90\nBOTTLES\n2019 Opus One 450'), { 'Domaine Roulot': 'White', 'Opus One': null })
})

test('basic scan: Orange County is a place', () => {
  assert.deepEqual(basic('ORANGE COUNTY\n2021 Domaine Roulot 90\n2019 Opus One 450'), { 'Domaine Roulot': null, 'Opus One': null })
  assert.deepEqual(basic('ORANGE WINES\n2021 Domaine Roulot 90'), { 'Domaine Roulot': 'Orange' })
})

test('a colour or a place in a name does not beat the grape or a section that agrees with it', () => {
  assert.equal(typeOf({ name: 'Terre Rouge Viognier', type: 'White' }), 'White')
  assert.equal(typeOf({ name: 'Monte Rosso Semillon', type: 'White' }), 'White')
  assert.equal(typeOf({ name: 'Port Phillip Bay, Pinot Noir', type: 'Red' }), 'Red')
  assert.equal(typeOf({ name: 'Pintas', region: 'Porto, Douro', type: 'Red' }), 'Red')
  check({
    'Terre Rouge Viognier': 'White',
    'Monte Rosso Semillon': 'White',
    'Port Phillip Bay, Pinot Noir': 'Red',
    'Donnafugata, Marsala': null,
    'Château de Meursault, Beaune Grèves': null,
    'Château de Meursault, Meursault': 'White',
    // What the words are really for still counts.
    'Florio Marsala Superiore': 'Fortified',
    'Taylor Fladgate Vintage Port': 'Fortified',
    'Kopke, Porto': 'Fortified',
    'Pinot Noir Blanc, Anywhere': 'White',
    'Vacheron, Sancerre Rouge': 'Red',
  })
  assert.equal(typeOf({ name: 'Taylor Fladgate Vintage Port', type: 'Red' }), 'Fortified')
})

test('the save form never assumes red while the type is unknown', () => {
  const form = readFileSync('src/components/WineForm.tsx', 'utf8')
  assert.doesNotMatch(form, /\?\? 'Red'/)
  assert.match(form, /type \? lookupTaste\(varietal, name, type\) : \{ taste: \{\}, basedOn: '' \}/)
  assert.match(form, /Pick a type to see its typical profile/)
  assert.match(form, /Check the menu or label, or ask the staff\./)
  assert.match(readFileSync('src/components/VarietalSelect.tsx', 'utf8'), /wineType \? varietalsForType\(wineType\) : WINE_VARIETAL_OPTIONS/)
})

test('the menu prompt asks for grape, region and type, and never for headings as wines', () => {
  const source = readFileSync('supabase/functions/scan-menu/index.ts', 'utf8')
  const prompt = source.match(/const MENU_PROMPT = `([\s\S]*?)`/)![1]!
  for (const field of ['varietal', 'region', 'type']) assert.match(prompt, new RegExp(`"${field}":`))
  assert.match(prompt, /Use the section heading the wine sits under/)
  assert.match(prompt, /never guess/)
  assert.match(prompt, /Section headings are never wines: do not return them/)
})
