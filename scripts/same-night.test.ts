import assert from 'node:assert/strict'
import test from 'node:test'
import { createServer, type ViteDevServer } from 'vite'

const server: ViteDevServer = await createServer({
  server: { middlewareMode: true },
  appType: 'custom',
  logLevel: 'error',
})
const night = await server.ssrLoadModule('/src/lib/sameNight.ts')

test.after(async () => {
  await server.close()
})

const today = '2026-12-02'

function bottle(overrides: Record<string, unknown>) {
  return {
    id: 'pinot',
    name: 'Pinot Noir',
    status: 'tried',
    triedOn: today,
    purchasedAt: 'Osteria',
    ratingEnjoyment: 7.5,
    addedAt: 2,
    ...overrides,
  }
}

test('a second bottle the same night and place is the only comparison', () => {
  const companions = night.sameNightCompanions(
    [
      bottle({}),
      bottle({
        id: 'other-place',
        name: 'Chianti',
        purchasedAt: 'Home',
        ratingEnjoyment: 8,
      }),
      bottle({
        id: 'other-night',
        name: 'Barbaresco',
        triedOn: '2026-11-01',
        ratingEnjoyment: 9,
      }),
      bottle({
        id: 'unrated',
        name: 'Syrah',
        ratingEnjoyment: 0,
      }),
      bottle({
        id: 'wish',
        name: 'Brunello',
        status: 'wishlist',
        ratingEnjoyment: 8,
      }),
    ],
    { id: 'barolo', triedOn: today, purchasedAt: ' osteria ' },
  )
  assert.deepEqual(
    companions.map((item: { id: string }) => item.id),
    ['pinot'],
  )
  assert.equal(companions[0].enjoyment, 7.5)
})

test('a blank place only matches another blank place that night', () => {
  const companions = night.sameNightCompanions(
    [
      bottle({ id: 'blank', purchasedAt: '  ', name: 'Gamay' }),
      bottle({ id: 'named', purchasedAt: 'Osteria', name: 'Pinot Noir' }),
    ],
    { triedOn: today, purchasedAt: '' },
  )
  assert.deepEqual(
    companions.map((item: { id: string }) => item.id),
    ['blank'],
  )
})

test('having a bottle again tonight counts, and two of the same name keep the vintage', () => {
  const companions = night.sameNightCompanions(
    [
      bottle({
        id: 'old',
        triedOn: '2026-01-01',
        pours: [{ triedOn: today }],
        vintage: 2019,
        addedAt: 1,
      }),
      bottle({
        id: 'also',
        name: 'Pinot Noir',
        vintage: 2021,
        addedAt: 5,
      }),
    ],
    { triedOn: today, purchasedAt: 'Osteria' },
  )
  assert.deepEqual(
    companions.map((item: { name: string }) => item.name),
    ['Pinot Noir 2021', 'Pinot Noir 2019'],
  )
})

test('the pick moves the score one step past the other bottle, and leaves a fitting score', () => {
  assert.equal(night.enjoymentAfterNightPick(7, 7.5, 'this'), 7.75)
  assert.equal(night.enjoymentAfterNightPick(9, 7.5, 'this'), 9)
  assert.equal(night.enjoymentAfterNightPick(8, 7.5, 'other'), 7.25)
  assert.equal(night.enjoymentAfterNightPick(7, 7.5, 'other'), 7)
  assert.equal(night.enjoymentAfterNightPick(6, 7.5, 'same'), 7.5)
  assert.equal(night.enjoymentAfterNightPick(0, 7.5, 'this'), 7.75)
  assert.equal(night.enjoymentAfterNightPick(4, 10, 'this'), 10)
  assert.equal(night.enjoymentAfterNightPick(4, 0.25, 'other'), 0.25)
})

test('the note names the move and the bottle it was set against', () => {
  assert.equal(
    night.sameNightNote({
      previous: 7,
      next: 7.75,
      otherName: 'Pinot Noir',
      pick: 'this',
      tonight: true,
    }),
    "Moved from 7 to 7.75, just above tonight's Pinot Noir.",
  )
  assert.equal(
    night.sameNightNote({
      previous: 0,
      next: 7.5,
      otherName: 'Pinot Noir',
      pick: 'same',
      tonight: false,
    }),
    "Set to 7.5, the same as that night's Pinot Noir.",
  )
  assert.equal(
    night.sameNightNote({
      previous: 9,
      next: 9,
      otherName: 'Pinot Noir',
      pick: 'this',
      tonight: true,
    }),
    "Kept at 9, just above tonight's Pinot Noir.",
  )
})

test('a new tasted bottle starts on today, and an existing blank date stays blank', () => {
  assert.equal(
    night.openingTriedOn({
      stored: null,
      wishlist: false,
      editingExistingTried: false,
      today,
    }),
    today,
  )
  assert.equal(
    night.openingTriedOn({
      stored: null,
      wishlist: false,
      editingExistingTried: true,
      today,
    }),
    null,
  )
  assert.equal(
    night.openingTriedOn({
      stored: '2026-05-01',
      wishlist: true,
      editingExistingTried: false,
      today,
    }),
    null,
  )
  assert.equal(night.sameNightHeading(today, 'Osteria', today), 'Tonight at Osteria')
  assert.equal(night.sameNightHeading(today, '', today), 'Tonight')
  assert.match(night.sameNightHeading('2026-05-01', 'Osteria', today), /Osteria/)
  assert.equal(night.thisBottleChoice('Barolo Riserva'), 'This Barolo Riserva')
  assert.equal(night.thisBottleChoice('  '), 'This bottle')
})

test('bottles from the week around it are offered, capped, same type first', () => {
  const companions = night.sameWeekCompanions(
    [
      bottle({ id: 'same-night', name: 'Pinot Noir' }),
      bottle({ id: 'white-2d', name: 'Chablis', type: 'white', triedOn: '2026-11-30' }),
      bottle({ id: 'red-5d', name: 'Rioja', type: 'red', triedOn: '2026-11-27', purchasedAt: 'Home' }),
      bottle({ id: 'red-1d', name: 'Malbec', type: 'red', triedOn: '2026-12-01' }),
      bottle({ id: 'red-7d', name: 'Syrah', type: 'red', triedOn: '2026-11-25' }),
      bottle({ id: 'red-8d', name: 'Barolo', type: 'red', triedOn: '2026-11-24' }),
      bottle({ id: 'unrated', name: 'Gamay', type: 'red', triedOn: '2026-12-01', ratingEnjoyment: 0 }),
      bottle({ id: 'wish', name: 'Brunello', type: 'red', triedOn: '2026-12-01', status: 'wishlist' }),
      bottle({ id: 'other-place-tonight', name: 'Cava', type: 'sparkling', purchasedAt: 'Bar' }),
    ],
    { id: 'barolo', triedOn: today, purchasedAt: 'Osteria', type: 'red' },
  )
  assert.deepEqual(
    companions.map((item: { id: string }) => item.id),
    ['red-1d', 'red-5d', 'red-7d'],
  )
  assert.equal(companions[0].when, 'week')
  assert.equal(companions[0].day, '2026-12-01')
  assert.equal(companions[1].place, 'Home')
})

test('a bottle poured again within the week uses its closest day', () => {
  const companions = night.sameWeekCompanions(
    [bottle({ id: 'old', name: 'Rioja', triedOn: '2026-01-01', pours: [{ triedOn: '2026-11-29' }] })],
    { triedOn: today, purchasedAt: 'Home' },
  )
  assert.deepEqual(
    companions.map((item: { id: string; day: string }) => [item.id, item.day]),
    [['old', '2026-11-29']],
  )
  assert.deepEqual(night.sameWeekCompanions([bottle({})], { triedOn: null, purchasedAt: '' }), [])
})

test('day labels and the note for a bottle from another day', () => {
  assert.equal(night.companionDayLabel(today, today), 'today')
  assert.equal(night.companionDayLabel('2026-12-01', today), 'yesterday')
  assert.match(night.companionDayLabel('2026-11-28', today), /^on [A-Z][a-z]+day$/)
  assert.match(night.companionDayLabel('2026-11-20', today), /^on /)
  assert.equal(
    night.sameNightNote({
      previous: 7,
      next: 7.75,
      otherName: 'Rioja',
      pick: 'this',
      tonight: true,
      otherDayLabel: 'yesterday',
    }),
    'Moved from 7 to 7.75, just above the Rioja you had yesterday.',
  )
})
