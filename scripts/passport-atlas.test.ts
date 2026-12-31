import assert from 'node:assert/strict'
import test from 'node:test'
import type { FriendCellarSnapshot, PersonalPassport } from '../src/lib/explorerStats'
import { computeJourneyProgress } from '../src/lib/journeys'
import {
  buildCountryStamps,
  compareWithFriends,
  drankSummary,
  journeyNextStep,
  originsSummary,
  pickActiveJourney,
  singleRegions,
  sortJourneys,
  triedAt,
} from '../src/lib/passportAtlas'
import { winesForCountry } from '../src/lib/passportStampWines'
import { countDrinkLocations, countOriginCountries, countRegions } from '../src/lib/wineGeo'
import type { Wine } from '../src/types'

let made = 0
const wine = (region: string, triedOn = '2026-05-01', more: Partial<Wine> = {}): Wine =>
  ({
    id: `w${++made}`, name: 'Wine', winery: '', vintage: null, type: 'Red', varietal: '', region, price: null, ratingEnjoyment: 8,
    rating: 8, notes: '', purchasedAt: '', triedOn, taste: {}, status: 'tried', addedAt: Date.parse('2026-12-01'), ...more,
  }) as Wine
const drunkAt = (...places: string[]) => places.map((purchasedAt) => wine('', undefined, { purchasedAt }))
const friend = (name: string, count: number): FriendCellarSnapshot => ({ id: name, name, tried: Array.from({ length: count }, () => wine('')) })
/** As `buildPersonalPassport` counts them; its file can't load outside Vite. */
const passportOf = (wines: Wine[]): PersonalPassport => ({
  totalTried: wines.length, countries: countOriginCountries(wines), regions: countRegions(wines), drinkLocations: countDrinkLocations(wines),
})
const NONE = new Set<string>()

test('a stamp carries the day and type of the first wine tried there, newest country first', () => {
  const wines = [
    wine('Tuscany', '2026-03-02'),
    wine('Veneto', '2026-01-05', { type: 'Sparkling' }),
    wine('Wachau, Austria', '2026-02-01', { type: 'White' }),
    wine('Rioja', '2026-04-01', { status: 'wishlist' }),
    wine('', '2026-04-01'),
  ]
  const stamps = buildCountryStamps(wines)
  assert.deepEqual(
    stamps.map((s) => [s.country, s.flag, s.count, s.firstType, new Date(s.firstAt).getMonth()]),
    [['Austria', '🇦🇹', 1, 'White', 1], ['Italy', '🇮🇹', 2, 'Sparkling', 0]],
  )
  assert.equal(winesForCountry('Italy', wines).length, 2)
  // On the same day, the one added first; with no day given, the day it was added.
  const day = Date.parse('2026-06-09')
  const same = buildCountryStamps([wine('Rioja', '2026-06-09', { addedAt: 2 }), wine('Rioja', '2026-06-09', { type: 'White', addedAt: 1 }), wine('Veneto', '', { addedAt: day + 9e8 })])
  assert.deepEqual(same.map((s) => [s.country, s.firstType]), [['Italy', 'Red'], ['Spain', 'White']])
})

test('every country a stamp can have has its flag', () => {
  const countries = ['Argentina', 'Australia', 'Austria', 'Canada', 'Chile', 'France', 'Georgia', 'Germany', 'Greece', 'Hungary', 'Italy', 'New Zealand', 'Portugal', 'South Africa', 'Spain', 'United States']
  const stamps = buildCountryStamps(countries.map((country) => wine(country)))
  assert.deepEqual(stamps.map((s) => s.country).sort(), countries)
  assert.ok(stamps.every((s) => /^\p{Regional_Indicator}{2}$/u.test(s.flag)))
})

test('the active journey is the closest to done, then the one tried last', () => {
  const active = (wines: Wine[]) => pickActiveJourney(computeJourneyProgress(wines, NONE))!
  const burgundy = wine('Burgundy', '2026-06-01')
  const pinot = [wine('', '2026-01-01', { varietal: 'Pinot Noir' }), wine('', '2026-01-02', { varietal: 'Pinot Noir' })]
  assert.equal(journeyNextStep(active([burgundy, ...pinot])), 'One more Pinot Noir finishes Pinot Noir Path')
  assert.equal(journeyNextStep(active([burgundy, wine('Douro', '2026-06-09')])), 'Two more wines from the Douro finish Douro Drift')
})

test('finished journeys come first and are never the active one', () => {
  const all = computeJourneyProgress([wine('Rioja')], new Set(['mosel']))
  assert.deepEqual(sortJourneys(all).slice(0, 2).map((j) => j.id), ['mosel', 'rioja'])
  assert.equal(sortJourneys(all).length, all.length)
  assert.equal(pickActiveJourney(computeJourneyProgress([], new Set(all.map((j) => j.id)))), null)
})

test('where they come from: the kind logged most, with how many wines and regions it rests on', () => {
  const said = (...wines: Wine[]) => Object.values(originsSummary(passportOf(wines), wines))
  const of = (count: number, region: string, more: Partial<Wine> = {}) => Array.from({ length: count }, () => wine(region, undefined, more))
  const white = { type: 'White' } as const
  assert.deepEqual(said(wine('')), ['Your wine has no region yet', 'Add the region when you log a wine and it shows here.'])
  assert.deepEqual(said(wine('Tuscany')), ['Your wine comes from Tuscany', 'From your 1 wine.'])
  assert.deepEqual(said(wine('Tuscany'), wine('')), ['1 wine from Tuscany', 'Your other wine has no region.'])
  assert.deepEqual(said(wine('Tuscany'), wine('Rioja')), ['Your wines come from 2 regions', 'Every wine is from a different region.'])
  assert.deepEqual(said(...of(2, 'Tuscany')), ['Red wine from Italy is what you log most', 'Both of your wines, from Tuscany.'])
  assert.deepEqual(said(...of(3, 'Tuscany'), wine('Rioja')), ['Red wine from Italy is what you log most', '3 of your 4 wines. All 4 come from 2 regions.'])
  assert.deepEqual(said(...of(2, 'Sonoma'), wine('Rioja'), ...of(2, '')), ['Red wine from the United States is what you log most', '2 of your 5 wines. The 3 with a region come from 2 regions.'])
  assert.deepEqual(said(...of(2, 'Alsace', white), ...of(2, 'Rioja')), ['White wine from France and red wine from Spain are level', '2 wines each, of your 4. All 4 come from 2 regions.'])
  // Three level: nobody is named.
  assert.deepEqual(said(...of(2, 'Alsace'), ...of(2, 'Rioja'), ...of(2, 'Tuscany')), ['Your wines come from 3 regions', 'From all 6 of your wines.'])
})

test('where they come from: a place we can’t match to a country still counts, under its own region (#1013)', () => {
  const of = (count: number, region: string) => Array.from({ length: count }, () => wine(region))
  const said = (...wines: Wine[]) => {
    const passport = passportOf(wines)
    return [...Object.values(originsSummary(passport, wines)), passport.regions.map((r) => `${r.label} ${r.count}`).join(', ')]
  }
  assert.deepEqual(said(...of(6, 'California'), ...of(2, 'Tuscany, Italy')), [
    'Red wine from California is what you log most', '6 of your 8 wines. All 8 come from 2 regions.', 'California 6, Tuscany, Italy 2',
  ])
  assert.deepEqual(said(...of(2, 'lebanon'), ...of(2, 'Rioja')), [
    'Red wine from Lebanon and red wine from Spain are level', '2 wines each, of your 4. All 4 come from 2 regions.', 'Lebanon 2, Rioja 2',
  ])
  assert.deepEqual(said(...of(3, 'California'), ...of(2, 'Lebanon')), [
    'Red wine from California is what you log most', '3 of your 5 wines. All 5 come from 2 regions.', 'California 3, Lebanon 2',
  ])
  assert.deepEqual(said(...of(1, 'California'), ...of(1, 'Lebanon'), ...of(2, '')), [
    '2 wines, each from a different region', 'Your other 2 wines have no region.', 'California 1, Lebanon 1',
  ])
  // No region at all is no place: it takes no part in the claim.
  assert.deepEqual(said(...of(3, 'California'), ...of(2, '  ')), [
    'Red wine from California is what you log most', '3 of your 5 wines. The 3 with a region come from California.', 'California 3',
  ])
  assert.deepEqual(said(...of(2, '')), ['Your wines have no region yet', 'Add the region when you log a wine and it shows here.', ''])
})

test('where they come from: every wine from a different region is said plainly', () => {
  const said = (...regions: string[]) => {
    const wines = regions.map((region) => wine(region))
    return Object.values(originsSummary(passportOf(wines), wines))
  }
  assert.deepEqual(said('Tuscany', 'Veneto', 'Rioja'), ['Red wine from Italy is what you log most', '2 of your 3 wines. Every wine is from a different region.'])
  assert.deepEqual(said('Tuscany', 'Veneto', ''), ['Red wine from Italy is what you log most', '2 of your 3 wines. The 2 with a region each come from a different one.'])
  assert.deepEqual(said('Tuscany', 'Veneto'), ['Red wine from Italy is what you log most', 'Both of your wines, each from a different region.'])
})

test('inside a stamp the wines go by the date tried, or added when none was given', () => {
  const late = wine('Rioja', '2026-06-09', { addedAt: 1 })
  const early = wine('Rioja', '2026-01-05', { addedAt: 9 })
  const undated = wine('Rioja', '', { addedAt: Date.parse('2026-03-01') })
  const inside = winesForCountry('Spain', [early, undated, late])
  assert.deepEqual(inside.map((w) => w.id), [late.id, undated.id, early.id])
  assert.equal(triedAt(inside.at(-1)!), buildCountryStamps([early, undated, late])[0]!.firstAt)
  assert.equal(triedAt(undated), undated.addedAt)
})

test('regions with one wine: names, then how many more', () => {
  const one = (...labels: string[]) => labels.map((label) => ({ label, count: 1 }))
  assert.equal(singleRegions(one('Alsace, France'), 3), 'Alsace')
  assert.equal(singleRegions(one('Alsace, France', 'Rioja, Spain'), 3), 'Alsace and Rioja')
  assert.equal(singleRegions(one('A', 'B', 'C', 'D', 'E'), 3), 'A, B, C and 2 more')
  assert.equal(singleRegions(one('Georgia, USA', 'Georgia'), 3), 'Georgia, USA and Georgia')
})

test('where they were drunk: a lead only when there is one, and what the rest say', () => {
  const said = (...wines: Wine[]) => Object.values(drankSummary(passportOf(wines), wines))
  assert.deepEqual(said(...drunkAt('')), ['Where did you drink it?', 'Add “Where you drank it” to a wine and the place shows here.'])
  assert.deepEqual(said(...drunkAt('Husk', '')), ['Where did you drink them?', 'Add the city to “Where you drank it” and the place shows here.'])
  assert.deepEqual(said(...drunkAt('Rome, Italy')), ['You drank it in Italy', 'From your 1 wine.'])
  assert.deepEqual(said(...drunkAt('Rome, Italy', '')), ['You drank one in Italy', '1 more wine doesn’t say where.'])
  assert.deepEqual(said(...drunkAt('Rome, Italy', 'Turin, Italy')), ['You drank both in Italy', 'From both of your wines.'])
  assert.deepEqual(said(...drunkAt('Rome, Italy', 'Turin, Italy', 'Husk', '')), ['You drank 2 in Italy', '2 more wines have no place, or one we can’t match.'])
  assert.deepEqual(said(...drunkAt('Rome, Italy', 'Turin, Italy', 'Paris, France', '', '')), ['You drank 2 of 3 in Italy', '2 more wines don’t say where.'])
  assert.deepEqual(said(...drunkAt('Rome, Italy', 'Paris, France')), ['You’ve had wine in 2 places', 'From both of your wines.'])
})

test('friends: both numbers are given, and being level is never called a lead', () => {
  const line = (mine: number, ...friends: FriendCellarSnapshot[]) => compareWithFriends(friend('me', mine).tried, friends)?.line
  assert.equal(line(2), undefined)
  assert.equal(line(2, friend('Zoe', 1)), 'You have the most wines: 2, then Zoe with 1.')
  assert.equal(line(2, friend('Zoe', 1), friend('Ana', 1)), 'You have the most wines: 2, then Ana and Zoe with 1 each.')
  assert.equal(line(2, friend('Zoe', 2)), 'You’re level with Zoe so far.')
  assert.equal(line(2, friend('Zoe', 2), friend('Ana', 0)), 'You share the lead with your friends so far.')
  assert.equal(line(2, friend('Zoe', 5)), 'Zoe has the most wines: 5 to your 2.')
  assert.equal(line(2, friend('Zoe', 5), friend('Ana', 5), friend('Bo', 5)), 'Ana and 2 others have the most wines: 5 each to your 2.')
  assert.equal(line(0, friend('Zoe', 0)), 'None of you has logged a wine yet.')
})

test('friends: the shared message reads properly with one and with many', () => {
  const shared = (mine: Wine[], ...friends: [string, Wine[]][]) =>
    compareWithFriends(mine, friends.map(([name, tried]) => ({ id: name, name, tried })))?.share
  const many = (count: number, region = '', more: Partial<Wine> = {}) => Array.from({ length: count }, () => wine(region, undefined, more))
  assert.equal(shared([], ['Ana', many(1)]), 'Ana has logged 1 wine to my 0.')
  assert.equal(shared(many(2), ['Zoe', many(5)], ['Ana', many(5)]), 'Ana and Zoe have logged 5 wines each to my 2.')
  assert.equal(shared(many(2), ['Ana', drunkAt('Rome, Italy', '')]), 'Ana has had wine in 1 place to my 0.')
  assert.equal(shared(many(2), ['Ana', drunkAt('Rome, Italy', 'Paris, France')]), 'Ana has had wine in 2 places to my 0.')
  assert.equal(shared(many(2), ['Ana', [wine('Rioja'), wine('')]]), 'Ana has wines from 1 country to my 0.')
  assert.equal(shared(many(2), ['Ana', [wine('Rioja'), wine('Tuscany')]]), 'Ana has wines from 2 countries to my 0.')
  const italy = many(1, 'Tuscany')
  assert.equal(shared([...italy, ...many(1)], ['Ana', many(2, 'Tuscany')]), 'Ana has logged 2 red wines from Italy to my 1.')
  assert.equal(shared(many(2), ['Ana', many(1)]), 'I lead my friends on wines logged.')
})
