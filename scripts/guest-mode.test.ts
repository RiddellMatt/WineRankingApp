import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import { FREE_AI_SCANS, GUEST_AI_SCANS, freeAiScansFor } from '../supabase/functions/_shared/scanQuota'

const store = new Map<string, string>()
;(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
}

const { guestNudgeDue, GUEST_NUDGE_EVERY, GUEST_NUDGE_FROM } = await import('../src/lib/guestNudge')
const { acceptGuestCarryOver, answerGuestCarryOver, clearGuestCarryOver, declineGuestCarryOver, forgetDeletedAccount, keepOfferFor, offerGuestCarryOver, saveGuestCarryOver } = await import('../src/lib/guestCarryOver')

beforeEach(() => store.clear())

test('guests get fewer free scans than saved accounts', () => {
  assert.equal(freeAiScansFor(true), GUEST_AI_SCANS)
  assert.equal(freeAiScansFor(false), FREE_AI_SCANS)
  assert.ok(GUEST_AI_SCANS < FREE_AI_SCANS)
})

test('the cellar nudge waits for a few wines and backs off after Not now', () => {
  assert.equal(guestNudgeDue(GUEST_NUDGE_FROM - 1, 0, null), false)
  assert.equal(guestNudgeDue(GUEST_NUDGE_FROM, 0, null), true)
  assert.equal(guestNudgeDue(4, 0, 3), false)
  assert.equal(guestNudgeDue(3 + GUEST_NUDGE_EVERY, 0, 3), true)
})

const wine = { id: 'old', name: 'A', withFriendIds: ['x'] } as never

test('carried-over wines go to a different account, with ids that stay, until it answers (#452)', () => {
  saveGuestCarryOver('guest', [wine])
  assert.equal(offerGuestCarryOver('guest'), null)
  const first = offerGuestCarryOver('other', () => 'new')
  assert.deepEqual(first?.map((w) => [w.id, w.withFriendIds]), [['new', []]])
  assert.deepEqual(offerGuestCarryOver('other', () => 'newer')?.map((w) => w.id), ['new'], 'offered again with the same ids')
  assert.equal(offerGuestCarryOver('third'), null, 'kept for the account it was offered to')
  answerGuestCarryOver('other', first!)
  assert.equal(offerGuestCarryOver('other'), null)
})

test('one guest saving their account leaves the wines of another alone (#452)', () => {
  saveGuestCarryOver('first', [wine])
  saveGuestCarryOver('second', [wine])
  clearGuestCarryOver('second')
  assert.equal(offerGuestCarryOver('other', () => 'new')?.length, 1)
})

test('wines offered to a guest who never answered are offered to whoever comes after that guest (#452)', () => {
  saveGuestCarryOver('first', [wine])
  assert.equal(offerGuestCarryOver('second', () => 'for-second', true)?.length, 1)
  assert.deepEqual(offerGuestCarryOver('second', () => 'other', true)?.map((w) => w.id), ['for-second'], 'still theirs while they are here')
  // The second guest is gone too, however that happened, and no guest account opens again.
  assert.deepEqual(offerGuestCarryOver('ann', () => 'for-ann')?.map((w) => w.id), ['for-ann'])
  assert.equal(offerGuestCarryOver('bob'), null, "Ann can come back, so they wait for her")
  assert.equal(offerGuestCarryOver('ann')?.length, 1)
})

test('a guest who saved their account keeps the offer, whoever signs in next (#452)', () => {
  saveGuestCarryOver('first', [wine])
  offerGuestCarryOver('second', () => 'new', true)
  keepOfferFor('second')
  assert.equal(offerGuestCarryOver('ann'), null)
  assert.equal(offerGuestCarryOver('second')?.length, 1)
})

/** The module as a newly opened app has it: what the phone keeps, and nothing from memory. */
let launches = 0
const relaunch = (): Promise<typeof import('../src/lib/guestCarryOver')> => import(`../src/lib/guestCarryOver?launch=${++launches}`)

/** What Ann's sheet showed. */
const shown = [{ id: 'for-ann' }]
const ids = (offered: { id: string }[] | null) => offered?.map((w) => w.id) ?? null

test('"Not now" straight after a failed Add keeps the wines for the next launch, and there it ends the offer (#946)', async () => {
  let app = await relaunch()
  app.saveGuestCarryOver('first', [wine])
  app.offerGuestCarryOver('ann', () => 'for-ann')
  app.declineGuestCarryOver('ann', shown)
  assert.equal((await relaunch()).offerGuestCarryOver('ann'), null, 'never tapped: no')

  app.saveGuestCarryOver('first', [wine])
  app.offerGuestCarryOver('ann', () => 'for-ann')
  app.acceptGuestCarryOver('ann', shown)
  assert.equal(app.isRepeatOffer('ann', shown), false, 'the sheet that was tapped on')
  app.forgetDeletedAccount('first')
  app.declineGuestCarryOver('ann', shown)
  assert.equal(app.offerGuestCarryOver('ann'), null, 'not again before the next launch')
  assert.equal(app.offerGuestCarryOver('bob'), null)

  app = await relaunch()
  assert.deepEqual(ids(app.offerGuestCarryOver('ann', () => 'other')), ['for-ann'], 'with the same ids, so none goes in twice')
  assert.equal(app.isRepeatOffer('ann', shown), true)
  app.declineGuestCarryOver('ann', shown)
  assert.equal((await relaunch()).offerGuestCarryOver('ann'), null, 'a clear answer')
})

test('a guest met after "Not now" is still offered to the same account, without what was put off (#946)', async () => {
  const app = await relaunch()
  app.saveGuestCarryOver('first', [wine])
  app.offerGuestCarryOver('ann', () => 'for-ann')
  app.acceptGuestCarryOver('ann', shown)
  app.declineGuestCarryOver('ann', shown)
  app.saveGuestCarryOver('third', [wine])
  assert.deepEqual(ids(app.offerGuestCarryOver('ann', () => 'new')), ['new'])
})

test('an answer to a second guest\u2019s offer leaves the wines put off in the same run as they were (#946)', async () => {
  const second = [{ id: 'second' }]
  const answers: Record<string, (app: typeof import('../src/lib/guestCarryOver')) => void> = {
    // The upload worked, and both "Keep for later" and "Go Pro, bring all" once they are held.
    'Add, or held for Pro': (app) => {
      app.acceptGuestCarryOver('ann', second)
      app.answerGuestCarryOver('ann', second)
    },
    'Not now': (app) => assert.equal(app.declineGuestCarryOver('ann', second), false, 'not asked again'),
    'Add that failed, then Not now': (app) => {
      app.acceptGuestCarryOver('ann', second)
      assert.equal(app.declineGuestCarryOver('ann', second), true, 'asked again')
    },
    'this device\u2019s own wines': (app) => {
      app.answerGuestCarryOver('ann', [{ id: 'device' }])
      app.answerGuestCarryOver('ann', second)
    },
  }
  for (const [answer, tap] of Object.entries(answers)) {
    store.clear()
    let app = await relaunch()
    app.saveGuestCarryOver('first', [wine])
    app.offerGuestCarryOver('ann', () => 'for-ann')
    app.acceptGuestCarryOver('ann', shown)
    assert.equal(app.declineGuestCarryOver('ann', shown), true)
    app.saveGuestCarryOver('third', [wine])
    assert.deepEqual(ids(app.offerGuestCarryOver('ann', () => 'second')), ['second'], answer)
    tap(app)
    assert.equal(app.offerGuestCarryOver('ann'), null, `${answer}: nothing more in this run`)
    app = await relaunch()
    const left = app.offerGuestCarryOver('ann')
    assert.deepEqual(ids(left), answer.includes('failed') ? ['for-ann', 'second'] : ['for-ann'], `${answer}: at the next launch`)
    assert.equal(app.isRepeatOffer('ann', left!), true)
  }
})

test('wines found in the account are done, the rest of that guest\u2019s stay (#946)', async () => {
  const app = await relaunch()
  app.saveGuestCarryOver('first', [wine, wine])
  let n = 0
  app.offerGuestCarryOver('ann', () => `w${++n}`)
  app.answerGuestCarryOver('ann', [{ id: 'w1' }, { id: 'hers' }])
  app.answerGuestCarryOver('bob', [{ id: 'w2' }])
  assert.deepEqual(ids(app.offerGuestCarryOver('ann')), ['w2'])
})

/** A phone with no room left for anything more. */
async function whileFull(run: () => unknown) {
  const { setItem } = localStorage
  localStorage.setItem = () => {
    throw new Error('QuotaExceededError')
  }
  try {
    await run()
  } finally {
    localStorage.setItem = setItem
  }
}

test('a tap the phone has no room to save still counts while the app is open (#946)', async () => {
  for (const fullAtTheOffer of [false, true]) {
    store.clear()
    const app = await relaunch()
    const heard: string[] = []
    app.onGuestCopyForgotten((gone) => heard.push(...gone))
    app.saveGuestCarryOver('first', [wine])
    if (!fullAtTheOffer) app.offerGuestCarryOver('ann', () => 'for-ann')
    await whileFull(() => {
      if (fullAtTheOffer) app.offerGuestCarryOver('ann', () => 'for-ann')
      app.acceptGuestCarryOver('ann', shown)
      app.clearGuestCarryOver('first')
      app.forgetDeletedAccount('first')
      assert.deepEqual(heard, [], 'the sheet stays')
      assert.deepEqual(ids(app.offerGuestCarryOver('ann')), ['for-ann'])
      app.declineGuestCarryOver('ann', shown)
    })
    assert.equal(app.offerGuestCarryOver('ann'), null)
    // With nothing deleted, what the phone has is offered at the next launch.
    if (!fullAtTheOffer) continue
    app.answerGuestCarryOver('ann', shown)
    assert.equal((await relaunch()).offerGuestCarryOver('ann'), null)
  }
})

test('"Not now" on a full phone loses nothing at the next launch (#946)', async () => {
  const app = await relaunch()
  app.saveGuestCarryOver('first', [wine])
  app.offerGuestCarryOver('ann', () => 'for-ann')
  await whileFull(() => {
    assert.equal(app.acceptGuestCarryOver('ann', shown), false, 'not saved')
    assert.equal(app.declineGuestCarryOver('ann', shown), false, 'so nobody is promised another offer')
  })
  assert.deepEqual(ids((await relaunch()).offerGuestCarryOver('ann')), ['for-ann'])
})

test('wines one account accepted are not the next one\u2019s until it accepts them too, and go when their account is deleted (#946)', () => {
  const acceptedByAGuest = () => {
    saveGuestCarryOver('first', [wine])
    offerGuestCarryOver('second', () => 'for-second', true)
    acceptGuestCarryOver('second', [{ id: 'for-second' }])
    forgetDeletedAccount('first')
  }
  // Saving the second guest's account isn't deleting it.
  acceptedByAGuest()
  clearGuestCarryOver('second')
  keepOfferFor('second')
  assert.equal(offerGuestCarryOver('second')?.length, 1)
  // Deleted on purpose: nobody is offered them.
  forgetDeletedAccount('second')
  assert.equal(offerGuestCarryOver('ann'), null)

  acceptedByAGuest()
  assert.equal(offerGuestCarryOver('ann', () => 'for-ann')?.length, 1)
  acceptGuestCarryOver('ann', shown)
  forgetDeletedAccount('second')
  assert.equal(offerGuestCarryOver('ann')?.length, 1, 'Ann accepted them since')
  answerGuestCarryOver('ann', shown)

  acceptedByAGuest()
  offerGuestCarryOver('ann', () => 'for-ann')
  declineGuestCarryOver('ann', shown)
  assert.equal(offerGuestCarryOver('ann'), null, 'her first answer is no')
})
