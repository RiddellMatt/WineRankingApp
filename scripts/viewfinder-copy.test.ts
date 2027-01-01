import assert from 'node:assert/strict'
import test from 'node:test'
import { FREE_WINE_LIMIT } from '../src/config.ts'
import { finderCopy, finderLocked, type FinderFacts } from '../src/lib/viewfinderCopy.ts'

// The Add tab's frame (#1016): its words never disagree with what its button does.

const FACTS: FinderFacts = {
  mode: 'label', wish: false, tried: 8, cellarKnown: true, rated: true, quiz: false, cellarFull: false, wishlistFull: false, shelfReady: true, shelfNeedsPro: false, online: true,
}
const say = (facts: Partial<FinderFacts>) => finderCopy({ ...FACTS, ...facts })
const all = (facts: Partial<FinderFacts>) => Object.values(say(facts)).join(' ')

test('each way to scan asks its own question', () => {
  assert.deepEqual(say({}), { title: 'Point at a label', detail: 'Decanti fills it in. You give it a score.' })
  assert.equal(say({ mode: 'menu' }).title, 'Which one should you order?')
  assert.equal(say({ mode: 'shelf' }).title, 'Which one should you buy?')
  assert.match(all({ wish: true }), /want-to-try list, not in your cellar/)
})

test('someone with no wines is told where to start, but not before the cellar has loaded', () => {
  assert.equal(say({ tried: 0, rated: false }).title, 'Your first bottle starts here')
  assert.equal(say({ tried: 0, rated: false, cellarKnown: false }).title, 'Point at a label')
  for (const mode of ['menu', 'shelf'] as const) {
    assert.match(all({ mode, tried: 0, rated: false }), /Rate a few wines first/)
    assert.doesNotMatch(all({ mode, tried: 0, rated: false, cellarKnown: false }), /Rate a few/)
  }
})

test('it says what the picks go by', () => {
  assert.match(all({ mode: 'menu' }), /by your scores/)
  assert.match(all({ mode: 'menu', rated: false, quiz: true }), /by your quiz answers/)
  assert.match(all({ mode: 'menu', rated: true, quiz: true }), /by your scores/)
  assert.match(all({ mode: 'menu', rated: false }), /Rate a few wines first/, 'wines without a score rank nothing')
})

test('only a label with nowhere to go is locked, and then the words say Pro', () => {
  const full = { cellarFull: true, tried: FREE_WINE_LIMIT }
  for (const mode of ['label', 'menu', 'shelf'] as const) {
    for (const wish of [false, true]) {
      for (const cellarFull of [false, true]) {
        for (const wishlistFull of [false, true]) {
          const facts = { ...FACTS, mode, wish, cellarFull, wishlistFull }
          assert.equal(finderLocked(facts), /go Pro/.test(all(facts)), JSON.stringify(facts))
        }
      }
    }
  }
  assert.match(all(full), /20 of 20 wines\. Tap the button to go Pro\. Menus, shelves and want to try still work\./)
  // More wines than the free plan holds, from a time on Pro.
  assert.match(all({ cellarFull: true, tried: 24 }), /The free plan holds 20 wines\./)
})

test('a shelf with no free AI scan left is locked and says so; a label and a menu are not (#1070)', () => {
  const out = { shelfReady: false, shelfNeedsPro: true }
  assert.equal(finderLocked({ ...FACTS, ...out, mode: 'shelf' }), true)
  assert.deepEqual(say({ ...out, mode: 'shelf' }), { title: 'Which one should you buy?', detail: 'No free AI scans left. Pro includes shelf scans.' })
  for (const mode of ['label', 'menu'] as const) {
    assert.equal(finderLocked({ ...FACTS, ...out, mode }), false)
    assert.deepEqual(say({ ...out, mode }), say({ mode }))
  }
  // The scan may still come back: the camera opens, so no lock.
  assert.equal(finderLocked({ ...FACTS, mode: 'shelf', shelfReady: false }), false)
})

test('what "still works" leaves out what does not', () => {
  const full = { cellarFull: true, tried: FREE_WINE_LIMIT }
  assert.match(all({ ...full, wishlistFull: true }), /Menus and shelves still work\./)
  assert.match(all({ ...full, shelfReady: false }), /Menus and want to try still work\./)
  assert.match(all({ ...full, shelfReady: false, wishlistFull: true }), /Menus still work\./)
  assert.match(all({ wish: true, wishlistFull: true }), /used all 5 free spots.*Menus and shelves still work\./)
  assert.match(all({ mode: 'shelf', shelfReady: false }), /takes an AI scan/)
  // No signal: a shelf can't be read, and the offline message needs the room.
  assert.equal(say({ ...full, online: false }).detail, '20 of 20 wines. Tap the button to go Pro.')
  assert.doesNotMatch(all({ wish: true, wishlistFull: true, online: false }), /still work/)
})
