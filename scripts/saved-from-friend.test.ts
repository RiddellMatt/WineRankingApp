import assert from 'node:assert/strict'
import test from 'node:test'
import { normalizeWine } from '../src/lib/ranking.ts'
import { friendWineToWishlist } from '../src/lib/wishlist.ts'

const theirs = normalizeWine({ name: 'Faye Rosso', winery: 'Faye', vintage: '2019', notes: 'Our anniversary bottle', status: 'tried' })

test("a wine saved from a friend says so, and doesn't say which friend (#1105)", () => {
  const saved = friendWineToWishlist(theirs, 'Zed Third')
  assert.equal(saved.notes, "Saved from a friend's cellar")
  assert.ok(!JSON.stringify(saved).includes('Zed Third'))
})

test("the friend's own note isn't copied", () => {
  assert.ok(!JSON.stringify(friendWineToWishlist(theirs, 'Zed Third')).includes('anniversary'))
})
