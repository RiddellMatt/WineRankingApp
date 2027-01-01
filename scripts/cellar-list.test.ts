import assert from 'node:assert/strict'
import test from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'
import type { SortKey, Wine } from '../src/types'

const server = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' })
const { cellarBands } = await server.ssrLoadModule('/src/lib/cellarBands.ts')
const { countMatches, wineMatchesFilters, wineMatchesSearch, NO_CELLAR_FILTERS } = await server.ssrLoadModule('/src/lib/cellarFilters.ts')
const { WineRowText } = await server.ssrLoadModule('/src/components/WineRowText.tsx')
test.after(() => server.close())

const bottle = (name: string, more: Partial<Wine> = {}) =>
  ({ id: name, name, winery: '', varietal: '', region: '', notes: '', type: 'Red', vintage: null, ratingEnjoyment: 0, ratingValue: null, price: null, addedAt: 0, ...more }) as Wine
const headings = (wines: Wine[], sort: SortKey) =>
  cellarBands(wines, sort, 'balanced').map((band: { label: string; wines: Wine[] }) => [band.label, band.wines.length])
const three = (more: (n: number) => Partial<Wine>, name = 'Wine') => [0, 1, 2].map((n) => bottle(`${name} ${n}`, more(n)))

test('a row: name with its vintage, winery, then grape and place', () => {
  const row = (wine: Wine) => renderToStaticMarkup(createElement(WineRowText, { wine }))
  const lines = (wine: Wine) => row(wine).split('</h3>').join('</p>').split('</p>').map((line) => line.replace(/<[^>]+>/g, '')).filter(Boolean)
  assert.deepEqual(lines(bottle('Barolo Riserva', { vintage: 2016, winery: 'Marchesi di Barolo', varietal: 'Nebbiolo', region: 'Piedmont, Italy' })), [
    'Barolo Riserva 2016', 'Marchesi di Barolo', 'Nebbiolo · Piedmont, Italy',
  ])
  // What isn't known leaves no line, dot between facts, or gap.
  assert.deepEqual(lines(bottle('House red', { region: 'Rioja' })), ['House red', 'Rioja'])
  assert.deepEqual(lines(bottle('House red')), ['House red', 'Red'])
  assert.equal(row(bottle('House red')).includes('wine-winery'), false)
  assert.match(row(bottle('House red', { varietal: 'Malbec' })), /aria-label="Red"/)
})

test('headings follow the order, keep every wine in place and count what is under them', () => {
  const scores = [9.5, 9, 9, 8.75, 8.5, 8, 8, 8, 7.25, 7, 7, 0]
  const wines = scores.map((ratingEnjoyment, n) => bottle(`Wine ${n}`, { ratingEnjoyment }))
  assert.deepEqual(headings(wines, 'rating'), [['9 and up', 3], ['In the 8s', 5], ['In the 7s', 3], ['Not rated yet', 1]])
  assert.deepEqual(cellarBands(wines, 'rating', 'balanced').flatMap((band: { wines: Wine[] }) => band.wines), wines)
})

test('each order has headings of its own', () => {
  const priced = (price: number | null) => three(() => ({ price }))
  assert.deepEqual(headings([...priced(100), ...priced(99), ...priced(25), ...priced(12), ...priced(null)], 'price'), [
    ['$100 and up', 3], ['$50 to $99', 3], ['$25 to $49', 3], ['Under $25', 3], ['No price', 3],
  ])
  // A price is shown to the dollar, so $99.60 reads "$100".
  assert.deepEqual(headings([...priced(99.6), ...priced(60)], 'price'), [['$100 and up', 3], ['$50 to $99', 3]])
  assert.deepEqual(headings([...three(() => ({ vintage: 2020 })), ...three(() => ({}))], 'vintage'), [['2020', 3], ['No vintage', 3]])
  assert.deepEqual(headings([...three(() => ({}), '19 Crimes'), ...three(() => ({}), 'Étude'), ...three(() => ({}), 'Ørsted')], 'name'), [['0 to 9', 3], ['E', 3], ['O', 3]])
  assert.deepEqual(
    headings([...three(() => ({ addedAt: Date.UTC(2026, 5, 15) })), ...three(() => ({ addedAt: Date.UTC(2026, 4, 15) }))], 'addedAt').map(([label]: [string]) => label),
    [5, 4].map((month) => `Added ${new Date(Date.UTC(2026, month, 15)).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}`),
  )
})

test('no headings on a short list, under one heading, when they would be most of the list, or when one would come twice', () => {
  const scored = (scores: number[]) => scores.map((ratingEnjoyment, n) => bottle(`${n}`, { ratingEnjoyment }))
  assert.deepEqual(headings(scored([9, 8, 7]), 'rating'), [])
  assert.deepEqual(headings(scored([8.5, 8.25, 8, 8, 8]), 'rating'), [])
  assert.deepEqual(headings(['A', 'B', 'C', 'D', 'E'].map((name) => bottle(name)), 'name'), [])
  // In Danish, Ø is filed after Z.
  assert.deepEqual(headings([...three(() => ({}), 'Opus'), ...three(() => ({}), 'Zind'), ...three(() => ({}), 'Ørsted')], 'name'), [])
})

test('a count is of the list as it is narrowed: search and the other filters included', () => {
  const wines = [
    bottle('Cloudy Bay', { type: 'White', price: 30, ratingBuyAgain: 10 }),
    bottle('Chablis', { type: 'White', price: 60, tastingTags: ['oaky'] }),
    bottle('Barolo', { price: 90, notes: 'cloudy at first' }),
    bottle('Port', { type: 'Fortified' }),
  ]
  const bounds = { min: 30, max: 90 }
  const count = (search: string, filters = {}) => countMatches(wines, search, { ...NO_CELLAR_FILTERS, ...filters }, bounds)
  assert.equal(count(''), 4)
  assert.equal(count('', { type: 'White' }), 2)
  assert.equal(count('CLOUDY '), 2)
  assert.equal(count('cloudy', { type: 'White' }), 1)
  assert.equal(count('', { type: 'White', favorites: true }), 1)
  assert.equal(count('', { tag: 'oaky' }), 1)
  assert.equal(count('', { type: 'Red', tag: 'oaky' }), 0)
  assert.equal(count('', { price: { min: 50, max: 90 } }), 2)
  // The whole range narrows nothing, so a wine without a price stays.
  assert.equal(count('', { price: bounds }), 4)
})

test('search matches name, winery, grape, region, notes, where it was bought and tags', () => {
  const wine = bottle('Tignanello', { winery: 'Antinori', varietal: 'Sangiovese', region: 'Tuscany, Italy', notes: 'dried cherry', purchasedAt: 'Corner Shop', tastingTags: ['oaky'] })
  for (const words of ['tigna', 'ANTINORI', 'sangio', 'tuscany', 'cherry', 'corner', 'oaky', '  ']) assert.ok(wineMatchesSearch(wine, words), words)
  assert.equal(wineMatchesSearch(wine, '2019'), false)
  assert.equal(wineMatchesFilters(wine, NO_CELLAR_FILTERS, null), true)
})
