import assert from 'node:assert/strict'
import test from 'node:test'
import {
  JOURNEY_DEFINITIONS,
  computeJourneyProgress,
  journeyFormHints,
  wineMatchesJourney,
} from '../src/lib/journeys.ts'
import { journeyNextStep } from '../src/lib/passportAtlas.ts'
import { WISHLIST_TRIED_XP, xpForWine } from '../src/lib/playerLevel.ts'
import { triedFromWishlist } from '../src/lib/wishlist.ts'
import type { Wine } from '../src/types.ts'

let id = 0
const wine = (extra: Partial<Wine> = {}): Wine => ({
  id: String(++id), name: 'W', winery: '', varietal: '', region: '', type: 'Red', status: 'tried',
  ratingEnjoyment: 7, ratingValue: null, rating: 7, notes: '', purchasedAt: '', price: null, taste: {},
  triedOn: null, addedAt: new Date(2026, 11, 1, 12).getTime(), ...extra,
} as Wine)

const journey = (journeyId: string) => JOURNEY_DEFINITIONS.find((j) => j.id === journeyId)!

test('grape journeys match the grape, not the region', () => {
  const pinot = journey('pinot-noir')
  assert.equal(wineMatchesJourney({ region: 'Pinot Noir Road', varietal: 'Gamay' }, pinot), false)
  assert.equal(wineMatchesJourney({ region: 'Baden', varietal: 'Spätburgunder' }, pinot), true)
  assert.equal(wineMatchesJourney({ region: 'Napa', varietal: 'Cabernet Sauvignon, Merlot' }, journey('cabernet')), true)
  // Region journeys still look at the region only.
  assert.equal(wineMatchesJourney({ region: 'Chianti', varietal: 'Riesling' }, journey('tuscany')), true)
  assert.equal(wineMatchesJourney({ region: 'Alsace', varietal: 'Riesling' }, journey('mosel')), false)
})

test('every journey id is unique', () => {
  const ids = JOURNEY_DEFINITIONS.map((j) => j.id)
  assert.equal(new Set(ids).size, ids.length)
})

test('three wines of the grape finish its journey', () => {
  const wines = [1, 2, 3].map(() => wine({ varietal: 'Riesling', region: 'Clare Valley, Australia' }))
  const riesling = computeJourneyProgress(wines, new Set()).find((j) => j.id === 'riesling')!
  assert.equal(riesling.completed, true)
  assert.equal(riesling.matchOn, 'grape')
})

test('the next step and the form hint speak about the grape', () => {
  const chardonnay = computeJourneyProgress([], new Set()).find((j) => j.id === 'chardonnay')!
  assert.equal(journeyNextStep(chardonnay), 'Three Chardonnay wines finish Chardonnay Circle')
  const tuscany = computeJourneyProgress([], new Set()).find((j) => j.id === 'tuscany')!
  assert.equal(journeyNextStep(tuscany), 'Three wines from Tuscany finish Tuscan Trail')

  const cellar = [1, 2].map(() => wine({ varietal: 'Chardonnay' }))
  const hints = journeyFormHints({ region: '', varietal: 'Chardonnay' }, cellar, new Set())
  assert.deepEqual(hints.map((h) => h.line), ['Finishes Chardonnay Circle when you save'])
})

test('a wine saved to try, then tried on a later day, earns the wishlist bonus', () => {
  const saved = new Date(2026, 10, 2, 21).getTime()
  const fromList = wine({ addedAt: saved, triedOn: '2026-12-01' })
  const sameDay = wine({ addedAt: saved, triedOn: '2026-11-02' })
  const backdated = wine({ addedAt: saved, triedOn: '2026-10-20' })
  const stillSaved = wine({ addedAt: saved, triedOn: '2026-12-01', status: 'wishlist' })
  assert.equal(triedFromWishlist(fromList), true)
  assert.equal(triedFromWishlist(sameDay), false)
  assert.equal(triedFromWishlist(backdated), false)
  assert.equal(triedFromWishlist(stillSaved), false)
  assert.equal(xpForWine(fromList) - xpForWine(sameDay), WISHLIST_TRIED_XP)
  assert.equal(xpForWine(stillSaved), 0)
})
