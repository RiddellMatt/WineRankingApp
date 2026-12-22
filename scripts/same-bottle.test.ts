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
