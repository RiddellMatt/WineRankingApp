import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import {
  AGED_WINE_YEARS,
  CHALLENGE_COMPLETE_XP,
  MONTHLY_CHALLENGES,
  completedChallengeMonths,
  buildMonthlyChallengeFriends,
  challengeForMonth,
  computeMonthlyChallengeProgress,
  monthlyChallengeDetailLine,
  type MonthlyChallengeKind,
} from '../src/lib/monthlyChallenges.ts'
import { computeTotalXp, xpForWine } from '../src/lib/playerLevel.ts'
import type { Wine } from '../src/types.ts'

const NOW = new Date(2026, 11, 15, 12) // 15 December 2026, local time
const IN_MONTH = new Date(2026, 11, 3).getTime()
const LAST_MONTH = new Date(2026, 10, 20).getTime()

let seq = 0
function wine(overrides: Partial<Wine> = {}): Wine {
  seq += 1
  return {
    id: `w${seq}`,
    name: `Wine ${seq}`,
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
    addedAt: IN_MONTH,
    ...overrides,
  } as Wine
}

function challenge(kind: MonthlyChallengeKind) {
  return MONTHLY_CHALLENGES.find((c) => c.kind === kind)!
}

function count(kind: MonthlyChallengeKind, wines: Wine[]) {
  const c = challenge(kind)
  return computeMonthlyChallengeProgress({ ...c, target: 99 }, wines, NOW).current
}

test('twelve challenges, one per calendar month, none repeated in a year', () => {
  assert.equal(MONTHLY_CHALLENGES.length, 12)
  assert.equal(new Set(MONTHLY_CHALLENGES.map((c) => c.id)).size, 12)
  assert.equal(new Set(MONTHLY_CHALLENGES.map((c) => c.kind)).size, 12)
  const year = Array.from({ length: 12 }, (_, m) => challengeForMonth(new Date(2027, m, 10)).id)
  assert.equal(new Set(year).size, 12)
  assert.equal(challengeForMonth(new Date(2027, 0, 1)).kind, 'new_varietals')
  assert.equal(challengeForMonth(NOW).kind, 'sparkling')
  // Same month, same challenge, every year.
  assert.equal(challengeForMonth(new Date(2030, 6, 4)).id, challengeForMonth(new Date(2027, 6, 30)).id)
})

test('no challenge just counts bottles, and targets stay small', () => {
  for (const c of MONTHLY_CHALLENGES) {
    assert.notEqual(c.title, 'Keep the streak')
    assert.ok(c.target >= 1 && c.target <= 3, `${c.id} target ${c.target}`)
    assert.ok(monthlyChallengeDetailLine(c).length > 0)
  }
})

test('every challenge icon has a line drawing', () => {
  const glyphs = readFileSync('src/components/icons/MilestoneGlyph.tsx', 'utf8')
  for (const c of MONTHLY_CHALLENGES) {
    const key = c.icon.replace(/️/g, '')
    assert.ok(glyphs.includes(`'${key}': (`), `${c.id} icon ${c.icon} has no drawing`)
  }
})

test('only wines added this month count', () => {
  const wines = [wine({ type: 'Sparkling', addedAt: LAST_MONTH }), wine({ type: 'Sparkling' })]
  assert.equal(count('sparkling', wines), 1)
  assert.equal(count('sparkling', [wine({ type: 'Sparkling', status: 'wishlist' })]), 0)
})

test('"new" challenges count only what was never logged before this month', () => {
  const history = [
    wine({ varietal: 'Pinot Noir', region: 'Burgundy, France', purchasedAt: 'Home', addedAt: LAST_MONTH }),
  ]
  const month = [
    wine({ varietal: 'pinot noir ', region: 'Burgundy, France', purchasedAt: 'Home' }),
    wine({ varietal: 'Syrah', region: 'Barossa Valley, Australia', purchasedAt: 'Le Bistro' }),
    wine({ varietal: 'Syrah', region: 'Barossa Valley, Australia', purchasedAt: 'Le Bistro' }),
    wine({ varietal: 'Riesling', region: 'Mosel, Germany', purchasedAt: 'Wine bar' }),
  ]
  const all = [...history, ...month]
  assert.equal(count('new_varietals', all), 2, 'Syrah and Riesling; Pinot Noir is not new')
  assert.equal(count('new_regions', all), 2)
  assert.equal(count('new_countries', all), 2, 'Australia and Germany; France is not new')
  assert.equal(count('new_places', all), 2)
})

test('care challenges count wines with tags, a tagged friend, own taste or a value rating', () => {
  const wines = [
    wine({ tastingTags: ['cherry'], withFriendIds: ['f1'], tasteSource: 'custom', ratingValue: 8 }),
    wine({ tastingTags: [], withFriendIds: [], tasteSource: 'typical', ratingValue: null }),
    wine({ tastingTags: ['oak', 'vanilla'] }),
  ]
  assert.equal(count('tagged_tasting', wines), 2)
  assert.equal(count('with_friend', wines), 1)
  assert.equal(count('taste_profile', wines), 1)
  assert.equal(count('value_rating', wines), 1)
})

test('style sampler counts different styles, not bottles', () => {
  const wines = [wine({ type: 'Red' }), wine({ type: 'Red' }), wine({ type: 'White' }), wine({ type: 'Rosé' })]
  assert.equal(count('styles', wines), 3)
})

test(`aged wine needs a vintage at least ${AGED_WINE_YEARS} years back`, () => {
  const year = NOW.getFullYear()
  const wines = [
    wine({ vintage: year - AGED_WINE_YEARS }),
    wine({ vintage: year - AGED_WINE_YEARS + 1 }),
    wine({ vintage: null }),
    wine({ vintage: 0 }),
  ]
  assert.equal(count('aged', wines), 1)
})

test('journey wines skip journeys finished before the month', () => {
  const wines = [wine({ region: 'Chianti Classico, Tuscany' }), wine({ region: 'Rioja, Spain' })]
  assert.equal(count('journey_wines', wines), 2)
  const tuscanyDone = [1, 2, 3].map(() => wine({ region: 'Tuscany, Italy', addedAt: LAST_MONTH }))
  assert.equal(count('journey_wines', [...tuscanyDone, ...wines]), 1)
})

test('finishing a journey during the month never lowers the count', () => {
  const wines = [1, 2, 3, 4].map(() => wine({ region: 'Chianti, Tuscany' }))
  assert.equal(count('journey_wines', wines), 4)
})

test('completed months are rewarded from December 2026 on', () => {
  const sparkling = (y: number, m: number) => wine({ type: 'Sparkling', addedAt: new Date(y, m, 10).getTime() })
  const wines = [
    // November 2026 had a different challenge, so these earn nothing.
    ...[1, 2].map(() => wine({ varietal: 'Gamay', addedAt: new Date(2026, 10, 3).getTime() })),
    sparkling(2026, 11), sparkling(2026, 11),
    // January 2027: two new grapes.
    wine({ varietal: 'Assyrtiko', addedAt: new Date(2027, 0, 5).getTime() }),
    wine({ varietal: 'Furmint', addedAt: new Date(2027, 0, 6).getTime() }),
  ]
  assert.deepEqual(completedChallengeMonths(wines, NOW).map((c) => c.month), ['2026-12'])
  assert.deepEqual(
    completedChallengeMonths(wines, new Date(2027, 1, 1)).map((c) => [c.month, c.challenge.title]),
    [['2026-12', 'Bubbles'], ['2027-01', 'New grapes']],
  )
})

test('a completed challenge adds its XP to the level', () => {
  const base = { friendCount: 0, completedJourneys: new Set<string>(), now: NOW }
  const one = [wine({ type: 'Sparkling' })]
  const two = [...one, wine({ type: 'Sparkling' })]
  const gained = computeTotalXp({ ...base, wines: two }, {}) - computeTotalXp({ ...base, wines: one }, {})
  assert.equal(gained, xpForWine(two[1]!) + CHALLENGE_COMPLETE_XP)
})

test('progress caps at the target and reads Complete', () => {
  const c = challenge('sparkling')
  const p = computeMonthlyChallengeProgress(c, [1, 2, 3].map(() => wine({ type: 'Sparkling' })), NOW)
  assert.deepEqual(p, { current: c.target, target: c.target, complete: true, percent: 100, progressLabel: 'Complete' })
})

test('friends are ranked with you by the same rules', () => {
  const c = challenge('sparkling')
  const rows = buildMonthlyChallengeFriends(
    c,
    [wine({ type: 'Sparkling' })],
    [
      { id: 'a', name: 'Ana', tried: [wine({ type: 'Sparkling' }), wine({ type: 'Sparkling' })] },
      { id: 'b', name: 'Ben', tried: [wine({ type: 'Red' })] },
    ],
    NOW,
  )
  assert.deepEqual(rows.map((r) => [r.name, r.percent]), [['Ana', 100], ['You', 50], ['Ben', 0]])
})
