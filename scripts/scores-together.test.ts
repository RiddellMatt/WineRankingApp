import assert from 'node:assert/strict'
import test from 'node:test'
import type { ActivityEvent } from '../src/lib/activityFeed.ts'
import {
  bothRated,
  DISAGREES,
  foldRuns,
  ownWords,
  groupByScore,
  placeLabel,
  placesInCellar,
  possessive,
  scoresByBottle,
  sharedFinding,
  sharedScores,
} from '../src/lib/scoresTogether.ts'
import type { Wine } from '../src/types.ts'

let made = 0
const wine = (name: string, rating: number, extra: Partial<Wine> = {}): Wine => ({
  id: `w${++made}`, name, winery: 'Antinori', vintage: 2019, type: 'Red', varietal: '', region: '', price: null, ratingEnjoyment: rating,
  ratingScale: 10, rating, notes: '', purchasedAt: '', taste: {}, status: 'tried', addedAt: made, ...extra,
})
const pref = 'taste_first' as const

test('a shared bottle needs the same name, winery and vintage, and a score from both', () => {
  const theirs = [wine('Tignanello', 7.5), wine('Solaia', 9), wine('Guado al Tasso', 8), wine('Cervaro', 0), wine('Pian delle Vigne', 8, { status: 'wishlist' })]
  const yours = [
    wine('tignanello ', 9.25), wine('Solaia', 9, { vintage: 2018 }), wine('Guado al Tasso', 0), wine('Cervaro', 8), wine('Pian delle Vigne', 8),
  ]
  assert.deepEqual(sharedScores(theirs, yours, pref).map(({ wine: w, theirs: t, yours: y, gap }) => [w.name, t, y, gap]), [['Tignanello', 7.5, 9.25, 1.75]])
  assert.deepEqual(sharedScores(theirs, [], pref), [])
})

test('a kind of wine with no producer is not a bottle two people share', () => {
  const rose = (rating: number) => wine('Rosé', rating, { winery: '', vintage: null })
  const house = (rating: number) => wine('House red at Lucia', rating, { winery: '', vintage: null })
  assert.deepEqual(sharedScores([rose(8), house(6)], [rose(7), house(7)], pref).map((s) => s.wine.name), ['House red at Lucia'])
})

test('a bottle logged twice counts once, by its latest score', () => {
  const again = [wine('Tignanello', 6, { addedAt: 1 }), wine('Tignanello', 8, { addedAt: 9 })]
  assert.deepEqual([...scoresByBottle(again, pref).values()], [8])
  const [only, ...rest] = sharedScores(again, [wine('Tignanello', 9)], pref)
  assert.deepEqual([only!.theirs, only!.gap, rest.length], [8, 1, 0])
})

test('the finding never says more than the scores do', () => {
  const pairs = (...scores: [string, number, number][]) =>
    sharedFinding(sharedScores(scores.map(([n, t]) => wine(n, t)), scores.map(([n, , y]) => wine(n, y)), pref))
  assert.equal(pairs(), '')
  assert.equal(pairs(['A', 8, 8]), 'You gave it the same score')
  assert.equal(pairs(['A', 8, 8.25]), '0.25 apart on A 2019')
  assert.equal(pairs(['A', 8, 8], ['B', 7, 7]), 'You gave the same score every time')
  assert.equal(pairs(['A', 8, 8.5], ['B', 7, 7]), 'Never more than 0.5 apart')
  assert.equal(pairs(['A', 8, 8.5], ['B', 7, 9]), 'You differ most on B 2019')
  assert.equal(pairs(['A', 8, 6], ['B', 7, 9]), 'As much as 2 apart')
  assert.equal(bothRated(1), '1 wine you both rated')
  assert.equal(bothRated(3), '3 wines you both rated')
})

test('places number the scored wines only, and a small cellar says nothing', () => {
  const cellar = [wine('A', 7), wine('B', 9), wine('C', 0), wine('D', 9.5, { status: 'wishlist' }), wine('E', 8), wine('F', 6), wine('G', 5)]
  const places = placesInCellar(cellar, pref)
  assert.deepEqual(cellar.map((w) => placeLabel(places.get(w.id))), ['No. 3 of 5', 'No. 1 of 5', null, null, 'No. 2 of 5', 'No. 4 of 5', 'No. 5 of 5'])
  assert.equal(placeLabel({ rank: 1, of: 4 }), null)
})

test('groups run from best to unrated, and leave out empty headings', () => {
  const names = (wines: Wine[]) => groupByScore(wines, pref).map((g) => [g.label, g.wines.map((w) => w.name).join('')])
  // The Cellar's own words.
  assert.deepEqual(names([wine('A', 0), wine('B', 6.75), wine('C', 9), wine('D', 8.75), wine('E', 10)]), [['9 and up', 'EC'], ['In the 8s', 'D'], ['In the 6s', 'B'], ['Not rated yet', 'A']])
  assert.deepEqual(names([wine('A', 0), wine('B', 6), wine('C', 9)]), [['More wines', 'CBA']], 'a short list has one heading')
  assert.deepEqual(names([wine('A', 0)]), [['Not rated yet', 'A']])
  assert.deepEqual(names([]), [])
})

test('a long run from one friend folds after three posts, and never for a single one', () => {
  const posts = (who: string, count: number) => Array.from({ length: count }, (_, n) => ({ id: `${who}${n}`, actor: { id: who, displayName: who } }) as ActivityEvent)
  const sizes = (events: ActivityEvent[]) => foldRuns(events).map((run) => [run.events.length, run.folded.size])
  assert.deepEqual(sizes([...posts('a', 8), ...posts('b', 4), ...posts('c', 1)]), [[8, 5], [4, 0], [1, 0]])
  const run = posts('a', 6)
  assert.equal(foldRuns(run)[0]!.id, foldRuns([...posts('a', 1), ...run])[0]!.id, 'a new post on top keeps an opened run open')
  // Kept posts stay in their place, and one left over is not worth a button.
  const folded = (keep: string[]) => [...foldRuns(run, (event) => keep.includes(event.id))[0]!.folded].map((event) => event.id)
  assert.deepEqual(folded(['a4']), ['a3', 'a5'])
  assert.deepEqual(folded(['a3', 'a4']), [])
  assert.equal(DISAGREES, 1)
})

test('only their own words are quoted', () => {
  const said = (notes: string, status: Wine['status'] = 'tried') => ownWords({ notes, status })
  assert.equal(said(' Worth the wait. '), 'Worth the wait.')
  assert.equal(said("Saved from Theo Hughes's cellar"), '')
  assert.equal(said('A gift from Ana', 'wishlist'), '')
})

test("one possessive, whatever the name's last letter", () => {
  assert.equal(possessive('Theo Hughes'), "Theo Hughes's")
})
