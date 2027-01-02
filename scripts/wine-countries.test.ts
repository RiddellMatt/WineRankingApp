import assert from 'node:assert/strict'
import test from 'node:test'
import { createServer } from 'vite'
import type { Wine } from '../src/types'

const server = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' })
const load = <T>(path: string) => server.ssrLoadModule(path) as Promise<T>
test.after(() => server.close())
const { buildCountryStamps } = await load<typeof import('../src/lib/passportAtlas')>('/src/lib/passportAtlas.ts')
const { winesForCountry } = await load<typeof import('../src/lib/passportStampWines')>('/src/lib/passportStampWines.ts')
const { computeBadgeProgress } = await load<typeof import('../src/lib/badges')>('/src/lib/badges.ts')
const { maxTierSnapshot, snapshotFromBadgeInput } = await load<typeof import('../src/lib/badgeUnlocks')>('/src/lib/badgeUnlocks.ts')
const { buildPersonalPassport } = await load<typeof import('../src/lib/explorerStats')>('/src/lib/explorerStats.ts')
const { groupWines } = await load<typeof import('../src/lib/insightGroups')>('/src/lib/insightGroups.ts')
const { MONTHLY_CHALLENGES, computeMonthlyChallengeProgress } = await load<typeof import('../src/lib/monthlyChallenges')>('/src/lib/monthlyChallenges.ts')
const { normalizeWine } = await load<typeof import('../src/lib/ranking')>('/src/lib/ranking.ts')
const { WINE_REGION_LABELS, parseRegionLabel } = await load<typeof import('../src/lib/wineRegionsCatalog')>('/src/lib/wineRegionsCatalog.ts')
const { WINE_COUNTRIES, countryOfRegion } = await load<typeof import('../src/lib/wineCountries')>('/src/lib/wineCountries.ts')
const { wineOriginCountry } = await load<typeof import('../src/lib/wineGeo')>('/src/lib/wineGeo.ts')
const { buildYearInWine } = await load<typeof import('../src/lib/yearInWine')>('/src/lib/yearInWine.ts')

/** Each region gives the country, in any case. */
const gives = (country: string | null, ...regions: string[]) => {
  for (const region of regions) {
    for (const written of [region, region.toUpperCase(), ` ${region.toLowerCase()} `]) {
      assert.equal(countryOfRegion(written), country, written)
    }
  }
}

const STATES = `Alabama, Alaska, Arizona, Arkansas, California, Colorado, Connecticut, Delaware, Florida, Hawaii, Idaho, Illinois, Indiana,
  Iowa, Kansas, Kentucky, Louisiana, Maine, Maryland, Massachusetts, Michigan, Minnesota, Mississippi, Missouri, Montana, Nebraska, Nevada,
  New Hampshire, New Jersey, New Mexico, New York, North Carolina, North Dakota, Ohio, Oklahoma, Oregon, Pennsylvania, Rhode Island,
  South Carolina, South Dakota, Tennessee, Texas, Utah, Vermont, Virginia, Washington, West Virginia, Wisconsin, Wyoming`.split(/,\s+/)

test('a US state is enough, alone or after a place, however it is punctuated (#1050)', () => {
  for (const state of STATES) gives('United States', state, `Somewhere, ${state}`, `Somewhere (${state})`, `Somewhere - ${state}`, `${state}, USA`)
  gives('United States', 'Red Mountain, Washington', 'Washington State', 'Northern California', 'Napa, CA', 'Yakima, WA', 'Hood River, OR', 'Santa Rosa, CA.', 'Somewhere, U.S.', 'Somewhere, US')
})

test('the names the issue lists have their country', () => {
  gives('Lebanon', 'Lebanon', 'Bekaa Valley, Lebanon', 'Bekaa Valley')
  gives('United States', 'Lodi', 'Lodi, California', 'Oregon')
  gives('Italy', 'Prosecco', 'Prosecco DOC', 'Conegliano Valdobbiadene Prosecco')
  gives('Spain', 'Cava', 'Penedès, Cava')
  gives('Austria', 'Burgenland', 'Neusiedlersee, Burgenland')
  gives('Australia', 'New South Wales', 'Mudgee, New South Wales', 'Victoria', 'Yarra Valley, Victoria', 'Somewhere, Victoria', 'Somewhere, VIC')
})

test('accents, hyphens, apostrophes and dots do not matter', () => {
  gives('France', 'Saint-Émilion', 'St. Emilion', 'St-Émilion Grand Cru', 'Côte-Rôtie', "Côte d'Or", 'Cote d’Or')
  gives('New Zealand', "Hawke's Bay", 'Hawke’s Bay', 'Hawkes Bay')
  gives('United States', "Stag's Leap", 'Stags’ Leap District')
  gives('Italy', 'Italy’s Piedmont', "Montepulciano d'Abruzzo", "Barbera d’Asti")
  gives('Spain', 'Rías Baixas', 'España', 'Cariñena')
  gives('Austria', 'Österreich', 'Niederösterreich')
  assert.equal(countryOfRegion('Rías Baixas'.normalize('NFD')), 'Spain')
})

test('a name inside another name is not read on its own', () => {
  gives('Mexico', 'Baja California, Mexico', 'Baja California', 'Valle de Guadalupe')
  gives('United States', 'New Mexico', 'America', 'Albuquerque, New Mexico')
  gives('South Africa', 'South Africa', 'Western Cape, South Africa')
  gives(null, 'South America', 'North America', 'Latin America', 'California Road', 'Sierra Nevada', 'New England', 'Bordeaux Blend')
  gives('United States', 'Bordeaux Blend, Napa')
  gives('Chile', 'Maipo, South America', 'Concha y Toro')
  gives('France', 'Muscadet Sèvre et Maine', 'Maine-et-Loire')
  gives('Australia', 'Turkey Flat, Barossa', 'California Road, McLaren Vale', 'South Australia', 'Prosecco, Victoria')
  gives('Spain', 'Baja Montaña, Navarra')
  gives('United Kingdom', 'Wales', 'Hampshire')
})

test('"Georgia" is the country unless a US place or another country is named with it', () => {
  gives('Georgia', 'Georgia', 'Kakheti, Georgia', 'Imereti', 'Republic of Georgia', 'Somewhere, Georgia')
  gives('United States', 'Georgia, USA', 'Georgia, U.S.', 'Vienna, Georgia', 'Augusta, Georgia', 'Georgia, United States', 'Atlanta, Georgia', 'Dahlonega, Georgia', 'Athens, Georgia',
    'Macon, Georgia', 'North Georgia', 'Lumpkin County, Georgia', 'Dahlonega Plateau', 'Dahlonega, GA', 'State of Georgia')
})

test('"Victoria" is Australia unless another place is named with it', () => {
  gives('Canada', 'Victoria, British Columbia', 'British Columbia, Victoria', 'Victoria, BC', 'Victoria, Vancouver Island', 'Victoria, Canada')
  gives('United States', 'Victoria, Texas')
})

test('two places in different countries leave no country', () => {
  gives(null, 'France / Italy', 'Rioja, France', 'Barolo, Australia', 'Argentina, America', 'Gisborne, Victoria', 'Lebanon, Ontario', 'Etna, California',
    'Barolo, CA', 'Toro, Monterey', 'Marlborough, England', 'Fine Ruby, NV', 'Alsace and Rioja')
})

test('a name that is also a grape or a style yields to a place', () => {
  gives('Australia', 'Montepulciano, McLaren Vale', 'Prosecco, Barossa', 'Hermitage, Barossa', 'Prosecco, King Valley, Victoria')
  gives('Argentina', 'Lambrusco, Mendoza')
  gives('Portugal', 'Alicante Bouschet, Alentejo')
  gives('United States', 'Champagne, California', 'California Champagne', 'Burgundy, Oregon', 'Melon de Bourgogne, Oregon')
  gives('Italy', 'Montepulciano', 'Lambrusco', 'Lambrusco, MO')
  gives('France', 'Hermitage', 'Hermitage, Rhône')
  gives(null, 'Alicante Bouschet', 'Prosecco, Champagne')
})

test('a name that is a place in two countries goes with the one named beside it', () => {
  gives('Denmark', 'Denmark')
  gives('Australia', 'Denmark, Western Australia', 'Denmark, Australia', 'Denmark, Great Southern', 'Denmark, WA', 'Margaret River, WA', 'Mount Barker, WA', 'Porongurup, WA')
  gives('Argentina', 'La Rioja, Argentina')
  gives('Spain', 'La Rioja')
  gives('Chile', 'Maipú, Chile', 'Patagonia, Chile')
  gives('Austria', 'Baden, Austria')
  gives('New Zealand', 'Bendigo, Central Otago')
  gives('United States', 'Lebanon, PA', 'Lebanon PA', 'Lebanon, NJ', 'Lebanon, Oregon', 'Mexico, NY', 'Holland, MI', 'Vienna, VA', 'Valencia, California',
    'Kent, CT', 'Kent CT', 'Kent, CT 06757', 'Sussex County, DE')
  gives('United Kingdom', 'Kent', 'Sussex', 'Kent, England')
  gives('Canada', 'Okanagan, CA', 'Summerland, B.C.')
  gives('Mexico', 'Valle de Guadalupe, Ensenada, B.C.', 'San Antonio de las Minas, B.C.')
  gives('Italy', 'Cagliari, CA', 'Oristano, OR', 'Etna, CT')
})

test('a US state or a postal code counts only where a place would stand', () => {
  gives('Spain', 'Viñedo de montaña, Rioja Alta', 'Rioja, viñedo de montaña', 'Rioja D.O.Ca.')
  gives('France', 'Bordeaux, imported by X, New York, NY', 'Bordeaux, X Selections, New York, NY', 'Product of France. Imported by X, Atlanta, Georgia',
    'Washington Street Cellars, Bordeaux', "Bordeaux, Clos d'Or", 'Bordeaux, ABC Wine Co.')
  gives('United States', 'Napa California', 'Santa Rosa, CA 95401', 'Napa Valley, imported by X, London, England')
  gives(null, 'Vino de montaña', 'Virginia is for lovers', 'Oregon Pinot Noir', 'New York, NY', 'Somewhere PA', 'Somewhere, MD')
})

test('"ß" is "ss"', () => gives('Germany', 'Hessische Bergstrasse', 'Hessische Bergstraße'))

test('no region, or one nobody knows, has no country', () => {
  gives(null, '', ' , ', 'Somewhere Else', 'Port', 'Red', 'constructor', 'Canton, MD', 'Mencia, La')
})

test('every region the form offers keeps the country it is listed under', () => {
  for (const label of WINE_REGION_LABELS) {
    const { region, country } = parseRegionLabel(label)!
    gives(country === 'USA' ? 'United States' : country, label, region)
  }
  for (const country of WINE_COUNTRIES) gives(country, country)
})

const wine = (region: string, more: Partial<Wine> = {}): Wine =>
  normalizeWine({ id: region, name: region, type: 'Red', region, ratingEnjoyment: 8, ratingScale: 10, triedOn: '2027-05-04', addedAt: Date.parse('2027-05-04T12:00:00'), ...more } as Wine)

test('stamps, the badge, standings, the challenge, the recap and Stats all give the same countries', () => {
  const regions = ['California', 'Bekaa Valley, Lebanon', 'Prosecco', 'Cava', 'Burgenland', 'Victoria', 'South America']
  const wines = regions.map((region) => wine(region))
  const expected = ['Australia', 'Austria', 'Italy', 'Lebanon', 'Spain', 'United States']
  const sorted = (labels: string[]) => labels.sort((a, b) => a.localeCompare(b))

  assert.deepEqual(sorted(buildCountryStamps(wines).map((stamp) => stamp.country)), expected)
  assert.deepEqual(winesForCountry('United States', wines).map((w) => w.region), ['California'])
  assert.deepEqual(sorted(buildPersonalPassport(wines).countries.map((entry) => entry.label)), expected)
  const stats = groupWines(wines, wineOriginCountry, 'balanced')
  assert.deepEqual([sorted(stats.groups.map((group) => group.label)), stats.leftOut], [expected, 1])
  assert.equal(computeBadgeProgress({ wines, friendCount: 0 }).find((badge) => badge.id === 'explorer')!.current, 6)
  const challenge = { ...MONTHLY_CHALLENGES.find(({ kind }) => kind === 'new_countries')!, target: 99 }
  assert.equal(computeMonthlyChallengeProgress(challenge, wines, new Date(2027, 4, 15)).current, 6)
  assert.deepEqual(sorted(buildYearInWine(wines, 2027, 'balanced').countries.map((entry) => entry.label)), expected)
})

test('a badge earned with a wrong country is kept', () => {
  const earned = { explorer: 'bronze' as const }
  const now = snapshotFromBadgeInput({ wines: [wine('South America'), wine('Rioja')], friendCount: 0 })
  assert.equal(now.explorer, 'locked')
  assert.equal(maxTierSnapshot(earned, now).explorer, 'bronze')
})
