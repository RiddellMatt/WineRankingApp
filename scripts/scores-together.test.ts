import assert from 'node:assert/strict'
import test from 'node:test'
import type { ActivityEvent } from '../src/lib/activityFeed.ts'
import {
  asShown,
  bothRated,
  DISAGREES,
  foldRuns,
  ownWords,
  groupByScore,
  inYourCellar,
  placeLabel,
  placesInCellar,
  possessive,
  sameVintage,
  scoreFinder,
  sharedFinding,
  sharedScores as shared,
} from '../src/lib/scoresTogether.ts'
import type { Wine } from '../src/types.ts'

let made = 0
const wine = (name: string, rating: number, extra: Partial<Wine> = {}): Wine => ({
  id: `w${++made}`, name, winery: 'Antinori', vintage: 2019, type: 'Red', varietal: '', region: '', price: null, ratingEnjoyment: rating,
  ratingScale: 10, rating, notes: '', purchasedAt: '', taste: {}, status: 'tried', addedAt: made, ...extra,
})
const pref = 'taste_first' as const
const sharedScores = (theirs: Wine[], yours: Wine[], _: typeof pref) => shared(theirs, scoreFinder(yours, pref), pref)
/** Whether two people's scores for these two wines are set side by side, whoever is asking. */
const compared = (a: Wine, b: Wine) => {
  const [one, other] = [sharedScores([a], [b], pref).length, sharedScores([b], [a], pref).length]
  assert.equal(one, other, `${a.name}: not the same both ways`)
  return one === 1
}

test('a shared bottle needs the same name, winery and vintage, and a score from both', () => {
  const theirs = [wine('Tignanello', 7.5), wine('Solaia', 9), wine('Guado al Tasso', 8), wine('Cervaro', 0), wine('Pian delle Vigne', 8, { status: 'wishlist' })]
  const yours = [
    wine('tignanello ', 9.25), wine('Solaia', 9, { vintage: 2018 }), wine('Guado al Tasso', 0), wine('Cervaro', 8), wine('Pian delle Vigne', 8),
  ]
  assert.deepEqual(sharedScores(theirs, yours, pref).map(({ wine: w, theirs: t, yours: y, gap }) => [w.name, t, y, gap]), [['Tignanello', 7.5, 9.25, 1.75]])
  assert.deepEqual(sharedScores(theirs, [], pref), [])
})

test('two wines are one bottle only when both say enough to tell', () => {
  const same = (name: string, one: Partial<Wine>, other: Partial<Wine> = one) => compared(wine(name, 3, one), wine(name, 8.5, other))
  // No winery: a name alone doesn't say whose wine it was, whatever it is.
  for (const name of ['House Red', 'Pinot Noir Reserve', 'Rosé', 'House red at Lucia', 'Birthday wine', 'Tignanello', 'Lot 218']) {
    assert.equal(same(name, { winery: '' }), false, `${name}, no winery`)
    assert.equal(same(name, { winery: '' }, {}), false, `${name}, one winery`)
  }
  // Words in the winery box that name no winery.
  for (const winery of ['House', 'Unknown', 'N/A', '?', 'Napa Valley', 'Merlot']) assert.equal(same('House Red', { winery, region: 'Napa Valley' }), false, winery)
  // A maker's plain grape, place or style needs the same place too: one sells it from several.
  const oak = (region: string) => ({ winery: 'Silver Oak', region })
  assert.equal(same('Cabernet Sauvignon', oak('Napa Valley'), oak('Alexander Valley')), false)
  assert.equal(same('Cabernet Sauvignon', oak('Napa Valley'), oak('')), false)
  assert.equal(same('Cabernet Sauvignon', oak('California')), false)
  assert.equal(same('Cabernet Sauvignon', oak('Napa Valley, California'), oak('Napa Valley')), true)
  assert.equal(same('Estate Reserve', oak('')), false)
  // Every place written has to agree: a wider one in common says nothing about the narrower.
  const pinot = (one: string, other: string) => same('Pinot Noir', oak(one), oak(other))
  for (const [one, other] of [
    ['Russian River Valley, Sonoma', 'Dry Creek Valley, Sonoma'],
    ['Stags Leap District, Napa Valley', 'Rutherford, Napa Valley'],
    ['Gevrey-Chambertin, Burgundy', 'Volnay, Burgundy'],
    ['Russian River Valley, Sonoma', 'Sonoma'],
    ['Bennett Valley Sonoma', 'Sonoma'],
  ] as const) assert.equal(pinot(one, other), false, `${one} / ${other}`)
  for (const [one, other] of [
    ['Russian River Valley, Sonoma', 'Sonoma County, Russian River'],
    ['Napa Valley California', 'Napa Valley'],
    ['Barolo DOCG', 'Barolo'],
    ['Bourgogne AOC, France', 'Burgundy'],
  ] as const) assert.equal(pinot(one, other), true, `${one} / ${other}`)
  assert.equal(same('Tignanello', { region: 'Chianti, Tuscany' }, { region: 'Bolgheri, Tuscany' }), true, 'a name of its own is enough')
  assert.equal(same('Barolo Riserva', { winery: 'Marchesi di Barolo' }), true, 'the name says the place')
  // What the two fill in may not disagree.
  assert.equal(same('Lumina', { type: 'White' }, { type: 'Rosé' }), false)
  assert.equal(same('Conundrum', { varietal: 'Chardonnay' }, { varietal: 'Viognier' }), false)
  assert.equal(same('Tignanello', { varietal: 'Sangiovese', region: 'Tuscany' }, { varietal: 'Sangiovese, Cabernet Franc', region: 'Chianti Classico' }), true)
  // A year missing on either side could be any year, except where wines are sold without one.
  assert.equal(same('Tignanello', { vintage: 2019 }, { vintage: 2018 }), false)
  assert.equal(same('Tignanello', { vintage: 2019 }, { vintage: null }), false)
  assert.equal(same('Tignanello', { vintage: null }), false)
  assert.equal(same('Brut Impérial', { winery: 'Moët & Chandon', vintage: null, type: 'Sparkling' }), true)
  assert.equal(sameVintage({ vintage: null, type: 'Red' }, { vintage: null, type: 'Red' }), false)
})

test('"In your cellar" needs the same year, and a name or a winery that says which wine', () => {
  const have = (name: string, mine: Partial<Wine>, theirs: Partial<Wine> = mine) => inYourCellar([wine(name, 0, mine)], wine(name, 8, theirs))
  assert.equal(have('Tignanello', {}), true)
  assert.equal(have('Tignanello', {}, { winery: '' }), true)
  assert.equal(have('Tignanello', {}, { vintage: null }), false)
  assert.equal(have('Tignanello', { vintage: null }, {}), false)
  assert.equal(have('Tignanello', { vintage: null }), false)
  assert.equal(have('Brut Réserve', { vintage: null, type: 'Sparkling' }), true)
  assert.equal(have('Pinot Noir Reserve', { winery: '' }), false)
})

test('accents, capitals and punctuation never stop a match', () => {
  const [theirs, yours] = [wine('Château Bel-Air', 4, { winery: 'Château Bel-Air' }), wine('chateau bel air', 9, { winery: 'Chateau Bel Air', region: 'Bordeaux' })]
  assert.equal(compared({ ...theirs, region: 'Bordeaux, France' }, yours), true)
  assert.equal(compared(wine('Brut Réserve No 7 Cuvée Léonie', 9, { winery: 'Domaine Exemplé' }), wine('Brut Reserve No. 7 Cuvee Leonie', 9, { winery: 'Domaine Exemple' })), true)
})

test('a bottle logged twice counts once, by its latest score', () => {
  const again = [wine('Tignanello', 6, { addedAt: 1 }), wine('Tignanello', 8, { addedAt: 9 })]
  assert.equal(scoreFinder(again, pref)(wine('Tignanello', 9)), 8)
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
  // The only one, right under their number one: its name isn't said again.
  const [only] = sharedScores([wine('A', 8)], [wine('A', 6)], pref)
  assert.equal(sharedFinding([only!], 'their number one'), '2 apart on their number one')
  assert.equal(bothRated(1), '1 wine you both rated')
  assert.equal(bothRated(3), '3 wines you both rated')
})

test('places number the scored wines only, and a small cellar says nothing', () => {
  const cellar = [wine('A', 7), wine('B', 9), wine('C', 0), wine('D', 9.5, { status: 'wishlist' }), wine('E', 8), wine('F', 6), wine('G', 5)]
  const places = placesInCellar(cellar, pref)
  assert.deepEqual(cellar.map((w) => placeLabel(places.get(w.id))), ['No. 3 of 5 in their cellar', 'No. 1 of 5 in their cellar', null, null, 'No. 2 of 5 in their cellar', 'No. 4 of 5 in their cellar', 'No. 5 of 5 in their cellar'])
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
  // Decanti's own line goes, wherever it sits; every word of theirs stays.
  const line = "Saved from Theo Hughes's cellar"
  for (const [note, left] of [
    [`${line}\nWorth the wait.`, 'Worth the wait.'],
    [`Worth the wait.\n\n${line}`, 'Worth the wait.'],
    [`Smoky.\n\n${line}\n\nWorth the wait.`, 'Smoky.\n\nWorth the wait.'],
    [`${line}. Worth the wait.`, 'Worth the wait.'],
    [`Worth the wait. (${line})`, 'Worth the wait.'],
    [`${line}\n${line}\nSmoky.`, 'Smoky.'],
    ['Saved from the sink by Ana.', 'Saved from the sink by Ana.'],
    // Nothing else goes, whatever else the note says.
    [`${line}. Better than anything in Ana's cellar.`, "Better than anything in Ana's cellar."],
    [`${line} and now in Ana's cellar`, "and now in Ana's cellar"],
    [`Smoky. ${line}. Ana's cellar has two.`, "Smoky. Ana's cellar has two."],
    [`Smoky. ${line}.`, 'Smoky.'],
    [`Smoky, ${line}.`, 'Smoky'],
    [`Smoky ${line}.`, 'Smoky.'],
    [`Smoky. (${line}). Worth it.`, 'Smoky. Worth it.'],
    [`Smoky - ${line}`, 'Smoky'],
    [`${line}. Smoky. ${line}.`, 'Smoky.'],
    [`${line}\r\nSmoky.\r\n${line}`, 'Smoky.'],
    [`Smoky.\r\n\r\n${line}\r\n\r\nWorth the wait.`, 'Smoky.\n\nWorth the wait.'],
  ] as const) {
    assert.equal(said(note), left, note)
    assert.equal(asShown(wine('A', 8, { notes: note })).notes, left, note)
    assert.equal(asShown(wine('A', 8, { notes: note, status: 'wishlist' })).notes, left, note)
  }
  const plain = wine('A', 8, { notes: ' As typed.  ' })
  assert.equal(asShown(plain), plain, 'any other note is left alone')
})

test("one possessive, whatever the name's last letter", () => {
  assert.equal(possessive('Theo Hughes'), "Theo Hughes's")
})

test("a friend's note: a minus before a number stays, and a very long note is read at once", () => {
  const line = "Saved from Zed Third's cellar"
  const shown = (notes: string) => ownWords({ notes, status: 'tried' })
  assert.equal(shown(`${line}. -5/10`), '-5/10')
  assert.equal(shown(`Wow! (${line}.) -5 from me`), 'Wow! -5 from me')
  const gap = ' '.repeat(100_000)
  for (const long of [`Saved from x${gap}y`, `${line}${gap}y`, `a${gap}${line}`, `${line} a${'-'.repeat(100_000)}b`, 'Saved from '.repeat(20_000)]) {
    const start = performance.now()
    shown(long)
    assert.ok(performance.now() - start < 2_000, `${long.slice(0, 14)}… took too long`)
  }
})
