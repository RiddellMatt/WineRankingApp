import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer, type ViteDevServer } from 'vite'
import type { MenuMatch, ParsedMenuWine } from '../src/menuMatch.ts'
import type { Wine } from '../src/types.ts'

// A scan by someone with no ratings and no quiz (#493): nothing is ranked, the
// quiz is offered, and finishing it ranks the same results.
const server: ViteDevServer = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' })
const menu = await server.ssrLoadModule('/src/menuMatch.ts')
const quiz = await server.ssrLoadModule('/src/lib/tasteQuiz.ts')
const { ScanHub } = await server.ssrLoadModule('/src/components/ScanHub.tsx')
const { menuScanSession } = await server.ssrLoadModule('/src/lib/menuScanSession.ts')

test.after(async () => {
  await server.close()
})

const SCANNED: ParsedMenuWine[] = [
  { vintage: '2021', name: 'Plain Creek Pinot Noir', price: '$48' },
  { vintage: '2023', name: 'Hill House Sancerre', price: '$52', description: 'Sauvignon Blanc' },
  { vintage: '2020', name: 'Orchard Bend Malbec', price: '$39' },
  { vintage: '2018', name: 'Casa Vieja Rioja', price: null, description: 'Tempranillo' },
]
const prior = quiz.buildTastePrior(
  { types: ['Red'], sweetness: 'dry', coffee: 'black', zest: 'smooth', texture: 'cream', bubbles: 'rarely', grapes: { malbec: 'love' }, explore: 'mix' },
  1,
)
const bottle = (name: string, varietal: string, rating: number): Wine =>
  ({
    id: name, name, winery: '', vintage: 2019, type: 'Red', varietal, region: '', price: null, rating, ratingEnjoyment: rating,
    status: 'tried', notes: '', purchasedAt: '', taste: {}, addedAt: 1,
  }) as unknown as Wine

const match = (wines: ParsedMenuWine[], cellar: Wine[] = [], taste: unknown = null): MenuMatch[] =>
  menu.matchParsedMenuWines(wines, cellar, 'taste_first', taste)
const rescore = (matches: MenuMatch[], taste: unknown = prior): MenuMatch[] =>
  menu.rescoreMenuMatches(matches, [], 'taste_first', taste)

const src = readFileSync('src/components/MenuScan.tsx', 'utf8')
const app = readFileSync('src/App.tsx', 'utf8')

test('no ratings and no quiz: nothing is ranked, and every wine and price is still there', () => {
  const matches = match(SCANNED)
  assert.equal(menu.isUnranked(matches), true)
  assert.ok(matches.every((m) => m.fallback))
  assert.deepEqual(matches.map((m) => m.wineName), SCANNED.map((w) => w.name), 'in the order they were read')
  assert.deepEqual(matches.map((m) => m.price), SCANNED.map((w) => w.price))
})

test('a bottle still waiting for its score is not a rating', () => {
  assert.equal(menu.isUnranked(match(SCANNED, [bottle('Some Merlot', 'Merlot', 0)])), true)
})

// scripts/menu-card.test.ts covers what `menuCard` decides; this checks the card asks it.
test('the card shows its percentage, "Top pick", share link, likely score and reasons as menuCard says', () => {
  // The scan's cards, with what the cellar says now (#695).
  assert.match(src, /const shown = cards\.map\(\(\{ match \}\) => match\)/)
  assert.match(src, /const card = menuCard\(shown, i\)\s*const showsMatch = !unranked && !card\.unknown/)
  assert.match(src, /\{showsMatch && \(\s*<div\s*className=\{`menu-score /)
  assert.equal(src.match(/className=\{`menu-score /g)?.length, 1)
  assert.match(src, /\{card\.topPick && <span className="best-pick">/)
  // Everything about one wine but its name, price and match is in the part a tap opens, and a locked wine never opens.
  assert.match(src, /const open = !detailsLocked && isOpen\(key\)/)
  const opened = src.slice(src.indexOf('{open && ('), src.indexOf('</ol>'))
  assert.match(opened, /^\{open && \(\s*<div className="menu-detail"/)
  assert.match(opened, /\{card\.canShare && \(\s*<button[^]*?setShareInput/)
  assert.equal(src.match(/setShareInput\(menuMatchShareInput/g)?.length, 1)
  // A wine there isn't enough to match shows its guess too, as the form does (#960). A locked one has neither guess nor reason.
  assert.match(src, /const prediction = detailsLocked \? null : menuPrediction\(m,/)
  assert.match(src, /const likely = prediction && /)
  assert.equal(src.match(/<PredictedScore/g)?.length, 1)
  assert.match(src, /const reasons = detailsLocked\s*\? \[\]\s*: reasonsOnce\(\s*strongestFirst\(card\.reasons, m\.standInReason\)\.map\(/)
  assert.match(src, /\{card\.unknown && <p className="menu-unscored">Not enough to match this one<\/p>\}/, 'also when details are locked')
})

test('unranked results offer the quiz above the list', () => {
  assert.equal(menu.unrankedNotice(match(SCANNED), [], 'taste_first', null), 'quiz')
  const offer = src.indexOf("{notice === 'quiz' && onTakeTasteQuiz && (")
  assert.ok(offer > src.indexOf('className="menu-results-header"'))
  assert.ok(offer < src.indexOf('<ol className={`menu-results$'))
})

test('finishing the quiz scores and sorts the same results', () => {
  const before = match(SCANNED)
  const after = rescore(before)
  assert.equal(menu.isUnranked(after), false)
  assert.deepEqual(after.map((m) => m.line).sort(), before.map((m) => m.line).sort())
  assert.deepEqual(after, match(SCANNED, [], prior), 'as if the quiz came before the scan')
  assert.match(after[0].line, /Malbec/)
  assert.ok(after[0].reasons.includes('You said you love Malbec'))
  assert.ok(after[0].score > after[after.length - 1].score)
})

test('added shelf photos are scored again too, each bottle once', () => {
  const second: ParsedMenuWine[] = [SCANNED[0], { vintage: '2019', name: 'Second Photo Malbec', price: '$20' }]
  const shelf: MenuMatch[] = menu.mergeMenuMatches(match(SCANNED), match(second))
  const after = rescore(shelf)
  assert.equal(after.length, 5)
  assert.equal(menu.isUnranked(after), false)
  assert.ok(after.slice(0, 2).some((m) => /Second Photo/.test(m.line)))
})

test('the basic on-device scan is scored again too', () => {
  const text = '2021 Plain Creek Pinot Noir 48\n2020 Orchard Bend Malbec 39'
  const before: MenuMatch[] = menu.matchMenu(text, [], 'taste_first', null)
  assert.equal(before.length, 2)
  assert.equal(menu.isUnranked(before), true)
  assert.deepEqual(rescore(before), menu.matchMenu(text, [], 'taste_first', prior))
})

test('scoring again never scans, counts a free scan or opens the paywall', () => {
  const effect = src.match(/useEffect\(\(\) => \{\s*if \(state\.phase !== 'results'\) return[^]*?\n {2}\}, \[/)
  assert.ok(effect, 'the rescoring effect was not found')
  assert.match(effect[0], /caughtUp\(\s*state,/)
  assert.match(effect[0], /if \(next\) setState\(\{ \.\.\.state, \.\.\.next \}\)/, 'the scans left and the kind of scan stay')
  assert.doesNotMatch(effect[0], /scanMenuWithAi|setFreeScansLeft|onUpgrade|track\(/)
  assert.doesNotMatch(readFileSync('src/lib/menuResults.ts', 'utf8'), /scanMenuWithAi|FreeScans|track\(/)
})

test('the quiz opened from results leads back to them', () => {
  assert.match(app, /onTakeTasteQuiz=\{\(\) => setTasteQuiz\(\{ retake: false, fromResults: true \}\)\}/)
  assert.match(app, /onSeeMatches=\{tasteQuiz\.fromResults \? \(\) => closeTasteQuiz\(false\) : undefined\}/)
  assert.match(app, /onScanMenu=\{\s*tasteQuiz\.fromResults\s*\? undefined/)
  assert.match(app, /onAddWine=\{\s*tasteQuiz\.fromResults\s*\? undefined/)
})

test('"Rate a few wines first" shows only without ratings and without the quiz', () => {
  // Said in the Add tab's frame, for the menu and the shelf (#1016).
  const hub = (wines: Wine[], tastePrior: unknown) =>
    renderToStaticMarkup(
      createElement(ScanHub, {
        wines, tastePrior, cellarSource: 'account', wishlist: [], rankingPreference: 'taste_first', pro: false, signedIn: true, cloudConfigured: true,
        onUpgrade: () => {}, onSaveWishlist: () => {}, onAddWine: () => {},
      }),
    )
  const session = menuScanSession(null)
  for (const mode of ['menu', 'shelf']) {
    session.setSource(mode)
    session.setState({ phase: 'scanning', pct: 1, mode: 'basic' })
    assert.match(hub([], null), /Rate a few wines first/)
    assert.doesNotMatch(hub([], prior), /Rate a few wines first/)
    assert.doesNotMatch(hub([bottle('A', 'Malbec', 8)], null), /Rate a few wines first/)
  }
  session.setState({ phase: 'idle' })
  assert.doesNotMatch(hub([], null), /Rate a few wines first/, 'a label needs no ratings')
})

test('one real score ranks the list, with the unknown wines last', () => {
  const matches = match(SCANNED, [bottle('A', 'Malbec', 8)])
  assert.equal(menu.isUnranked(matches), false)
  assert.equal(menu.unrankedNotice(matches, [bottle('A', 'Malbec', 8)], 'taste_first', null), null)
  assert.deepEqual(matches.map((m) => [m.wineName, m.score]), [
    ['Orchard Bend Malbec', 77],
    ['Plain Creek Pinot Noir', 65],
    ['Casa Vieja Rioja', 65],
    ['Hill House Sancerre', 50],
  ])
})

test('quiz answers rank the list, even with a wine they say nothing about', () => {
  const matches = match([...SCANNED, { vintage: 'NV', name: 'House Pour', price: '$12' }], [], prior)
  assert.equal(menu.isUnranked(matches), false)
  assert.equal(matches.at(-1)?.wineName, 'House Pour')
  assert.equal(menu.menuCard(matches, matches.length - 1).unknown, true)
})

// Criterion 9: lists the cellar and the quiz say nothing about.
const named = (...names: string[]): ParsedMenuWine[] => names.map((name) => ({ vintage: '2020', name, price: '$40' }))
// Places that make both colours, so not even the type is known (#537).
const REGIONAL = named('Rioja Reserva', 'Napa Valley Estate', 'Hermitage', 'Côtes du Rhône', 'Bourgogne')
const dinner = quiz.buildTastePrior({ types: ['Red'], sweetness: 'dry', zest: 'smooth', coffee: 'black', texture: 'cream' }, 1)
const beginner = quiz.buildTastePrior(
  { intent: 'learn', types: ['new'], sweetness: 'unsure', zest: 'unsure', coffee: 'none', texture: 'unsure', bubbles: 'sometimes' },
  1,
)

test('a list the quiz says nothing about is unranked, with the plain line and no quiz offer', () => {
  for (const [list, taste] of [[REGIONAL, dinner], [named('Pinot Noir', 'Sancerre', 'Malbec', 'Chardonnay'), beginner]] as const) {
    const matches = match(list, [], taste)
    assert.equal(menu.isUnranked(matches), true)
    assert.equal(menu.unrankedNotice(matches, [], 'taste_first', taste), 'no-match')
  }
})

test('a list rated wines say nothing about is unranked the same way', () => {
  const cellar = [bottle('A', 'Malbec', 8)]
  const matches = match(REGIONAL, cellar)
  assert.equal(menu.isUnranked(matches), true)
  assert.equal(menu.unrankedNotice(matches, cellar, 'taste_first', null), 'no-match')
})

test('a loved region is a real score', () => {
  const rioja = { ...bottle('Old Favourite', '', 9), region: 'Rioja' }
  assert.equal(menu.isUnranked(match(named('Rioja Reserva'), [rioja])), false)
})

test('a list that still cannot be ranked is left alone, so scoring it again never loops', () => {
  assert.equal(menu.rankedSince(match(REGIONAL, [], dinner), [], 'taste_first', dinner), null)
  assert.equal(menu.rankedSince(match(REGIONAL), [], 'taste_first', dinner), null)
  const ranked = menu.rankedSince(match(SCANNED), [], 'taste_first', prior)
  assert.ok(ranked)
  assert.equal(menu.rankedSince(ranked, [], 'taste_first', prior), null)
})

test('ratings that arrive after the scan rank the list, and the quiz offer goes', () => {
  const before = match(SCANNED)
  const cellar = [bottle('A', 'Malbec', 8)]
  const after = menu.rankedSince(before, cellar, 'taste_first', null)
  assert.deepEqual(after, match(SCANNED, cellar), 'as if the cellar had loaded first')
  assert.equal(menu.unrankedNotice(after, cellar, 'taste_first', null), null)
  // Even when they say nothing about this list, someone with ratings isn't offered the quiz.
  assert.equal(menu.unrankedNotice(match(REGIONAL), cellar, 'taste_first', null), 'no-match')
})

test('the plain line is its own line above the list', () => {
  const line = src.indexOf("{notice === 'no-match' && (")
  assert.ok(line > src.indexOf('className="menu-results-header"'))
  assert.ok(line < src.indexOf('<ol className={`menu-results$'))
  assert.match(src, /We couldn’t rank these wines for you yet\./)
})
