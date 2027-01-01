import assert from 'node:assert/strict'
import test from 'node:test'
import { createServer, type ViteDevServer } from 'vite'

const server: ViteDevServer = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' })
const { statsTeaserHook } = await server.ssrLoadModule('/src/lib/statsTeaser.ts')

test.after(async () => {
  await server.close()
})

const wine = (type: string, score: number) => ({
  id: `${type}-${score}`, name: 'x', type, status: 'tried', ratingEnjoyment: score, ratingValue: null, rating: score, addedAt: 1,
})

test('an empty cellar asks for ratings', () => {
  assert.match(statsTeaserHook([], 'taste_first'), /Rate a few wines/)
})

test('fewer than three ratings counts down', () => {
  assert.match(statsTeaserHook([wine('Red', 8)], 'taste_first'), /Rate 2 more wines/)
})

test('a favourite type stands out', () => {
  const hook = statsTeaserHook([wine('Red', 9), wine('Red', 9), wine('Red', 9), wine('White', 5), wine('White', 5), wine('White', 5)], 'taste_first')
  assert.match(hook, /You rate red wines 2 points above your average/)
})

test('one type falls back to the usual score', () => {
  assert.match(statsTeaserHook([wine('Red', 8), wine('Red', 8), wine('Red', 8)], 'taste_first'), /usual score is 8 across 3/)
})

test('a one-point gap says point, not points', () => {
  const hook = statsTeaserHook([wine('Red', 9), wine('Red', 9), wine('Red', 9), wine('White', 7), wine('White', 7), wine('White', 7)], 'taste_first')
  assert.match(hook, /You rate red wines 1 point above your average/)
})

test('no claim from a wine or two, or while a smaller group scores higher (#1116)', () => {
  const three = (type: string, score: number) => [wine(type, score), wine(type, score), wine(type, score)]
  const hook = (wines: unknown[]) => statsTeaserHook(wines, 'taste_first')
  assert.match(hook([...three('Red', 8), wine('Rosé', 10)]), /^Your usual score is 8.5 across 4 wines\.$/)
  assert.match(hook([...three('Red', 9), ...three('White', 7), wine('Rosé', 10)]), /^Your usual score/)
  assert.match(hook([...three('Red', 9), ...three('White', 9), ...three('Rosé', 6)]), /^Your usual score/, 'a tie has no winner')
})
