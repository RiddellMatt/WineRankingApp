// "Go Pro, import all" keeps every picked wine until the account is Pro (#877).
import assert from 'node:assert/strict'
import { after, beforeEach, test } from 'node:test'
import { createServer } from 'vite'
import type { Wine } from '../src/types'
import type { HeldWine } from '../src/lib/heldBackWines'

const vite = await createServer({
  configFile: false, envDir: false, logLevel: 'error', appType: 'custom', optimizeDeps: { noDiscovery: true },
  server: { middlewareMode: true, ws: false, watch: null },
  plugins: [{
    name: 'delete-account-answer', enforce: 'pre',
    resolveId: (id) => (id === './invokeEdgeFunction' || id === './howWasIt' ? '\0stand-in' : undefined),
    load: (id) => (id === '\0stand-in' ? 'export const invokeEdgeFunction = () => globalThis.deleteAccountAnswer(); export const cancelAllHowWasIt = () => {}' : undefined),
  }],
})
after(() => vite.close())
const { addedToast, arrivedImports, asNow, compareHeld, holdOffered, importCompleted, mergeHeld, fullNow, notAdded, offerList, othersWait, ratedOnto, setApart, splitOffer, stillNew, takeWaiting, waitingScores, withoutHeld } = (await vite.ssrLoadModule('/src/lib/heldImport.ts')) as typeof import('../src/lib/heldImport')
const store = (await vite.ssrLoadModule('/src/lib/heldBackWines.ts')) as typeof import('../src/lib/heldBackWines')
const carry = (await vite.ssrLoadModule('/src/lib/guestCarryOver.ts')) as typeof import('../src/lib/guestCarryOver')
const ended = (await vite.ssrLoadModule('/src/lib/endedAccount.ts')) as typeof import('../src/lib/endedAccount')
const clear = (await vite.ssrLoadModule('/src/lib/clearLocalAccount.ts')) as typeof import('../src/lib/clearLocalAccount')
const sync = (await vite.ssrLoadModule('/src/lib/cellarSync.ts')) as typeof import('../src/lib/cellarSync')
const { deleteMyAccount } = (await vite.ssrLoadModule('/src/lib/deleteAccount.ts')) as typeof import('../src/lib/deleteAccount')
const progress = (await vite.ssrLoadModule('/src/lib/progressStorage.ts')) as typeof import('../src/lib/progressStorage')
const pending = (await vite.ssrLoadModule('/src/lib/pendingPurchase.ts')) as typeof import('../src/lib/pendingPurchase')

/** A phone's storage with room for `room` characters. */
const phone = { data: new Map<string, string>(), room: Infinity }
Object.assign(globalThis, {
  localStorage: {
    getItem: (key: string) => phone.data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      if (value.length > phone.room) throw new Error('QuotaExceededError')
      phone.data.set(key, value)
    },
    removeItem: (key: string) => void phone.data.delete(key),
    key: (index: number) => [...phone.data.keys()][index] ?? null,
    get length() {
      return phone.data.size
    },
  },
})
beforeEach(() => {
  phone.data.clear()
  phone.room = Infinity
})

let ids = 0
/** The same file picked again gives the same wines new ids. */
const wine = (name: string, more: Partial<Wine> = {}) => ({ id: `id-${++ids}`, name, winery: 'House', vintage: 2019, status: 'tried', photos: [], ...more }) as Wine
const file = (...names: string[]) => names.map((name) => wine(name))
const names = (wines: readonly Wine[]) => wines.map((each) => each.name)
const once = (wines: readonly Wine[]) => {
  assert.equal(new Set(wines.map((each) => each.id)).size, wines.length, 'one id twice in a batch')
  assert.equal(new Set(names(wines)).size, wines.length, 'one wine twice')
}

test('"Go Pro" twice with a close between holds each wine once (criterion 10)', () => {
  const picked = file('A', 'B', 'C')
  const first = mergeHeld([], picked, 'vivino')
  assert.deepEqual([names(first.wines), first.added], [['A', 'B', 'C'], picked.map((each) => each.id)])
  const second = mergeHeld(first.wines, picked, 'vivino')
  once(second.wines)
  assert.deepEqual([second.wines.length, second.added], [3, []])
})

test('"Go Pro", close, "Import N": what went in is no longer held (criterion 10)', () => {
  const picked = file('A', 'B', 'C')
  const held = mergeHeld([], picked, 'vivino').wines
  const left = mergeHeld(withoutHeld(held, picked.slice(0, 1)), picked.slice(1))
  assert.deepEqual(names(left.wines), ['B', 'C'])
  assert.deepEqual(arrivedImports(left.wines), [], 'reported by "Import N" already')
})

test('"Keep for later", then the same file again, whatever is tapped (criterion 10)', () => {
  const held = mergeHeld([], file('A', 'B', 'C')).wines
  const again = file('A', 'B', 'C')
  const goPro = mergeHeld(held, again, 'spreadsheet')
  once(goPro.wines)
  assert.deepEqual([goPro.wines.map((each) => each.id), goPro.added], [held.map((each) => each.id), []], 'the ones already held stay')
  // Room for one now, after a wine was deleted.
  const imported = mergeHeld(withoutHeld(held, again.slice(0, 1)), again.slice(1))
  once(imported.wines)
  assert.deepEqual(names(imported.wines), ['B', 'C'])
})

test('two wines of one file are never taken for each other', () => {
  const picked = [wine('Barolo', { vintage: null }), wine('Barolo', { vintage: 2016 }), wine('Barolo', { vintage: 2018 }), wine('Barolo', { vintage: 2018, winery: 'Other' })]
  assert.equal(mergeHeld([], picked).wines.length, 4)
  assert.equal(mergeHeld(mergeHeld([], picked.slice(0, 1)).wines, picked.slice(1)).wines.length, 4)
  // A bottle to try is not the one that was tasted.
  assert.equal(mergeHeld(mergeHeld([], [wine('Chablis', { status: 'wishlist' })]).wines, file('Chablis')).wines.length, 2)
})

test('without a producer, only the same row of the file is the same wine', () => {
  const cabernet = (ratingEnjoyment: number) => wine('Cabernet Sauvignon', { winery: '', vintage: null, ratingEnjoyment })
  assert.equal(mergeHeld(mergeHeld([], [cabernet(8)]).wines, [cabernet(8)]).wines.length, 1)
  assert.equal(mergeHeld(mergeHeld([], [cabernet(8)]).wines, [cabernet(6)]).wines.length, 2)
})

test('a corrected file picked again replaces what is held, under the held ids', () => {
  const held = mergeHeld([], [wine('A', { ratingEnjoyment: 8, notes: 'old', price: 10 }), wine('B', { ratingEnjoyment: 7 })], 'vivino').wines
  const again = [wine('A', { ratingEnjoyment: 10, notes: 'new', price: 12, triedOn: '2026-01-02' }), wine('B', { ratingEnjoyment: 7 })]
  for (const from of ['spreadsheet', undefined] as const) {
    const { wines, added } = mergeHeld(held, again, from)
    assert.deepEqual([wines.map((each) => each.id), added], [held.map((each) => each.id), []])
    assert.deepEqual([wines[0].ratingEnjoyment, wines[0].notes, wines[0].price, wines[0].triedOn, wines[0].importedFrom], [10, 'new', 12, '2026-01-02', from])
  }
})

test('a spreadsheet without producers can be corrected too', () => {
  const row = (name: string, ratingEnjoyment: number, triedOn: string | null = null) => wine(name, { winery: '', ratingEnjoyment, triedOn })
  assert.deepEqual(mergeHeld(mergeHeld([], [row('Tignanello', 8)]).wines, [row('Tignanello', 10)]).wines.map((each) => each.ratingEnjoyment), [10])
  // A grape alone: the same day is the same tasting.
  assert.deepEqual(mergeHeld(mergeHeld([], [row('Merlot', 8, '2026-01-02')]).wines, [row('Merlot', 10, '2026-01-02')]).wines.map((each) => each.ratingEnjoyment), [10])
})

/** One wine with a tasting of its own, as two guests can each have picked it (#918). */
const said = (note: string, more: Partial<Wine> = {}) => wine('A', { ratingEnjoyment: note.length, triedOn: `2026-01-0${note.length}`, notes: note, pours: [], ...more })
const notes = (wines: readonly Wine[]) => wines.map((each) => each.notes).sort()
const bothOrders = (wines: Wine[]) => [wines, [...wines].reverse()]

test('two picks of one wine over one held: every tasting stays, in either order (#918)', () => {
  for (const status of ['tried', 'wishlist'] as const) {
    const one = (note: string) => said(note, { status })
    for (const [before, first, second, after] of [
      ['x', 'x', 'x', ['x', 'x']],
      ['x', 'x', 'yy', ['x', 'yy']],
      ['x', 'yy', 'yy', ['x', 'yy', 'yy']],
      ['x', 'yy', 'zzz', ['x', 'yy', 'zzz']],
      [null, 'yy', 'zzz', ['yy', 'zzz']],
    ] as const) {
      const held = before ? mergeHeld([], [one(before)]).wines : []
      for (const pair of bothOrders([one(first), one(second)])) {
        const { wines, added } = mergeHeld(held, pair, 'vivino')
        assert.deepEqual(notes(wines), after, `${status}: ${before} + ${first}, ${second}`)
        for (const each of wines) assert.deepEqual([each.ratingEnjoyment, each.triedOn], [each.notes!.length, `2026-01-0${each.notes!.length}`])
        assert.deepEqual(wines.slice(0, held.length).map((each) => each.id), held.map((each) => each.id))
        assert.deepEqual(added, wines.slice(held.length).map((each) => each.id), 'only the new ones')
        // The same two again, read from the file anew.
        const again = mergeHeld(wines, pair.map((each) => ({ ...each, id: `again-${each.id}` })))
        assert.deepEqual([notes(again.wines), again.added], [after, []])
      }
    }
  }
})

test('each part of a tasting tells two picks apart (#918)', () => {
  const base = { ratingEnjoyment: 8, triedOn: '2026-01-02', notes: 'x', pours: [{ triedOn: '2026-02-02' }] }
  const held = mergeHeld([], [wine('A', base)]).wines
  for (const more of [{ ratingEnjoyment: 6 }, { triedOn: '2026-01-03' }, { notes: 'y' }, { pours: [{ triedOn: '2026-02-03' }] }]) {
    for (const pair of bothOrders([wine('A', base), wine('A', { ...base, ...more })])) {
      assert.equal(mergeHeld(held, pair).added.length, 1, JSON.stringify(more))
    }
  }
})

test('the pick with the held id takes its place before any other match (#918)', () => {
  const held = mergeHeld([], [said('x')]).wines
  for (const pair of bothOrders([said('yy', { id: held[0].id }), said('x')])) {
    const { wines, added } = mergeHeld(held, pair)
    assert.deepEqual([wines[0].id, wines[0].notes, notes(wines)], [held[0].id, 'yy', ['x', 'yy']])
    assert.equal(added.length, 1)
  }
})

test('one pick over several held of that wine replaces only the same tasting (#918)', () => {
  const held = picked(said('x'), said('yy'))
  const same = mergeHeld(held, [said('yy', { price: 12 })])
  assert.deepEqual([same.wines.map((each) => [each.id, each.notes, each.price]), same.added], [[[held[0].id, 'x', undefined], [held[1].id, 'yy', 12]], []])
  const other = mergeHeld(held, [said('zzz')])
  assert.deepEqual([notes(other.wines), other.added.length], [['x', 'yy', 'zzz'], 1])
})

test('a pick left over beside another pair does not replace the held wine left over (#918)', () => {
  const held = picked(said('x'), said('yy'))
  assert.deepEqual(notes(mergeHeld(held, [said('x'), said('x')]).wines), ['x', 'x', 'yy'])
  assert.deepEqual(notes(mergeHeld(held, [said('x'), said('zzz')]).wines), ['x', 'yy', 'zzz'])
  // Nor when the other pair is one by id.
  assert.deepEqual(notes(mergeHeld(held, [said('zzz', { id: held[0].id }), said('zzz')]).wines), ['yy', 'zzz', 'zzz'])
})

test('two guests with the same picked wine, brought to an account that holds it, keep all three (#918)', () => {
  for (const [id, note] of [['guest-1', 'yy'], ['guest-2', 'zzz']]) {
    store.saveHeldBackWines(id, picked(said(note)))
    carry.saveGuestCarryOver(id, [])
  }
  const offered = carry.offerGuestCarryOver('account')!
  const held = holdOffered(picked(said('x')), offered, [])
  assert.deepEqual(notes(held), ['x', 'yy', 'zzz'])
  assert.deepEqual(notes(holdOffered(held, offered, [])), ['x', 'yy', 'zzz'], 'the same offer again adds nothing')
  assert.equal(compareHeld(held, []).missing.length, 3, 'all go in at Pro')
})

/** A wine as "Go Pro, import all" or "Import N" holds it. */
const picked = (...wines: Wine[]) => mergeHeld([], wines).wines
const outcome = (held: readonly HeldWine[], cellar: readonly Wine[]) => {
  const { missing, sent, already } = compareHeld(held, cellar)
  return [names(missing), names(sent), names(already)]
}

test('a picked wine is left out when the cellar has exactly that wine from elsewhere', () => {
  const held = picked(...file('Alba', 'Bruma', 'Cima', 'Dolina'))
  // The first got in under its own id, the second from another phone in other capitals, the third is only on the wishlist.
  assert.deepEqual(outcome(held, [held[0], wine('bruma', { winery: 'HOUSE', notes: 'mine' }), wine('Cima', { status: 'wishlist' })]), [['Cima', 'Dolina'], ['Alba'], ['Bruma']])
})

test('a picked wine that only resembles one in the cellar goes in', () => {
  const inCellar: Partial<Wine>[] = [{ vintage: null }, { vintage: 2018 }, { winery: '' }, { winery: 'Other' }]
  for (const more of inCellar) assert.deepEqual(outcome(picked(wine('A')), [wine('A', more)]), [['A'], [], []], JSON.stringify(more))
  assert.deepEqual(outcome(picked(wine('A', { vintage: null })), [wine('A')]), [['A'], [], []])
  // A grape with no producer can be anyone's, except the same tasting.
  const merlot = (triedOn: string | null, ratingEnjoyment: number) => wine('Merlot', { winery: '', vintage: null, triedOn, ratingEnjoyment })
  for (const other of [merlot('2026-01-03', 8), merlot(null, 8)]) assert.deepEqual(outcome(picked(merlot('2026-01-02', 8)), [other]), [['Merlot'], [], []])
  for (const same of [merlot('2026-01-02', 6), merlot(null, 8)]) assert.deepEqual(outcome(picked({ ...same, id: 'x' }), [same]), [[], [], ['Merlot']])
})

test('a wine someone recorded, or an older app held, goes in whatever the cellar has', () => {
  const held = [wine('A', { notes: 'mine' }), wine('B')]
  assert.deepEqual(outcome(held, file('A', 'B')), [['A', 'B'], [], []])
  assert.deepEqual(outcome(held, [held[0]]), [['B'], ['A'], []], 'only its own id means it is there')
})

test('a file picked or imported later never replaces or removes a recorded wine that waits', () => {
  const mine = wine('A', { notes: 'mine', ratingEnjoyment: 9 })
  const merged = mergeHeld([mine], file('A'), 'vivino').wines
  assert.deepEqual([merged[0], merged.length], [mine, 2])
  assert.deepEqual(withoutHeld([mine], file('A')), [mine])
  assert.deepEqual(withoutHeld([mine], [mine]), [], 'unless it is the one that went in')
})

test('wines of one file are not taken for each other, whichever went in first, also after one is edited', () => {
  const [nonVintage, y2012, y2015] = [wine('Cuvée', { vintage: null }), wine('Cuvée', { vintage: 2012 }), wine('Cuvée', { vintage: 2015 })]
  // The upload was cut off after the first.
  assert.equal(compareHeld(picked(nonVintage, y2012), [nonVintage]).missing.length, 1)
  // "Import 1", and the others wait. Then the one in the cellar is given a year that waits.
  const held = mergeHeld([], setApart([y2012, y2015], [nonVintage])).wines
  for (const vintage of [null, 2012]) assert.equal(compareHeld(held, [{ ...nonVintage, vintage }]).missing.length, 2)
  // The same file picked again doesn't forget it.
  const again = mergeHeld(held, [wine('Cuvée', { vintage: 2012 })]).wines
  assert.equal(compareHeld(again, [{ ...nonVintage, vintage: 2012 }]).missing.length, 2)
  // The same year from elsewhere still counts.
  assert.equal(compareHeld(held, [nonVintage, wine('Cuvée', { vintage: 2012 })]).already.length, 1)
  assert.deepEqual(['apartFrom', 'fromFile', 'importedFrom'].filter((mark) => mark in store.plainWine(held[0])), [])
})

test("a guest's wines that don't fit the next account wait there, and none is lost at Pro", () => {
  // Picked first, then the guest records one of them as well.
  store.saveHeldBackWines('guest', mergeHeld([], [wine('X'), wine('X', { vintage: null }), wine('Y'), wine('Z')], 'vivino').wines)
  carry.saveGuestCarryOver('guest', [wine('Mine', { notes: 'mine' }), wine('Y', { notes: 'mine' })])
  const offered = carry.offerGuestCarryOver('account')!
  assert.deepEqual(offered.map((each) => each.fromFile ?? false), [false, false, true, true, true, true])
  const [mine, recordedY, x, xNoYear, y, z] = offered
  // The account held the same file already, and a wine of its own.
  const before = [...picked(...file('X', 'Z')), wine('Z', { notes: 'older' })]
  const held = holdOffered(before, offered, [recordedY, x])
  assert.deepEqual(held.map((each) => [each.name, each.vintage, each.notes ?? '']), [
    ['Mine', 2019, 'mine'], ['Z', 2019, ''], ['Z', 2019, 'older'], ['X', null, ''], ['Y', 2019, ''],
  ])
  // At Pro the cellar has what went in, and by then the same wines from another phone.
  assert.deepEqual(outcome(held, [recordedY, x]), [['Mine', 'Z', 'Z', 'X', 'Y'], [], []])
  assert.deepEqual(outcome(held, [recordedY, { ...x, vintage: null }, ...file('Mine', 'Z')]), [['Mine', 'Z', 'X', 'Y'], [], ['Z']])
  // The upload was tried again after the wines had been held.
  assert.deepEqual(names(holdOffered(held, offered, [recordedY, x])).sort(), names(held).sort())
  assert.equal(new Set([mine, xNoYear, y, z].map((each) => each.id)).size, 4)
})

test('an import that brought nothing and kept nothing is not reported as completed', () => {
  assert.equal(importCompleted('vivino', 0, 0, false), null)
  assert.deepEqual(importCompleted('vivino', 0, 3, false), { source: 'vivino', imported: 0, held_back: 3, pro: false })
  assert.deepEqual(importCompleted('vivino', 5, 0, true), { source: 'vivino', imported: 5, held_back: 0, pro: true })
})

test('deleting the account clears its held wines and its copy for the next account, and nobody else’s', () => {
  for (const id of ['me', 'other']) {
    store.saveHeldBackWines(id, file('A'))
    carry.saveGuestCarryOver(id, file('B'))
  }
  clear.clearLocalAccountData('me')
  assert.equal(store.loadHeldBackWines('me'), null)
  assert.equal(ended.keepGuestWines('me'), false)
  assert.deepEqual(names(store.loadHeldBackWines('other')!), ['A'])
  assert.deepEqual(names(carry.offerGuestCarryOver('next')!), ['B', 'A'])
})

test('an account whose session ends while it is being deleted is cleared too, and a deletion that failed removes nothing', async (t) => {
  t.mock.method(console, 'error', () => {})
  const page = globalThis as unknown as { deleteAccountAnswer: () => Promise<unknown> }
  const ok = { data: { ok: true, appleAccess: 'removed' }, error: null }
  const failed = { data: { error: 'No' }, error: null }
  for (const [answer, next] of [[ok, null], [ok, 'other'], [failed, null]] as const) {
    for (const id of ['me', 'other']) store.saveHeldBackWines(id, file('A'))
    progress.setActiveProgressUser('me')
    page.deleteAccountAnswer = async () => {
      // The server's ending the session comes first; a guest's wines are set aside then.
      ended.keepGuestWines('me')
      progress.setActiveProgressUser(next)
      return answer
    }
    const deleting = deleteMyAccount({ login: 'guest' })
    if (answer === ok) await deleting
    else await assert.rejects(deleting)
    progress.setActiveProgressUser(null)
    assert.equal(store.loadHeldBackWines('me')?.length ?? 0, answer === ok ? 0 : 1)
    assert.equal(carry.offerGuestCarryOver('third')?.length ?? 0, answer === ok ? 0 : 1)
    assert.equal(store.loadHeldBackWines('other')?.length, 1)
  }
})

test('a preview leaves out what arrived while it was open, and nothing else', () => {
  const [mine, again, other] = file('A', 'A', 'B')
  assert.equal(stillNew([again, other], [mine], new Set([mine.id])).length, 2, 'the file reader let it through')
  assert.deepEqual(names(stillNew([again, other], [mine], new Set())), ['B'])
})

test('"Choose a different file" drops only what the tap added (criterion 13)', () => {
  const kept = mergeHeld([], file('A', 'B')).wines
  const tapped = mergeHeld(kept, file('B', 'C', 'D'), 'vivino')
  const dropped = new Set(tapped.added)
  assert.deepEqual(names(tapped.wines.filter((each) => !dropped.has(each.id))), ['A', 'B'])
})

test('wines that arrive are counted for the file they came from', () => {
  const held = mergeHeld(mergeHeld([], file('A', 'B'), 'vivino').wines, file('C')).wines
  assert.deepEqual(arrivedImports(held), [{ source: 'vivino', count: 2 }])
  assert.equal('importedFrom' in store.plainWine(held[0]), false)
})

test('a full phone says so, and what it held stays (criterion 11)', () => {
  assert.equal(store.saveHeldBackWines('me', file('A')), true)
  phone.room = 10
  assert.equal(store.saveHeldBackWines('me', file('A', 'B')), false)
  assert.deepEqual(names(store.loadHeldBackWines('me')!), ['A'])
  assert.equal(store.saveHeldBackWines('me', null), true)
  assert.equal(store.loadHeldBackWines('me'), null)
})

test("a guest's held wines are offered to the next account with their cellar (criterion 8)", () => {
  store.saveHeldBackWines('guest', mergeHeld([], file('B', 'C'), 'vivino').wines)
  carry.saveGuestCarryOver('guest', file('A'))
  const offered = carry.offerGuestCarryOver('account')!
  assert.deepEqual(names(offered), ['A', 'B', 'C'])
  once(offered)
  assert.ok(offered.every((each) => !('importedFrom' in each)))
  carry.answerGuestCarryOver('account', offered)
  assert.equal(store.loadHeldBackWines('guest'), null, 'answered: the guest no longer needs them')
})

test('a guest with an empty cellar whose session ended keeps the picked wines', () => {
  assert.equal(ended.keepGuestWines('guest'), false)
  store.saveHeldBackWines('guest', file('A'))
  assert.equal(ended.keepGuestWines('guest'), true)
  assert.deepEqual(names(carry.offerGuestCarryOver('account')!), ['A'])
})

test("a phone too full for the held wines still brings the guest's cellar", () => {
  store.saveHeldBackWines('guest', file(...Array.from({ length: 30 }, (_, n) => `Held ${n}`)))
  phone.room = 600
  carry.saveGuestCarryOver('guest', file('A'))
  assert.deepEqual(names(carry.offerGuestCarryOver('account')!), ['A'])
})

test('a payment waiting for approval is told apart from one that failed', () => {
  for (const error of [{ code: '20', message: 'The payment is pending.' }, new Error('The payment is pending.')]) assert.equal(pending.isPaymentPending(error), true)
  for (const error of [new Error('The store is down.'), { code: '1' }, null]) assert.equal(pending.isPaymentPending(error), false)
})

const cellarOf = (tried: number, wishlist = 0) => [
  ...Array.from({ length: tried }, (_, n) => wine(`Mine ${n}`)),
  ...Array.from({ length: wishlist }, (_, n) => wine(`Saved ${n}`, { status: 'wishlist' })),
]
const at = (addedAt: number, more: Partial<HeldWine> = {}) => ({ addedAt, ...more })
const split = (offered: HeldWine[], cellar: Wine[]) => {
  const { fits, waits } = splitOffer(offered, cellar)
  return [names(fits), names(waits)]
}

test('a guest offer fills the room the account has left, oldest first, and the rest waits (#897)', () => {
  const offered = [wine('New', at(3)), wine('Old', at(1)), wine('Middle', at(2))]
  assert.deepEqual(split(offered, cellarOf(17)), [['New', 'Old', 'Middle'], []])
  assert.deepEqual(split(offered, cellarOf(18)), [['Old', 'Middle'], ['New']])
  for (const full of [20, 23]) assert.deepEqual(split(offered, cellarOf(full)), [[], ['New', 'Old', 'Middle']])
})

test('the wishlist has its own room (#897)', () => {
  const bottles = [wine('Later', at(2, { status: 'wishlist' })), wine('First', at(1, { status: 'wishlist' })), wine('Tried', at(3))]
  assert.deepEqual(split(bottles, cellarOf(0, 4)), [['First', 'Tried'], ['Later']])
  assert.deepEqual(split(bottles, cellarOf(20, 4)), [['First'], ['Later', 'Tried']])
  assert.deepEqual(split(bottles, cellarOf(20, 3)), [['Later', 'First'], ['Tried']])
  assert.deepEqual(split(bottles, cellarOf(19, 7)), [['Tried'], ['Later', 'First']])
})

test('a recorded wine is offered whatever the account has; a picked one it has exactly is not, and takes no room (#897)', () => {
  const picked = { fromFile: true as const }
  const offered = [wine('Mine 0', at(1)), wine('Mine 1', at(2, picked)), wine('Mine 2', at(3, { ...picked, vintage: 2012 })), wine('Mine 3', at(4, { ...picked, winery: 'Other' }))]
  assert.deepEqual(split(offered, cellarOf(18)), [['Mine 0', 'Mine 2'], ['Mine 3']])
  assert.deepEqual(split(offered, cellarOf(20)), [[], ['Mine 0', 'Mine 2', 'Mine 3']])
})

test('wines that an unanswered try got in need no more room and are not held (#897)', () => {
  const offered = [wine('A', at(1)), wine('B', at(2, { fromFile: true })), wine('C', at(3))]
  const cellar = [...cellarOf(18), offered[0], { ...offered[1], name: 'Edited since' }]
  assert.deepEqual(split(offered, cellar), [[], ['C']])
  const { waits } = splitOffer(offered, cellar)
  assert.deepEqual(names(holdOffered([], offered, offered.filter((each) => !waits.includes(each)))), ['C'])
})

test('one and several waiting wines read right (#897)', () => {
  assert.equal(othersWait(1), 'The other one stays on this device and goes in as soon as you go Pro.')
  assert.equal(othersWait(3), 'The other 3 stay on this device and go in as soon as you go Pro.')
})

test('a tap that added none says the account filled up, for one wine and several (#897)', () => {
  assert.equal(fullNow(1), 'Your free account is full now. The wine stays on this device and goes in as soon as you go Pro.')
  assert.equal(fullNow(3), 'Your free account is full now. The 3 wines stay on this device and go in as soon as you go Pro.')
})

test('"Not now" after a failed try says what happens to the wines, and nothing that may not be so (#946)', () => {
  assert.equal(notAdded(2, false, 'asked'), "Your wines weren't added. We'll ask again next time you open Decanti.")
  assert.equal(notAdded(1, false, 'asked'), "Your wine wasn't added. We'll ask again next time you open Decanti.")
  assert.equal(notAdded(2, false, null), "Your wines weren't added.", 'the phone could not save it')
  assert.equal(notAdded(2, true, 'asked'), "We couldn't tell if your wines were added. If not, we'll ask again next time you open Decanti.")
  assert.equal(notAdded(1, true, null), "We couldn't tell if your wine was added.")
  assert.equal(notAdded(1, false, 'pro'), "Your wine wasn't added. It goes in as soon as you go Pro.")
  assert.equal(notAdded(2, false, 'here'), "Your wines weren't added. They're still on this device.")
})

test('the offer names the one list its wines are for, and the account when they are of both kinds (#897)', () => {
  const bottle = wine('Bottle', { status: 'wishlist' })
  const tried = wine('Tried')
  assert.equal(offerList({ fits: [tried], waits: [wine('Other')] }), 'cellar')
  assert.equal(offerList({ fits: [], waits: [bottle] }), 'wishlist')
  assert.equal(offerList({ fits: [bottle], waits: [tried] }), 'account')
  assert.equal(offerList({ fits: [], waits: [bottle, tried] }), 'account')
})

test('the same wines without a rating, picked again, are held once and never replace a score (#939)', () => {
  const unrated = () => ['A', 'B'].map((name) => wine(name, { ratingEnjoyment: 0, rating: 0 }))
  const first = mergeHeld([], unrated(), 'spreadsheet').wines
  const twice = mergeHeld(first, unrated(), 'spreadsheet')
  assert.deepEqual([names(twice.wines), twice.added], [['A', 'B'], []])
  // Rated since in the cellar: left out at Pro, so the score stays.
  const cellar = [wine('A', { ratingEnjoyment: 9, rating: 9 })]
  const { missing, already } = compareHeld(twice.wines, cellar)
  assert.deepEqual([names(missing), names(already)], [['B'], ['A']])

  // Held with a score, then a list without scores: the score stays, and no wine is lost or doubled.
  const rated = mergeHeld([], [wine('A', { ratingEnjoyment: 8, rating: 8, notes: 'Plum' })], 'vivino').wines
  const after = mergeHeld(rated, unrated())
  assert.deepEqual(after.wines.map((each) => [each.name, each.ratingEnjoyment, each.notes]), [['A', 8, 'Plum'], ['B', 0, undefined]])
  assert.equal(after.wines[0].id, rated[0].id)
  assert.equal(after.wines[0].importedFrom, undefined)
  // The other way round it gets its score.
  assert.deepEqual(mergeHeld(first, [wine('A', { ratingEnjoyment: 8, rating: 8 })]).wines.map((each) => each.ratingEnjoyment), [8, 0])
})

test('a file without ratings never deletes a score that waits (#939)', () => {
  const waiting = picked(wine('A', { ratingEnjoyment: 9, rating: 9, triedOn: '2026-01-02', notes: 'kept' }))
  const bare = wine('A', { ratingEnjoyment: 0, rating: 0, triedOn: null, notes: '' })
  // The unrated copy went in: the rated one still waits, and isn't taken for it at Pro.
  const left = withoutHeld(waiting, [bare])
  assert.deepEqual(notes(left), ['kept'])
  assert.deepEqual(names(compareHeld(left, [bare]).already), [])
})

const scored = (more: Partial<Wine> = {}) => wine('A', { ratingEnjoyment: 9, rating: 9, triedOn: '2026-01-02', notes: 'kept', pours: [], ...more })
const unrated = (more: Partial<Wine> = {}) => wine('A', { ratingEnjoyment: 0, rating: 0, triedOn: null, notes: '', pours: [], ...more })
const what = (wines: readonly Wine[]) => wines.map((each) => [each.ratingEnjoyment, each.triedOn, each.notes])

test('a wine that waits with a score goes in where a file has it without one (#939)', () => {
  for (const held of [picked(scored()), [scored()]]) {
    const taken = takeWaiting(held, [unrated()])
    assert.deepEqual([what(taken.now), taken.left], [[[9, '2026-01-02', 'kept']], []])
    assert.equal(taken.now[0].id, held[0].id)
    assert.equal('fromFile' in taken.now[0], false)
  }
  // Its own note and day come along.
  const both = takeWaiting(picked(scored()), [unrated({ notes: 'bare', triedOn: '2026-02-03' })]).now[0]
  assert.deepEqual([both.notes, both.triedOn, both.pours], ['kept\n\nbare', '2026-01-02', [{ triedOn: '2026-02-03' }]])
  // Two that wait: one place, one score, and the other still waits.
  const two = takeWaiting(picked(scored(), scored({ ratingEnjoyment: 6, notes: 'other' })), [unrated()])
  assert.deepEqual([what(two.now), what(two.left)], [[[9, '2026-01-02', 'kept']], [[6, '2026-01-02', 'other']]])
})

test('the other way round, a held note and day come with the rated wine (#939)', () => {
  const taken = takeWaiting(picked(unrated({ notes: 'held', triedOn: '2026-02-03' })), [scored({ notes: '', triedOn: null })])
  assert.deepEqual([what(taken.now), taken.left], [[[9, '2026-02-03', 'held']], []])
})

test('both wait: one wine, with the score and both notes, in either order and twice (#939)', () => {
  const bare = unrated({ notes: 'bare' })
  for (const [first, second] of [[scored(), bare], [bare, scored()]]) {
    const once = mergeHeld(mergeHeld([], [first]).wines, [second]).wines
    const again = mergeHeld(once, [second]).wines
    for (const held of [once, again]) {
      assert.deepEqual([held.length, held[0].ratingEnjoyment, held[0].triedOn], [1, 9, '2026-01-02'])
      assert.deepEqual(held[0].notes!.split('\n\n').sort(), ['bare', 'kept'])
    }
  }
  assert.deepEqual(what(mergeHeld(picked(unrated({ notes: 'bare' })), [unrated()]).wines), [[0, null, 'bare']])
})

test('at Pro, a held score goes onto the cellar’s unrated copy, once (#939)', () => {
  const held = picked(scored())
  const cellar = [unrated({ notes: 'typed since', photos: ['p'] as never })]
  const { missing, already, rate } = compareHeld(held, cellar)
  assert.deepEqual([missing.length, already.length, rate.map((each) => each.onto)], [0, 0, [cellar[0].id]])
  const [rated] = ratedOnto(rate, cellar)
  assert.deepEqual([rated.id, rated.ratingEnjoyment, rated.rating, rated.triedOn, rated.notes, rated.photos], [cellar[0].id, 9, 9, '2026-01-02', 'kept\n\ntyped since', ['p']])
  assert.deepEqual(names(compareHeld(held, [rated]).already), ['A'])
  // Rated since on the cellar's: that score stands.
  assert.deepEqual(ratedOnto(rate, [{ ...cellar[0], ratingEnjoyment: 5 }]), [])
  assert.throws(() => ratedOnto(rate, []))
  // Two that wait against one in the cellar: the second goes in as its own.
  const two = compareHeld(picked(scored(), scored({ ratingEnjoyment: 6, notes: 'other' })), cellar)
  assert.deepEqual([two.rate.length, what(two.missing)], [1, [[6, '2026-01-02', 'other']]])
})

test('a guest’s score isn’t left out for the account’s unrated copy (#939)', () => {
  const offered = picked(scored())
  const cellar = [unrated()]
  const { fits, waits, rate } = splitOffer(offered, cellar)
  // It goes onto the account's wine: no second one, and no free place used (also in a full cellar).
  assert.deepEqual([fits, waits, rate.map((each) => [each.held.id, each.onto])], [[], [], [[offered[0].id, cellar[0].id]]])
  // A wine the guest recorded themselves goes in beside its twin, as before (#897).
  assert.deepEqual([splitOffer([scored()], cellar).fits.length, splitOffer([scored()], cellar).rate], [1, []])
  // The guest has it unrated, the account holds it rated: the score still waits.
  assert.deepEqual(what(holdOffered(picked(scored()), [unrated({ fromFile: true } as never)], [{ ...unrated(), fromFile: true } as Wine])), [[9, '2026-01-02', 'kept']])
})

test('the wines of a file that wait with a score are counted, so the preview is true about them (#939)', () => {
  const held = picked(scored(), wine('B', { ratingEnjoyment: 0, rating: 0 }))
  assert.equal(waitingScores(held, [unrated(), wine('B', { ratingEnjoyment: 0 }), wine('C', { ratingEnjoyment: 0 })]).size, 1)
  // One held score counts once, and a wine the file rates isn't counted.
  assert.equal(waitingScores(held, [unrated(), unrated()]).size, 1)
  assert.equal(waitingScores(held, [scored()]).size, 0)
  // With the wine that goes in for each, whose type the preview goes by (#998).
  const file = unrated({ type: 'Red' })
  assert.equal(waitingScores(picked(scored({ type: 'White' })), [file]).get(file.id)?.type, 'White')
})

test('what this phone changed while the wines to rate were read is kept (#939)', () => {
  const [kept, edited, gone, elsewhere] = [unrated(), unrated(), unrated(), unrated()]
  const changed = { ...edited, notes: 'typed meanwhile' }
  // Unchanged here: what was just read. Edited here: the edit. Removed here: gone. Never shown here: as read.
  const read = [{ ...kept, notes: 'newer' }, edited, gone, elsewhere]
  assert.deepEqual(asNow(read, [kept, edited, gone], [kept, changed]), [read[0], changed, elsewhere])
})

test('the toast says a score that went onto a wine already there as that (#939)', () => {
  assert.equal(addedToast(2, 0), 'Added 2 wines to your cellar.')
  assert.equal(addedToast(0, 1), 'Added your score to 1 wine in your cellar.')
  assert.equal(addedToast(1, 3), 'Added 1 wine to your cellar, and your scores to 3 already there.')
})

const PHOTO = `data:image/jpeg;base64,${'A'.repeat(2000)}`
const queued = () => sync.loadOutbox('me').flatMap((entry) => (entry.op === 'upsert' ? [entry.wine] : []))

test('a waiting wine keeps its photo on a full phone: the queue takes it whole or not at all (#1026)', () => {
  // Recorded by the person, with a photo that was never uploaded; the file has the same wine without a rating.
  const held = [scored({ photos: [PHOTO] })]
  assert.ok(store.saveHeldBackWines('me', held))
  const { now, left } = takeWaiting(held, [unrated()])
  assert.deepEqual([now[0].id, now[0].photos, left], [held[0].id, [PHOTO], []])
  const queue = sync.queueUpsert(sync.loadOutbox('me'), now[0], undefined, 1)
  phone.room = 1500
  assert.equal(sync.saveOutbox('me', queue, true), false)
  assert.deepEqual([queued(), store.loadHeldBackWines('me')?.[0].photos], [[], [PHOTO]])
  // Room again, and the app closes before the waiting copy is let go of: it is known as the one in the queue, so never twice.
  phone.room = Infinity
  assert.equal(sync.saveOutbox('me', queue, true), true)
  assert.deepEqual(queued()[0].photos, [PHOTO])
  const after = compareHeld(store.loadHeldBackWines('me')!, sync.applyOutbox([], sync.loadOutbox('me')))
  assert.deepEqual([after.missing, names(after.sent), after.already, after.rate], [[], ['A'], [], []])
})

test('queueing a waiting wine or its score never costs another queued wine its photo (#1026)', () => {
  sync.saveOutbox('me', sync.queueUpsert([], wine('Earlier', { photos: [PHOTO] }), undefined, 1))
  phone.room = phone.data.get(sync.cellarOutboxKey('me'))!.length + 10
  const [onto] = ratedOnto([{ held: picked(scored())[0], onto: 'mine' }], [unrated({ id: 'mine' })])
  assert.equal(sync.saveOutbox('me', sync.queueUpsert(sync.loadOutbox('me'), onto, undefined, 2), true), false)
  assert.deepEqual([names(queued()), queued()[0].photos], [['Earlier'], [PHOTO]])
})
