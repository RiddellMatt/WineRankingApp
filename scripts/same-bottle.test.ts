import assert from 'node:assert/strict'
import test from 'node:test'
import { createServer, type ViteDevServer } from 'vite'
import type { MenuMatch } from '../src/menuMatch.ts'
import type { Wine } from '../src/types.ts'

/** "In your cellar" only for the wine that is in the cellar (#404). */

const server: ViteDevServer = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' })
const menu = await server.ssrLoadModule('/src/menuMatch.ts')
const { LOVED_WINES } = await server.ssrLoadModule('/src/lib/lovedWines.ts')
const { menuMatchShareInput } = await server.ssrLoadModule('/src/lib/menuShare.ts')
const pours = await server.ssrLoadModule('/src/lib/winePours.ts')
const { predictScore } = await server.ssrLoadModule('/src/lib/predictScore.ts')

test.after(async () => {
  await server.close()
})

let id = 0
function wine(winery: string, name: string, extra: Partial<Wine> = {}): Wine {
  id += 1
  return {
    id: String(id), name, winery, vintage: null, type: 'Red', varietal: '', region: '', price: null,
    ratingEnjoyment: 9, ratingScale: 10, rating: 9, notes: '', purchasedAt: '', taste: {}, status: 'tried', addedAt: id, ...extra,
  }
}

function scan(cellar: Wine[], winery: string, name: string, vintage = ''): MenuMatch {
  return menu.matchParsedMenuWines([{ vintage, winery, name, price: null }], cellar, 'taste_first')[0]
}

const claimsCellar = (match: MenuMatch) => match.reasons.some((reason) => reason.startsWith('In your cellar'))

/** "winery | name", with — for no winery. */
function pair(text: string): [string, string] {
  const [winery, name] = text.split(' | ')
  return [winery === '—' ? '' : winery!, name!]
}

/** The colour and region a person would have saved, where the wine isn't a red or the name leaves the place out. */
const SAVED: Record<string, Partial<Wine>> = {
  'Kendall-Jackson | Chardonnay': { type: 'White', region: 'California, USA' },
  'Cloudy Bay | Sauvignon Blanc': { type: 'White', region: 'Marlborough, New Zealand' },
  'Château Ste. Michelle | Riesling': { type: 'White', region: 'Washington, USA' },
  'Moët & Chandon | Brut Impérial': { type: 'Sparkling', region: 'Champagne, France' },
  'Veuve Clicquot | Brut': { type: 'Sparkling', region: 'Champagne, France' },
  'Louis Jadot | Pouilly Fuissé': { type: 'White', region: 'Burgundy, France' },
  'Domaine Leflaive | Puligny-Montrachet': { type: 'White', region: 'Burgundy, France' },
}

const MUST_MATCH: [string, string][] = [
  ['— | Caymus Cabernet Sauvignon', 'Caymus | Cabernet Sauvignon'],
  ['Caymus | Cabernet Sauvignon', '— | Caymus Cab Sauv'],
  ['Kendall-Jackson | Chardonnay', 'Kendall Jackson | Chardonnay'],
  ['Catena | Malbec', 'Catena Zapata | Malbec'],
  ['Domaine Drouhin | Pinot Noir', 'Drouhin | Pinot Noir'],
  ['Cloudy Bay | Sauvignon Blanc', '— | Cloudy Bay Sauvignon Blanc'],
  ['Ridge | Geyserville', '— | Ridge Geyserville Zinfandel'],
  ['Château Ste. Michelle | Riesling', 'Chateau Ste Michelle | Riesling'],
  ['Moët & Chandon | Brut Impérial', 'Moet et Chandon | Brut Imperial'],
  ['Veuve Clicquot | Brut', 'Veuve Clicqout | Brut'],
  ['Louis Jadot | Pouilly Fuissé', 'Louis Jadot | Pouilly-Fuisse'],
  ['Jordan | Cabernet Sauvignon', 'Jordan | Cabernet Sauvignon Alexander Valley'],
  ['Opus One | Opus One', '— | Opus One'],
  ['Château Margaux | Margaux', '— | Chateau Margaux'],
  ['— | The Prisoner', 'The Prisoner Wine Company | Red Blend'],
  ['Marchesi di Barolo | Barolo Cannubi', 'Marchesi di Barolo | Barolo Cannubi'],
]

const MUST_NOT_MATCH: [string, string][] = [
  ['— | Caymus Cabernet Sauvignon', 'Silver Oak | Cabernet Sauvignon'],
  ['Caymus | Cabernet Sauvignon', 'Jordan | Cabernet Sauvignon'],
  ['— | Cabernet Sauvignon', 'Jordan | Cabernet Sauvignon'],
  ['— | Malbec', '— | Malbec'],
  ['— | Chianti', 'Ruffino | Chianti Classico'],
  ['Meiomi | Pinot Noir', 'La Crema | Pinot Noir'],
  ['Zuccardi | Valle de Uco Malbec', 'Salentein | Malbec'],
  ['Duckhorn | Napa Valley Merlot', 'Stags Leap | Napa Valley Cabernet'],
  ['La Crema | Pinot Noir', 'La Crema | Chardonnay'],
  ['Penfolds | Bin 389', 'Penfolds | Bin 28'],
  ['Château Margaux | Margaux', 'Château Palmer | Margaux'],
  ['Château Margaux | Margaux', '— | Margaux'],
  ['Caymus | Cabernet Sauvignon', 'Caymus | Special Selection Cabernet Sauvignon'],
  ['Domaine Leflaive | Puligny-Montrachet', 'Domaine Leflaive | Bourgogne Blanc'],
  ['Marchesi di Barolo | Barolo Cannubi', 'Pio Cesare | Barolo'],
  ['Antinori | Tignanello', 'Antinori | Villa Antinori Toscana'],
]

for (const [mine, theirs] of MUST_MATCH) {
  test(`same wine: ${mine} → ${theirs}`, () => {
    const match = scan([wine(...pair(mine), SAVED[mine])], ...pair(theirs))
    assert.equal(match.score, 90)
    assert.deepEqual(match.reasons, ['In your cellar — you rated it 9/10'])
    assert.ok(match.cellarWine)
  })
}

for (const [mine, theirs] of MUST_NOT_MATCH) {
  test(`different wine: ${mine} → ${theirs}`, () => {
    const match = scan([wine(...pair(mine), SAVED[mine])], ...pair(theirs))
    assert.equal(claimsCellar(match), false)
    assert.equal(match.cellarWine, undefined)
  })
}

test('a different known vintage is named in the reason', () => {
  const cellar = [wine('Caymus', 'Cabernet Sauvignon', { vintage: 2019 })]
  const reason = (vintage: string, from = cellar) => scan(from, 'Caymus', 'Cabernet Sauvignon', vintage).reasons[0]
  assert.equal(reason('2021'), 'In your cellar — you rated the 2019 9/10')
  assert.equal(scan(cellar, 'Caymus', 'Cabernet Sauvignon', '2021').score, 90)
  assert.equal(reason('2019'), 'In your cellar — you rated it 9/10')
  assert.equal(reason('NV'), 'In your cellar — you rated it 9/10')
  assert.equal(reason('2021', [wine('Caymus', 'Cabernet Sauvignon')]), 'In your cellar — you rated it 9/10')
})

test('with several vintages in the cellar, the same one wins, then the last added', () => {
  const cellar = [
    wine('Caymus', 'Cabernet Sauvignon', { vintage: 2019, ratingEnjoyment: 7, rating: 7, addedAt: 300 }),
    wine('Caymus', 'Cabernet Sauvignon', { vintage: 2017, ratingEnjoyment: 8, rating: 8, addedAt: 100 }),
    wine('Caymus', 'Cabernet Sauvignon', { vintage: 2018, ratingEnjoyment: 6, rating: 6, addedAt: 200 }),
  ]
  for (const list of [cellar, [...cellar].reverse()]) {
    assert.equal(scan(list, 'Caymus', 'Cabernet Sauvignon', '2017').reasons[0], 'In your cellar — you rated it 8/10')
    assert.equal(scan(list, 'Caymus', 'Cabernet Sauvignon', '2021').reasons[0], 'In your cellar — you rated the 2019 7/10')
  }
})

test('a lookalike is scored on its grape and never says "In your cellar", shared or not', () => {
  const cellar = [wine('', 'Caymus Cabernet Sauvignon', { varietal: 'Cabernet Sauvignon' })]
  for (const winery of ['Silver Oak', 'Jordan']) {
    const match = scan(cellar, winery, 'Cabernet Sauvignon')
    assert.equal(match.score, 86)
    assert.deepEqual(match.reasons, ['You rated a Cabernet Sauvignon 9/10'])
    assert.doesNotMatch(JSON.stringify(menuMatchShareInput(match)), /In your cellar/)
  }
})

test('the menu description never makes a match', () => {
  const [match] = menu.matchParsedMenuWines(
    [{ vintage: '', winery: 'Silver Oak', name: 'Cabernet Sauvignon', price: null, description: 'If you like Caymus Cabernet Sauvignon' }],
    [wine('', 'Caymus Cabernet Sauvignon')],
  )
  assert.equal(claimsCellar(match), false)
})

test('a grape or place alone is not the same wine when one side has no producer', () => {
  const draft = (winery: string, name: string) => ({ id: 'draft', status: 'tried' as const, winery, name, vintage: null })
  const rated = [wine('Kim Crawford', 'Sauvignon Blanc'), wine('Meiomi', 'Pinot Noir')]
  for (const name of ['Cabernet Sauvignon', 'Chianti', 'Napa Valley Merlot', 'Rosé']) {
    for (const [mine, theirs] of [['', 'Jordan'], ['Jordan', '']] as const) {
      const cellar = [wine(mine, name), ...rated]
      assert.equal(pours.findCellarDuplicate(cellar, draft(theirs, name)), undefined, `${name}: duplicate`)
      assert.equal(pours.isInCellar(cellar, draft(theirs, name)), false, `${name}: button`)
      assert.equal(predictScore({ winery: theirs, name }, cellar, 'taste_first').alreadyRated, false, `${name}: score`)
    }
  }
  // A name of its own still finds the bottle when the producer is missing.
  const named = [wine('Antinori', 'Tignanello'), ...rated]
  assert.equal(pours.findCellarDuplicate(named, draft('', 'Tignanello'))?.id, named[0]!.id)
  assert.equal(pours.isInCellar(named, draft('', 'Tignanello')), true)
  assert.equal(predictScore({ name: 'Tignanello' }, named, 'taste_first').alreadyRated, true)
  // Saved twice under the same bare name is still caught by the import and the duplicate dialog,
  // but never labelled "In your cellar".
  const bare = [wine('', 'Malbec'), ...rated]
  assert.equal(pours.findCellarDuplicate(bare, draft('', 'Malbec'))?.id, bare[0]!.id)
  assert.equal(pours.isInCellar(bare, draft('', 'Malbec')), false)
})

test('basic scan lines follow the same rule', () => {
  for (const mine of [wine('Caymus', 'Cabernet Sauvignon'), wine('', 'Caymus Cabernet Sauvignon')]) {
    const lines = menu.matchMenu('2021 Silver Oak Cabernet Sauvignon 24\n2021 Caymus Cabernet Sauvignon 24', [mine], 'taste_first')
    assert.equal(lines.length, 2)
    for (const line of lines) assert.equal(claimsCellar(line), /Caymus/.test(line.line), line.line)
  }
})

test('another photo of the shelf brings in no false match', () => {
  const cellar = [wine('', 'Caymus Cabernet Sauvignon', { varietal: 'Cabernet Sauvignon' })]
  const photo = (winery: string) =>
    menu.matchParsedMenuWines([{ vintage: '', winery, name: 'Cabernet Sauvignon', price: null, description: 'Napa Valley · Red' }], cellar)
  const merged: MenuMatch[] = menu.mergeMenuMatches(photo('Caymus'), photo('Silver Oak'))
  assert.deepEqual(merged.map((m) => [m.winery, claimsCellar(m)]), [['Caymus', true], ['Silver Oak', false]])
})

/** The tried wines of the Pro test account (testdecanti), as saved. */
const TEST_ACCOUNT: Wine[] = [
  wine('Antinori', 'Tignanello', { vintage: 2020, region: 'Tuscany, Italy' }),
  wine('Biondi-Santi', 'Brunello di Montalcino', { vintage: 2016, region: 'Tuscany, Italy' }),
  wine('Catena Zapata', 'Malbec Reserva', { vintage: 2021, region: 'Mendoza, Argentina' }),
  wine('Chateau Montelena', 'Napa Chardonnay', { vintage: 2021, type: 'White', region: 'Napa Valley, USA' }),
  wine('Domaine Drouhin', 'Willamette Valley Pinot Noir', { vintage: 2021, region: 'Oregon, USA' }),
  wine('Domaine Trapet', 'Gevrey-Chambertin', { vintage: 2019, region: 'Burgundy, France' }),
  wine('Domäne Wachau', 'Grüner Veltliner Federspiel', { vintage: 2023, type: 'White', region: 'Wachau, Austria' }),
  wine('Dr. Loosen', 'Riesling Kabinett', { vintage: 2022, type: 'White', region: 'Mosel, Germany' }),
  wine('Felton Road', 'Central Otago Pinot Noir', { vintage: 2022, region: 'Central Otago, New Zealand' }),
  wine('Fontodi', 'Chianti Classico Riserva', { vintage: 2019, region: 'Tuscany, Italy' }),
  wine('Gramona Imperial', 'Cava Brut Nature', { vintage: 2017, type: 'Sparkling', region: 'Penedès, Spain' }),
  wine('Ken Forrester Old Vine', 'Chenin Blanc', { vintage: 2023, type: 'White', region: 'Stellenbosch, South Africa' }),
  wine('La Rioja Alta 904', 'Rioja Reserva', { vintage: 2015, region: 'Rioja, Spain' }),
  wine("Taylor's", 'Vintage Port', { vintage: 2011, type: 'Fortified', region: 'Douro, Portugal' }),
  wine("Torbreck Woodcutter's", 'Shiraz', { vintage: 2021, region: 'Barossa Valley, Australia' }),
  wine('Veuve Clicquot', 'Brut Yellow Label', { type: 'Sparkling', region: 'Champagne, France' }),
]

test("every wine in the person's own cellar is recognised, as two fields and as one", () => {
  const positives = MUST_MATCH.map(([mine]) => wine(...pair(mine), SAVED[mine]))
  const loved = LOVED_WINES.map((w: Wine) => wine(w.winery, w.name, { type: w.type, region: w.region }))
  const own = [...TEST_ACCOUNT, ...positives, ...loved]
  assert.equal(TEST_ACCOUNT.length, 16)
  for (const mine of own) {
    for (const [winery, name] of [[mine.winery, mine.name], ['', `${mine.winery} ${mine.name}`.trim()]] as const) {
      const match = scan([mine], winery, name)
      assert.equal(match.cellarWine?.id, mine.id, `${winery} | ${name}`)
      // In the whole cellar too, where another entry for the same wine may be the one shown.
      assert.ok(claimsCellar(scan(own, winery, name)), `${winery} | ${name} in the full cellar`)
    }
  }
})

test('the test account wines are not mistaken for each other', () => {
  for (const mine of TEST_ACCOUNT) {
    const match = scan(TEST_ACCOUNT, mine.winery, mine.name)
    assert.equal(match.cellarWine?.id, mine.id)
    const others = TEST_ACCOUNT.filter((other) => other.id !== mine.id)
    assert.equal(claimsCellar(scan(others, mine.winery, mine.name)), false, mine.name)
  }
})

test('colour, spelling and short numbers', () => {
  const same = (mine: Wine, theirs: string) => claimsCellar(scan([mine], ...pair(theirs)))
  const angel = wine('Château d’Esclans', 'Whispering Angel', { type: 'Rosé' })
  assert.equal(same(angel, "Chateau d'Esclans | Whispering Angel Rosé"), true)
  assert.equal(same(wine('Miraval', 'Rosé', { type: 'Rosé' }), 'Miraval | Blanc'), false)
  assert.equal(same(wine('Billecart-Salmon', 'Brut', { type: 'Sparkling' }), 'Billecart-Salmon | Brut Rosé'), false)
  assert.equal(same(wine('', 'Cloudy Bay', { type: 'White' }), 'Cloudy Bay | Pinot Noir'), false)
  assert.equal(same(wine('Apothic', 'Red'), 'Apothic | Red Blend'), true)
  assert.equal(same(wine('Penfolds', 'Bin 28 Shiraz'), 'Penfolds | Bin 28 Syrah'), true)
  assert.equal(same(wine('Penfolds', 'Bin 28 Shiraz'), 'Penfolds | Bin 128 Shiraz'), false)
  assert.equal(same(wine('G.D. Vajra', 'Barolo Albe'), 'GD Vajra | Barolo Albe'), true)
  assert.equal(same(wine('', 'Chianti Riserva'), '— | Chianti Riserva'), false)
  assert.equal(same(wine('Barolo', 'Barolo'), 'Pio Cesare | Barolo'), false)
})

test('empty, wishlist-only and barely named cellars make no claim and do not crash', () => {
  const list = [{ vintage: '2021', winery: 'Jordan', name: 'Cabernet Sauvignon', price: '$24' }, { vintage: '', winery: '', name: 'Malbec', price: null }]
  const cellars: Wine[][] = [
    [],
    [wine('Jordan', 'Cabernet Sauvignon', { status: 'wishlist' })],
    [wine('', '')], [wine('Jordan', ' ')], [wine('', 'Malbec')], [wine('', 'Cabernet')], [wine('', 'Red')], [wine('', '2021')], [wine('', '&')],
  ]
  for (const cellar of cellars) {
    const matches: MenuMatch[] = menu.matchParsedMenuWines(list, cellar)
    assert.equal(matches.length, 2)
    assert.ok(!matches.some(claimsCellar), JSON.stringify(cellar.map((w) => w.name)))
  }
  assert.equal(claimsCellar(scan([wine('', 'Caymus')], 'Caymus', 'Cabernet Sauvignon')), true)
})

/* Amendments after the first review of #425. */

type Pair = [mine: string, theirs: string, saved?: Partial<Wine>]

const SPARKLING = { type: 'Sparkling', region: 'Veneto, Italy' } as const
const WHITE = { type: 'White' } as const

/** A: one name gives a grape, the other a place, a style or nothing. */
const SAME_MAKER_ONLY: Pair[] = [
  ['Ruffino | Prosecco', 'Ruffino | Pinot Grigio', { ...SPARKLING, varietal: 'Glera' }],
  ['Ruffino | Prosecco', '— | Ruffino Pinot Grigio', SPARKLING],
  ['La Marca | Prosecco', 'La Marca | Pinot Grigio', SPARKLING],
  ['Mionetto | Prosecco', 'Mionetto | Moscato', SPARKLING],
  ['Cavit | Pinot Grigio', 'Cavit | Prosecco', WHITE],
  ['Ruffino | Chianti', 'Ruffino | Pinot Noir'],
  ['Banfi | Brunello di Montalcino', 'Banfi | Cabernet Sauvignon'],
  ['Bolla | Valpolicella', 'Bolla | Merlot'],
  ['Masi | Valpolicella', 'Masi | Merlot'],
  ['E. Guigal | Côtes du Rhône', 'E. Guigal | Syrah', { varietal: 'Syrah' }],
  ['Louis Jadot | Beaujolais', 'Louis Jadot | Pinot Noir'],
  ['Louis Jadot | Chablis', 'Louis Jadot | Chardonnay', { ...WHITE, varietal: 'Chardonnay' }],
  ['Louis Jadot | Pinot Noir', 'Louis Jadot | Pommard', { region: 'Burgundy, France' }],
  ['Pio Cesare | Barolo', 'Pio Cesare | Barbera'],
  ['Marchesi di Barolo | Barolo', 'Marchesi di Barolo | Barbera'],
  ['Marchesi di Barolo | Barolo', 'Marchesi di Barolo | Barbaresco'],
  ['Duckhorn | Merlot', 'Duckhorn | Napa Valley', { region: 'Napa Valley, USA' }],
  ['Duckhorn | Merlot', '— | Duckhorn', { region: 'Napa Valley, USA' }],
  ['Duckhorn | Napa Valley', 'Duckhorn | Napa Valley Cabernet Sauvignon', { varietal: 'Merlot' }],
  ['— | Louis Jadot', 'Louis Jadot | Pommard', { region: 'Burgundy, France' }],
  ['Cavit | Pinot Grigio', 'Cavit | Brut', WHITE],
  // B: the maker is missing on one side and the rest is only grape, place or style.
  ['— | Rioja Reserva', 'Marqués de Riscal | Rioja Reserva'],
  ['Jordan | Private Selection Cabernet', '— | Private Selection Cabernet'],
  ['— | Xinomavro', 'Kir-Yianni | Xinomavro'],
  // B: two makers still have to agree.
  ['Marchesi Antinori | Tignanello', 'Marchesi Frescobaldi | Tignanello'],
  // E: Demi-Sec is another wine, and so is another cuvée.
  ['Veuve Clicquot | Brut', 'Veuve Clicquot | Demi-Sec', SPARKLING],
  ['Moët & Chandon | Impérial', 'Moët & Chandon | Grand Vintage Brut', SPARKLING],
]

const SAME_AFTER_ALL: Pair[] = [
  // A: what the name leaves out agrees with what was saved.
  ['— | Cloudy Bay', 'Cloudy Bay | Sauvignon Blanc', { ...WHITE, varietal: 'Sauvignon Blanc' }],
  ['Château Talbot | Château Talbot', '— | Ch. Talbot, St. Julien', { region: 'Bordeaux, France' }],
  ['Marqués de Riscal | Rioja Reserva', 'Marqués de Riscal | Reserva Rioja Tempranillo', { varietal: 'Tempranillo' }],
  // B, both ways round.
  ["Château d'Esclans | Whispering Angel", '— | Whispering Angel', { type: 'Rosé', region: 'Provence, France' }],
  ['— | Whispering Angel', "Château d'Esclans | Whispering Angel", { type: 'Rosé' }],
  ['Antinori | Tignanello', '— | Tignanello', { region: 'Tuscany, Italy' }],
  ['— | Tignanello', 'Antinori | Tignanello'],
  ['Tenuta San Guido | Sassicaia', '— | Sassicaia'],
  ['— | Sassicaia', 'Tenuta San Guido | Sassicaia'],
  // E
  ...['Sauvignon Blanc NZ', 'Sauvignon Blanc, Wairau Valley'].map((name): Pair => ['Kim Crawford | Sauvignon Blanc', `Kim Crawford | ${name}`, WHITE]),
  ...[
    'Pinot Noir, Napa, CA', 'Pinot Noir US', 'Pinot Noir Estate Grown', 'Pinot Noir Glass', 'Glass of Pinot Noir', 'Pinot Noir by the glass',
    'Pinot Noir Bottle', 'Pinot Noir 6oz', 'Pinot Noir 750 ml', 'Pinot Noir Magnum', 'Pinot Noir Sonoma Mountain', 'Pinot Noir Rogue Valley',
  ].map((name): Pair => ['Meiomi | Pinot Noir', `Meiomi | ${name}`, { region: 'California, USA' }]),
  ['Gérard Bertrand | Chardonnay', "Gérard Bertrand | Chardonnay, IGP Pays d'Oc", WHITE],
  ["Donnafugata | Nero d'Avola", "Donnafugata | Nero D'Avola Terre Siciliane IGT"],
  ['Laurenz V. | Grüner Veltliner', 'Laurenz V. | Grüner', WHITE],
  ['Ken Forrester | Chenin Blanc', 'Ken Forrester | Chenin', WHITE],
  ['Seghesio | Zinfandel', 'Seghesio | Zin'],
  ['Moët & Chandon | Impérial Brut', 'Moët & Chandon | Impérial', SPARKLING],
  ['La Marca | Prosecco', 'La Marca | Prosecco Extra Dry', SPARKLING],
  ['Louis Roederer | Cristal', 'Louis Roederer | Cristal Brut', SPARKLING],
  ['Penfolds | Bin 389', 'Penfolds | Bin389'],
]

for (const [mine, theirs, saved] of SAME_MAKER_ONLY) {
  test(`amended, different wine: ${mine} → ${theirs}`, () => {
    assert.equal(scan([wine(...pair(mine), saved)], ...pair(theirs)).cellarWine, undefined)
  })
}

for (const [mine, theirs, saved] of SAME_AFTER_ALL) {
  test(`amended, same wine: ${mine} → ${theirs}`, () => {
    assert.deepEqual(scan([wine(...pair(mine), saved)], ...pair(theirs)).reasons, ['In your cellar — you rated it 9/10'])
  })
}

/** Everything a card says about the cellar, worked out as MenuScan does. */
function card(cellar: Wine[], winery: string, name: string, vintage = '') {
  const match = scan(cellar, winery, name, vintage)
  const known = match.cellarWine && match.cellarWine.rating > 0 ? match.cellarWine : null
  const prediction = predictScore({ winery, name }, cellar, 'taste_first', null, known)
  return {
    match: match.score,
    reason: match.reasons[0],
    score: prediction?.alreadyRated ? prediction.score : null,
    scoreFor: match.cellarVintage,
    ...menu.cellarButton(match),
  }
}

const caymus = (vintage: number, rating: number) =>
  wine('Caymus', 'Cabernet Sauvignon', { vintage, rating, ratingEnjoyment: rating, varietal: 'Cabernet Sauvignon' })
const others = () => [wine('Meiomi', 'Pinot Noir'), wine('Vietti', 'Barbera'), wine('Cloudy Bay', 'Sauvignon Blanc', WHITE)]

test('two vintages: the whole card speaks about one bottle', () => {
  const cellar = [caymus(2019, 9), caymus(2018, 6), ...others()]
  const says = (vintage: string) => card(cellar, 'Caymus', 'Cabernet Sauvignon', vintage)
  assert.deepEqual(says('2019'), {
    match: 90, reason: 'In your cellar — you rated it 9/10', score: 9, scoreFor: undefined, label: 'In your cellar', inCellar: true,
  })
  assert.deepEqual(says('2018'), {
    match: 60, reason: 'In your cellar — you rated it 6/10', score: 6, scoreFor: undefined, label: 'In your cellar', inCellar: true,
  })
  // A third vintage names the bottle the score is for, and can be added.
  assert.deepEqual(says('2021'), {
    match: 60, reason: 'In your cellar — you rated the 2018 6/10', score: 6, scoreFor: 2018, label: 'Add the 2021', inCellar: false,
  })
})

test('another spelling is the same bottle in all four places', () => {
  for (const [mine, winery, name] of [
    [wine('Caymus', 'Cabernet Sauvignon'), 'Caymus', 'Cab Sauv'],
    [wine('Château Margaux', 'Margaux'), '', 'Chateau Margaux'],
    [wine('Penfolds', 'Bin 389'), 'Penfold', 'Bin 389'],
  ] as const) {
    assert.deepEqual(card([mine, ...others()], winery, name), {
      match: 90, reason: 'In your cellar — you rated it 9/10', score: 9, scoreFor: undefined, label: 'In your cellar', inCellar: true,
    })
  }
})

test('a bare grape or style never says it is yours, anywhere on the card', () => {
  for (const [mine, winery, name] of [
    ['Malbec', '', 'Malbec'], ['Rioja Reserva', 'Marqués de Riscal', 'Rioja Reserva'], ['Rioja Reserva', '', 'Rioja Reserva'],
    ['Brut', 'Veuve Clicquot', 'Brut'], ['House Red', '', 'House Red'],
  ] as const) {
    const says = card([wine('', mine), ...others()], winery, name)
    assert.doesNotMatch(says.reason, /^In your cellar/, name)
    assert.equal(says.score, null, name)
    assert.equal(says.label, 'Add to cellar', name)
  }
})

test('a rated bottle beats an unrated one', () => {
  const unrated = caymus(2021, 0)
  const cellar = [caymus(2019, 9), unrated, ...others()]
  const says = (from: Wine[], vintage = '') => card(from, 'Caymus', 'Cabernet Sauvignon', vintage)
  assert.equal(says(cellar).reason, 'In your cellar — you rated it 9/10')
  // The 2021 is in the cellar, so the button doesn't offer it, but the score is the 2019's.
  assert.deepEqual(says(cellar, '2021'), {
    match: 90, reason: 'In your cellar — you rated the 2019 9/10', score: 9, scoreFor: 2019, label: 'In your cellar', inCellar: true,
  })
  // Only an unrated one: scored as a new wine, with no rating claimed.
  const alone = says([unrated, ...others()])
  assert.equal(alone.reason, 'In your cellar — not rated yet')
  assert.deepEqual(scan([unrated], 'Caymus', 'Cabernet Sauvignon').reasons, [
    'In your cellar — not rated yet', "You haven't rated a Cabernet Sauvignon yet",
  ])
  assert.deepEqual(scan([wine('Opus One', 'Opus One', { rating: 0, ratingEnjoyment: 0 })], '', 'Opus One').reasons, ['In your cellar — not rated yet'])
  assert.ok(alone.match >= 50)
  assert.equal(alone.score, null)
  assert.equal(says([caymus(2019, 0)], '2021').reason, 'In your cellar — the 2019, not rated yet')
  for (const match of [scan([unrated], 'Caymus', 'Cabernet Sauvignon'), scan([unrated], 'Jordan', 'Cabernet Sauvignon')]) {
    assert.doesNotMatch(match.reasons.join(), /—\/|rated it —|rated a [^/]*—|average —/)
  }
})

test('500 cellar wines and 100 menu lines are matched quickly', () => {
  const names = ['Cabernet Sauvignon', 'Napa Valley Merlot', 'Reserve Pinot Noir', 'Barolo Cannubi', 'Bin 389']
  const cellar = Array.from({ length: 500 }, (_, i) => wine('Caymus', names[i % 5]!, { region: 'Napa Valley, USA' }))
  const list = Array.from({ length: 100 }, (_, i) => ({ vintage: '2020', winery: 'Caymus', name: names[i % 5]!, price: null }))
  const times = [1, 2, 3].map(() => {
    const start = performance.now()
    menu.matchParsedMenuWines(list, cellar)
    return performance.now() - start
  })
  // About 0.1 s on the build machine; reading names once per pair took 8 s. The room is for a busy one.
  assert.ok(Math.min(...times) < 1000, `${Math.min(...times)} ms`)
})

/** The saved grape says what a name leaves out, even next to a cuvée name. */
const OTHER_GRAPE: [string, string, Partial<Wine>][] = [
  ['Casillero del Diablo | Casillero del Diablo', '— | Casillero del Diablo Merlot', { varietal: 'Cabernet Sauvignon' }],
  ['Concha y Toro | Casillero del Diablo', 'Concha y Toro | Casillero del Diablo Merlot', { varietal: 'Cabernet Sauvignon' }],
  ['Duckhorn | Decoy', 'Duckhorn | Decoy Merlot', { varietal: 'Cabernet Sauvignon' }],
  ['Penfolds | Koonunga Hill', 'Penfolds | Koonunga Hill Cabernet', { varietal: 'Shiraz' }],
  ['Errazuriz | Max Reserva', 'Errazuriz | Max Reserva Cabernet Sauvignon', { varietal: 'Carmenère' }],
  ['Ruffino | Lumina', '— | Ruffino Lumina Prosecco Chardonnay', { type: 'White', varietal: 'Pinot Grigio' }],
  ['Ruffino | Lumina Pinot Grigio', '— | Lumina Prosecco', { type: 'White', varietal: 'Pinot Grigio' }],
]

const GRAPE_AGREES: [string, string, Partial<Wine>][] = [
  ['Penfolds | Koonunga Hill', 'Penfolds | Koonunga Hill Syrah', { varietal: 'Shiraz' }],
  ['Penfolds | Koonunga Hill', 'Penfolds | Koonunga Hill', { varietal: 'Shiraz' }],
  ['Duckhorn | Decoy', 'Duckhorn | Decoy Merlot', { varietal: 'Cabernet Sauvignon, Merlot' }],
  ['Duckhorn | Decoy', 'Duckhorn | Decoy Merlot', { varietal: 'Red Blend' }],
  ['Ridge | Geyserville', '— | Ridge Geyserville Zinfandel', { varietal: 'Zinfandel, Carignane, Petite Sirah' }],
  ['Ridge | Geyserville', '— | Ridge Geyserville Zinfandel', { varietal: 'Zinfandel Blend' }],
  ['Ridge | Geyserville', '— | Ridge Geyserville Zinfandel', { varietal: 'Red Blend' }],
  ['Nino Franco | Rustico', 'Nino Franco | Rustico Prosecco', { type: 'Sparkling', varietal: 'Glera' }],
  ['Ruinart | Dom Ruinart', 'Ruinart | Dom Ruinart Champagne', { type: 'Sparkling', varietal: 'Chardonnay' }],
]

test('a menu grape that is not the saved one is another wine', () => {
  for (const [mine, theirs, saved] of OTHER_GRAPE) {
    assert.equal(scan([wine(...pair(mine), saved)], ...pair(theirs)).cellarWine, undefined, `${mine} → ${theirs}`)
  }
})

test('the saved grape agrees with blends, synonyms and a line with no grape', () => {
  for (const [mine, theirs, saved] of GRAPE_AGREES) {
    assert.ok(scan([wine(...pair(mine), saved)], ...pair(theirs)).cellarWine, `${mine} (${saved.varietal}) → ${theirs}`)
  }
})

const STYLE_ONLY = [
  'Fino', 'Amontillado', 'Secco', 'Frizzante', 'Moscato Dolce', 'Lambrusco Amabile', 'Gran Selezione', 'Recioto',
  'Vin Santo', 'Appassimento', 'Black Label', 'Signature Red', 'Classic Red', "Founder's Reserve", "Winemaker's Blend",
]

test('a style word or phrase is no wine of one maker when the cellar has no producer', () => {
  for (const name of STYLE_ONLY) {
    assert.equal(scan([wine('', name)], 'Zonin', name).cellarWine, undefined, name)
    assert.equal(scan([wine('Zonin', name)], '', name).cellarWine, undefined, `${name}, the other way round`)
  }
})

test('with a producer on both sides a style name still finds its own wine only', () => {
  for (const name of STYLE_ONLY) {
    assert.ok(scan([wine('Zonin', name)], 'Zonin', name).cellarWine, name)
    assert.equal(scan([wine('Zonin', name)], 'Banfi', name).cellarWine, undefined, `${name} from another maker`)
    assert.equal(scan([wine('Zonin', name)], 'Zonin', 'Primo').cellarWine, undefined, `${name} against another name`)
  }
})

test('one word of a style phrase can still be part of a cuvée name', () => {
  for (const name of ['Black Stallion', 'Signature Série Oro', "Founder's Eye"]) {
    assert.ok(scan([wine('', name)], 'Zonin', name).cellarWine, name)
  }
})

test('a grape name and a sparkling style are two wines, even with a cuvée in common', () => {
  const saved: Partial<Wine> = { type: 'Sparkling', varietal: 'Glera' }
  assert.equal(scan([wine('Ruffino', 'Lumina Prosecco', saved)], '', 'Lumina Pinot Grigio').cellarWine, undefined)
  assert.ok(scan([wine('Ruffino', 'Lumina Prosecco', saved)], '', 'Lumina Prosecco').cellarWine)
  assert.ok(scan([wine('Ruffino', 'Lumina Prosecco', saved)], '', 'Lumina').cellarWine)
})

test("a maker's own style wine is still found when the menu adds its appellation", () => {
  for (const [name, region, listed] of [
    ['Amontillado', 'Jerez, Spain', 'Amontillado Sherry'],
    ['Vin Santo', 'Tuscany, Italy', 'Vin Santo del Chianti Classico'],
    ['Recioto', 'Veneto, Italy', 'Recioto della Valpolicella'],
  ] as const) {
    assert.ok(scan([wine('Zonin', name, { type: 'White', region })], 'Zonin', listed).cellarWine, listed)
  }
})

/* The remaining false matches (#432, part 1). */

const SAVED_LUMINA: Partial<Wine> = { type: 'White', varietal: 'Pinot Grigio' }

/** The spec's table: saved wine, menu line, one wine or not, and what else was saved. Rows 1-9 are the look-alike makers. */
const ISSUE_432: [mine: string, theirs: string, same: boolean, saved?: Partial<Wine>][] = [
  ["Stags' Leap Winery | Cabernet Sauvignon", "Stag's Leap Wine Cellars | Cabernet Sauvignon", false],
  ["Stags' Leap Winery | Merlot", "— | Stag's Leap Wine Cellars Merlot", false],
  ['Ridge | Zinfandel', 'Iron Ridge | Zinfandel', false],
  ['Ridge | Zinfandel', '— | Iron Ridge Zinfandel', false],
  ['Domaine Drouhin | Pinot Noir', 'Joseph Drouhin | Pinot Noir', false],
  ['Columbia Winery | Merlot', 'Columbia Crest | Merlot', false],
  ['Chandon | Brut', 'Moët & Chandon | Brut', false, { type: 'Sparkling' }],
  ['Merlin | Pinot Noir', 'Berlin | Pinot Noir', false],
  ['Miller | Chardonnay', 'Muller | Chardonnay', false, WHITE],
  ['Ruffino | Lumina', 'Ruffino | Lumina Prosecco', false, SAVED_LUMINA],
  ['Ruffino | Lumina', '— | Lumina Prosecco', false, SAVED_LUMINA],
  ['— | Manzanilla', '— | Manzanilla', false],
  ['— | Oloroso', '— | Oloroso', false],
  ['— | Blue Label', 'Johnnie Walker | Blue Label', false],
  ['— | Red Label', '— | Red Label', false],
  ["— | Winemaker's Selection", "— | Winemaker's Selection", false],
  ['— | Signature Blend', '— | Signature Blend', false],
  ['— | Classic White', '— | Classic White', false],
  ['— | Family Reserve Chardonnay', 'Kendall-Jackson | Family Reserve Chardonnay', false],
  ['— | Proprietary Red', '— | Proprietary Red', false],
  ['— | Cream Sherry', '— | Cream Sherry', false],
  ['— | No. 1', '— | No. 1', false],
  ['— | No. 7 Red', '— | No. 7 Red', false],
  ['— | Lot 21', '— | Lot 21', false],
  ['— | Family Reserve', '— | Family Reserve', false],
  ['— | Classic', '— | Classic', false],
  ['Silver Oak | Cabernet Sauvignon', 'Silver Oak | Napa Valley Cabernet Sauvignon', false, { region: 'Alexander Valley' }],
  ["Stags' Leap Winery | Merlot", "Stags' Leap | Merlot", true],
  ["Stag's Leap Wine Cellars | Cabernet Sauvignon", 'Stags Leap Wine Cellars | Cabernet Sauvignon', true],
  ['Ridge | Zinfandel', 'Ridge Vineyards | Zinfandel', true],
  ['Iron Ridge | Zinfandel', 'Iron Ridge | Zinfandel', true],
  ['Ridge | Geyserville', '— | Ridge Geyserville Zinfandel', true],
  ['Domaine Drouhin | Pinot Noir', 'Drouhin | Pinot Noir', true],
  ['Columbia Crest | Merlot', 'Columbia Crest | Columbia Valley Merlot', true],
  ['Moët & Chandon | Brut Impérial', 'Moet et Chandon | Brut Imperial', true, { type: 'Sparkling' }],
  ['Veuve Clicquot | Brut', 'Veuve Clicquot | Brut Champagne', true, WHITE],
  ['Ruffino | Lumina', 'Ruffino | Lumina Pinot Grigio', true, SAVED_LUMINA],
  ['Ruffino | Lumina Prosecco', 'Ruffino | Lumina Prosecco', true, { type: 'Sparkling' }],
  ['Silver Oak | Cabernet Sauvignon', 'Silver Oak | Napa Valley Cabernet Sauvignon', true, { region: 'Napa Valley' }],
  ['Jordan | Cabernet Sauvignon', 'Jordan | Cabernet Sauvignon Alexander Valley', true, { region: 'Sonoma County' }],
  ['— | Caymus Cabernet Sauvignon', 'Caymus | Cabernet Sauvignon', true],
  ['— | Tignanello', 'Antinori | Tignanello', true],
  ['— | The Prisoner', 'The Prisoner Wine Company | Red Blend', true],
]

ISSUE_432.forEach(([mine, theirs, same, saved], i) => {
  test(`#432 row ${i + 1}, ${same ? 'same' : 'different'} wine: ${mine} → ${theirs}`, () => {
    const says = (from: string, to: string) => {
      const [winery, name] = pair(to)
      const cellar = [wine(...pair(from), saved)]
      assert.equal(scan(cellar, winery, name).cellarWine != null, same)
      // Nothing else on the card calls it theirs either.
      const shown = card([...cellar, ...others()], winery, name)
      assert.equal(/^In your cellar/.test(shown.reason!), same)
      assert.equal(shown.score, same ? 9 : null)
      assert.equal(shown.label, same ? 'In your cellar' : 'Add to cellar')
    }
    says(mine, theirs)
    if (i < 9) says(theirs, mine)
  })
})

/** Next to the table: what the four rules leave alone, and the other way round. */
const BESIDE_432: typeof ISSUE_432 = [
  // A maker's name that holds both halves, or a grape that looks like one.
  ['Domaine Joseph Drouhin | Chablis', 'Joseph Drouhin | Chablis', true, WHITE],
  ['Columbia Crest Winery | Merlot', 'Columbia Crest | Merlot', true],
  ['Domaine Chandon | Brut', 'Chandon | Brut', true, { type: 'Sparkling' }],
  ['Ridge | Iron Ridge Zinfandel', 'Ridge | Iron Ridge Zinfandel', true],
  ['Abbazia di Novacella | Müller-Thurgau', 'Abbazia di Novacella | Miller-Thurgau', true, WHITE],
  // Sparkling: proof is the type, that region, or Brut.
  ['Ruffino | Lumina', 'Ruffino | Lumina Prosecco', true, { type: 'Sparkling' }],
  ['Ruffino | Lumina', 'Ruffino | Lumina Prosecco', true, { type: 'White', region: 'Prosecco, Italy' }],
  ['Ruffino | Lumina', 'Ruffino | Lumina Prosecco', false, { type: 'White', region: 'Champagne, France' }],
  ['Champagne Bollinger | Special Cuvée', '— | Champagne Bollinger Special Cuvée', true, WHITE],
  // Napa and Alexander Valley, the other way round, and with a place in the saved name.
  ['Silver Oak | Cabernet Sauvignon', 'Silver Oak | Alexander Valley Cabernet Sauvignon', false, { region: 'Napa Valley, USA' }],
  ['Silver Oak | Napa Valley Cabernet Sauvignon', 'Silver Oak | Napa Valley Cabernet Sauvignon', true, { region: 'Alexander Valley' }],
  ['Silver Oak | Cabernet Sauvignon', 'Silver Oak | Cabernet Sauvignon', true, { region: 'Alexander Valley' }],
]

test('#432: the new rules stop where they should', () => {
  for (const [mine, theirs, same, saved] of BESIDE_432) {
    assert.equal(scan([wine(...pair(mine), saved)], ...pair(theirs)).cellarWine != null, same, `${mine} → ${theirs}`)
  }
})

test('#432: a new style name still finds its own wine when both sides give the maker', () => {
  for (const name of [
    'Manzanilla', 'Oloroso', 'Blue Label', 'Red Label', "Winemaker's Selection", 'Signature Blend', 'Classic', 'Family Reserve',
    'Proprietary Red', 'Cream Sherry', 'No. 1', 'Lot 21', 'Batch 12', 'Number 5',
  ]) {
    assert.ok(scan([wine('Zonin', name)], 'Zonin', name).cellarWine, name)
    assert.ok(scan([wine('Zonin', name)], '', `Zonin ${name}`).cellarWine, `Zonin ${name}`)
    assert.equal(scan([wine('Zonin', name)], '', name).cellarWine, undefined, `${name} with no maker`)
    assert.equal(scan([wine('', name)], '', name).cellarWine, undefined, `${name} with no maker on either side`)
  }
})
