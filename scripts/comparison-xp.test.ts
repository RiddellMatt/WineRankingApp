import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import {
  MAX_XP_COMPARISONS_PER_WINE,
  WINE_COMPARISON_XP,
  xpForWine,
} from '../src/lib/playerLevel.ts'
import { MAX_COMPARED_WITH, mergeComparedWithIds } from '../src/lib/wineComparisons.ts'
import type { Wine } from '../src/types.ts'

function wine(overrides: Partial<Wine> = {}): Wine {
  return {
    id: 'self',
    name: 'Wine',
    winery: '',
    vintage: null,
    type: 'Red',
    varietal: '',
    region: '',
    price: null,
    ratingEnjoyment: 7,
    rating: 7,
    notes: '',
    purchasedAt: '',
    taste: {},
    status: 'tried',
    addedAt: 1,
    ...overrides,
  } as Wine
}

test('each saved comparison earns XP, up to a cap per wine', () => {
  const base = xpForWine(wine())
  assert.equal(xpForWine(wine({ comparedWithIds: ['a'] })), base + WINE_COMPARISON_XP)
  assert.equal(xpForWine(wine({ comparedWithIds: ['a', 'b'] })), base + 2 * WINE_COMPARISON_XP)
  const many = Array.from({ length: 10 }, (_, i) => `w${i}`)
  assert.equal(
    xpForWine(wine({ comparedWithIds: many })),
    base + MAX_XP_COMPARISONS_PER_WINE * WINE_COMPARISON_XP,
  )
})

test('want-to-try wines earn nothing, comparisons included', () => {
  assert.equal(xpForWine(wine({ status: 'wishlist', comparedWithIds: ['a', 'b'] })), 0)
})

test('merging keeps earlier answers, drops duplicates, junk and the wine itself', () => {
  assert.deepEqual(mergeComparedWithIds(['a', 'b'], ['b', 'c'], 'self'), ['a', 'b', 'c'])
  assert.deepEqual(mergeComparedWithIds(undefined, ['self', 'x'], 'self'), ['x'])
  assert.deepEqual(mergeComparedWithIds([null, 3, '', 'y'], []), ['y'])
  assert.deepEqual(mergeComparedWithIds('nope'), [])
  const many = Array.from({ length: 30 }, (_, i) => `w${i}`)
  assert.equal(mergeComparedWithIds(many).length, MAX_COMPARED_WITH)
})

test('the database cap matches the app cap', () => {
  const sql = readFileSync('supabase/migrations/20261211_wine_compared_with_ids.sql', 'utf8')
  assert.match(sql, new RegExp(`cardinality\\(compared_with_ids\\) <= ${MAX_COMPARED_WITH}\\b`))
})

test('normalizing a saved wine keeps its comparisons', async () => {
  const { normalizeWine } = await import('../src/lib/ranking.ts')
  const normalized = normalizeWine({ ...wine(), comparedWithIds: ['a', 'a', 'self', 'b'] })
  assert.deepEqual(normalized.comparedWithIds, ['a', 'b'])
  assert.deepEqual(normalizeWine({ name: 'Old export' }).comparedWithIds, [])
})
