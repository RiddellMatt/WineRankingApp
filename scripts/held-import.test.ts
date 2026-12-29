// "Go Pro, import all" keeps every picked wine until the account is Pro (#877).
import assert from 'node:assert/strict'
import { after, beforeEach, test } from 'node:test'
import { createServer } from 'vite'
import type { Wine } from '../src/types'

const vite = await createServer({
  configFile: false, envDir: false, logLevel: 'error', appType: 'custom', optimizeDeps: { noDiscovery: true },
  server: { middlewareMode: true, ws: false, watch: null },
})
after(() => vite.close())
const { arrivedImports, mergeHeld, stillNew, withoutHeld } = (await vite.ssrLoadModule('/src/lib/heldImport.ts')) as typeof import('../src/lib/heldImport')
const store = (await vite.ssrLoadModule('/src/lib/heldBackWines.ts')) as typeof import('../src/lib/heldBackWines')
const carry = (await vite.ssrLoadModule('/src/lib/guestCarryOver.ts')) as typeof import('../src/lib/guestCarryOver')
const ended = (await vite.ssrLoadModule('/src/lib/endedAccount.ts')) as typeof import('../src/lib/endedAccount')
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
  assert.equal(mergeHeld([picked[0]], picked.slice(1)).wines.length, 4)
  // A bottle to try is not the one that was tasted.
  assert.equal(mergeHeld([wine('Chablis', { status: 'wishlist' })], file('Chablis')).wines.length, 2)
})

test('without a producer, only the same row of the file is the same wine', () => {
  const cabernet = (ratingEnjoyment: number) => wine('Cabernet Sauvignon', { winery: '', vintage: null, ratingEnjoyment })
  assert.equal(mergeHeld([cabernet(8)], [cabernet(8)]).wines.length, 1)
  assert.equal(mergeHeld([cabernet(8)], [cabernet(6)]).wines.length, 2)
})

test('a preview leaves out what arrived while it was open, and nothing else', () => {
  const [mine, picked, other] = file('A', 'A', 'B')
  assert.equal(stillNew([picked, other], [mine], new Set([mine.id])).length, 2, 'the file reader let it through')
  assert.deepEqual(names(stillNew([picked, other], [mine], new Set())), ['B'])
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
  carry.answerGuestCarryOver('account')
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
