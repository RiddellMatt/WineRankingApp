import assert from 'node:assert/strict'
import test from 'node:test'
import { createServer } from 'vite'
import type { Wine } from '../src/types'

const server = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' })
const { cellarBands } = await server.ssrLoadModule('/src/lib/cellarBands.ts')
const { wineLine } = await server.ssrLoadModule('/src/lib/wineLine.ts')
test.after(() => server.close())

const bottle = (name: string, more: Partial<Wine> = {}) =>
  ({ id: name, name, winery: '', varietal: '', region: '', type: 'Red', vintage: null, ratingEnjoyment: 0, ratingValue: null, addedAt: 0, ...more }) as Wine

test('the line under a name leaves out only what the name already says', () => {
  const line = (name: string, winery: string, varietal: string, region: string) => wineLine(bottle(name, { winery, varietal, region })).join(' · ')
  assert.equal(line('Barolo Riserva', 'Marchesi di Barolo', 'Nebbiolo', 'Piedmont, Italy'), 'Marchesi di Barolo · Nebbiolo · Piedmont, Italy')
  assert.equal(line('Cloudy Bay Sauvignon Blanc', 'Cloudy Bay', 'Sauvignon Blanc', 'Marlborough'), 'Marlborough')
  assert.equal(line('Chateau Musar Rouge', 'Château Musar', 'Cabernet Blend', ''), 'Cabernet Blend')
  // Whole words only: part of a word is not the winery's name.
  assert.equal(line('Montesano', 'Mont', '', ''), 'Mont')
  assert.equal(line('Merlot', '', 'Merlot', ''), 'Red')
})

test('headings follow the order, keep every wine in place and count what is under them', () => {
  const scores = [9.5, 9, 9, 8.75, 8.5, 8, 8, 8, 7.25, 7, 7, 0]
  const wines = scores.map((ratingEnjoyment, n) => bottle(`Wine ${n}`, { ratingEnjoyment }))
  const bands = cellarBands(wines, 'rating', 'balanced')
  assert.deepEqual(bands.map((band: { label: string; wines: Wine[] }) => [band.label, band.wines.length]), [['9 and up', 3], ['In the 8s', 5], ['In the 7s', 3], ['Not rated yet', 1]])
  assert.deepEqual(bands.flatMap((band: { wines: Wine[] }) => band.wines), wines)
})

test('no headings on a short list, under one heading, or when they would be most of the list', () => {
  assert.deepEqual(cellarBands([9, 8, 7].map((ratingEnjoyment, n) => bottle(`${n}`, { ratingEnjoyment })), 'rating', 'balanced'), [])
  assert.deepEqual(cellarBands([8.5, 8.25, 8, 8, 8].map((ratingEnjoyment, n) => bottle(`${n}`, { ratingEnjoyment })), 'rating', 'balanced'), [])
  assert.deepEqual(cellarBands(['A', 'B', 'C', 'D', 'E'].map((name) => bottle(name)), 'name', 'balanced'), [])
})
