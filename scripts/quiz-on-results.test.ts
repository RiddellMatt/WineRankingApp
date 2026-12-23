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
const { MenuScan } = await server.ssrLoadModule('/src/components/MenuScan.tsx')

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
  assert.ok(matches.every((m) => m.unranked))
  assert.deepEqual(matches.map((m) => m.wineName), SCANNED.map((w) => w.name), 'in the order they were read')
  assert.deepEqual(matches.map((m) => m.price), SCANNED.map((w) => w.price))
})

test('a bottle still waiting for its score is not a rating', () => {
  assert.equal(menu.isUnranked(match(SCANNED, [bottle('Some Merlot', 'Merlot', 0)])), true)
})

test('an unranked card has no percentage, no "Top pick" and no pick to share', () => {
  assert.match(src, /\{!m\.unranked && \(\s*<div\s*className=\{`menu-score /)
  assert.equal(src.match(/className=\{`menu-score /g)?.length, 1)
  assert.match(src, /\{i === 0 && !m\.unranked && <span className="best-pick">/)
  assert.match(src, /i === 0 && !m\.unranked && \(\s*<button[^]*?setShareInput/)
})

test('unranked results offer the quiz above the list', () => {
  const offer = src.indexOf('{unranked && onTakeTasteQuiz && (')
  assert.ok(offer > src.indexOf('className="menu-results-header"'))
  assert.ok(offer < src.indexOf('<ol className="menu-results"'))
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
  const effect = src.match(/useEffect\(\(\) => \{\s*if \(!tastePrior \|\| state\.phase !== 'results'[^]*?\n {2}\}, \[/)
  assert.ok(effect, 'the rescoring effect was not found')
  assert.match(effect[0], /\{ \.\.\.state, matches: rescoreMenuMatches\(/, 'the scans left and the kind of scan stay')
  assert.doesNotMatch(effect[0], /scanMenuWithAi|setFreeScansLeft|onUpgrade|track\(/)
})

test('the quiz opened from results leads back to them', () => {
  assert.match(app, /onTakeTasteQuiz=\{\(\) => setTasteQuiz\(\{ retake: false, fromResults: true \}\)\}/)
  assert.match(app, /onSeeMatches=\{tasteQuiz\.fromResults \? \(\) => closeTasteQuiz\(false\) : undefined\}/)
  assert.match(app, /onScanMenu=\{\s*tasteQuiz\.fromResults\s*\? undefined/)
  assert.match(app, /onAddWine=\{\s*tasteQuiz\.fromResults\s*\? undefined/)
})

test('"Rate a few wines first" shows only without ratings and without the quiz', () => {
  const hub = (wines: Wine[], tastePrior: unknown) =>
    renderToStaticMarkup(
      createElement(MenuScan, {
        wines, tastePrior, wishlist: [], rankingPreference: 'taste_first', pro: false, signedIn: true, cloudConfigured: true,
        onUpgrade: () => {}, onSaveWishlist: () => {},
      }),
    )
  assert.match(hub([], null), /Rate a few wines first/)
  assert.doesNotMatch(hub([], prior), /Rate a few wines first/)
  assert.doesNotMatch(hub([bottle('A', 'Malbec', 8)], null), /Rate a few wines first/)
})

test('one rated wine keeps the results as they were, 50s included', () => {
  const matches = match(SCANNED, [bottle('A', 'Malbec', 8)])
  assert.equal(menu.isUnranked(matches), false)
  assert.deepEqual(matches.map((m) => [m.wineName, m.score]), [
    ['Orchard Bend Malbec', 77],
    ['Plain Creek Pinot Noir', 65],
    ['Casa Vieja Rioja', 65],
    ['Hill House Sancerre', 50],
  ])
})

test('quiz answers keep the results as they were, even for a wine they say nothing about', () => {
  const matches = match([...SCANNED, { vintage: 'NV', name: 'House Pour', price: '$12' }], [], prior)
  assert.equal(menu.isUnranked(matches), false)
  assert.equal(matches.find((m) => m.wineName === 'House Pour')?.score, 50)
})
