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
  assert.deepEqual(app.earlierTries('ann', shown), { again: undefined, last: false }, 'the sheet that was tapped on')
  app.forgetDeletedAccount('first')
  app.declineGuestCarryOver('ann', shown)
  assert.equal(app.offerGuestCarryOver('ann'), null, 'not again before the next launch')
  assert.equal(app.offerGuestCarryOver('bob'), null)

  app = await relaunch()
  assert.deepEqual(ids(app.offerGuestCarryOver('ann', () => 'other')), ['for-ann'], 'with the same ids, so none goes in twice')
  assert.deepEqual(app.earlierTries('ann', shown), { again: 'unanswered', last: true })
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
    assert.equal(app.earlierTries('ann', left!).again, 'unanswered')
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
  const app = await relaunch()
  const heard: string[] = []
  app.onGuestCopyForgotten((gone) => heard.push(...gone))
  app.saveGuestCarryOver('first', [wine])
  app.offerGuestCarryOver('ann', () => 'for-ann')
  await whileFull(() => {
    app.acceptGuestCarryOver('ann', shown)
    app.clearGuestCarryOver('first')
    app.forgetDeletedAccount('first')
    assert.deepEqual(heard, [], 'the sheet stays')
    assert.deepEqual(ids(app.offerGuestCarryOver('ann')), ['for-ann'])
    app.declineGuestCarryOver('ann', shown)
  })
  assert.equal(app.offerGuestCarryOver('ann'), null)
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

test('the next launch says "weren\u2019t added" only when that is certain for all of them (#946)', async () => {
  for (const [taps, again] of [
    [[false], 'unanswered'], // sent, and the app was closed
    [[false, true], 'refused'],
    [[false, true, false], 'unanswered'], // tapped again after that
  ] as const) {
    store.clear()
    let app = await relaunch()
    app.saveGuestCarryOver('first', [wine])
    app.offerGuestCarryOver('ann', () => 'for-ann')
    for (const refused of taps) app.acceptGuestCarryOver('ann', shown, refused)
    app = await relaunch()
    assert.deepEqual(app.earlierTries('ann', shown), { again, last: true })
  }
})

test('the last line is for any sheet with wines tapped before, where closing it ends the offer of one (#946)', async () => {
  let app = await relaunch()
  app.saveGuestCarryOver('first', [wine])
  app.offerGuestCarryOver('ann', () => 'for-ann')
  assert.deepEqual(app.earlierTries('ann', shown), { again: undefined, last: false }, 'a first offer reads as it did')
  app.acceptGuestCarryOver('ann', shown)
  app.declineGuestCarryOver('ann', shown)
  app.saveGuestCarryOver('third', [wine])
  app.offerGuestCarryOver('ann', () => 'new')
  app = await relaunch()
  const mixed = app.offerGuestCarryOver('ann')!
  assert.deepEqual(ids(mixed), ['for-ann', 'new'])
  assert.deepEqual(app.earlierTries('ann', mixed), { again: undefined, last: true })
  app.acceptGuestCarryOver('ann', mixed)
  assert.equal(app.earlierTries('ann', mixed).last, false, 'after a tap they are asked about again')
})

const KEY = 'decanti.guest-carry-over.v1'
const photo = (of: string) => `data:image/jpeg;base64,${of.repeat(4000)}`
const withPhoto = (of: string): Wine => ({ ...wine, photos: [photo(of), 'https://photos/uploaded'] })
/** What the phone itself has, whatever the open app has in memory. */
const savedPhotos = () => (JSON.parse(store.get(KEY) ?? '[]') as { wines: Wine[] }[]).flatMap((c) => c.wines.map((w) => w.photos))

/** A phone with room for `spare` more characters than it holds now. */
async function withRoomFor(spare: number, run: () => unknown) {
  const { setItem } = localStorage
  const size = () => [...store].reduce((sum, [key, value]) => sum + key.length + value.length, 0)
  const most = size() + spare
  localStorage.setItem = (key: string, value: string) => {
    if (size() - (store.has(key) ? key.length + store.get(key)!.length : 0) + key.length + value.length > most) throw new Error('QuotaExceededError')
    store.set(key, value)
  }
  try {
    await run()
  } finally {
    localStorage.setItem = setItem
  }
}

test('no answer on an almost full phone costs a photo that was never uploaded (#946)', async () => {
  type App = typeof import('../src/lib/guestCarryOver')
  const steps: Record<string, (app: App) => void> = {
    'the offer itself': (app) => void app.offerGuestCarryOver('ann', () => 'for-ann'),
    'the offer, to a guest': (app) => void app.offerGuestCarryOver('ann', () => 'for-ann', true),
    'Add, cut off': (app) => void app.acceptGuestCarryOver('ann', shown),
    'Add, refused': (app) => {
      app.acceptGuestCarryOver('ann', shown)
      app.acceptGuestCarryOver('ann', shown, true)
    },
    'Add, refused, Not now': (app) => {
      app.acceptGuestCarryOver('ann', shown)
      app.acceptGuestCarryOver('ann', shown, true)
      app.declineGuestCarryOver('ann', shown)
    },
    'the guest saves their account': (app) => app.keepOfferFor('ann'),
    'another guest is deleted': (app) => app.forgetDeletedAccount('someone'),
    'an answer about other wines': (app) => app.answerGuestCarryOver('ann', [{ id: 'other' }]),
  }
  for (const [step, run] of Object.entries(steps)) {
    for (const spare of [0, 1, 10, 20, 40, 60, 100, 200, 1000]) {
      store.clear()
      const app = await relaunch()
      app.saveGuestCarryOver('first', [withPhoto('A')])
      if (!step.startsWith('the offer')) app.offerGuestCarryOver('ann', () => 'for-ann')
      await withRoomFor(spare, () => run(app))
      const at = `${step}, room for ${spare}`
      assert.deepEqual(savedPhotos(), [[photo('A'), 'https://photos/uploaded']], at)
      const next = (await relaunch()).offerGuestCarryOver('ann')
      assert.deepEqual(next?.map((w) => w.photos), [[photo('A'), 'https://photos/uploaded']], at)
    }
  }
})

const GUEST_ID = '11111111-1111-4111-8111-111111111111'
const ANN = '22222222-2222-4222-8222-222222222222'
const BOB = '77777777-7777-4777-8777-777777777777'
const guestWine = (n: number, more: Partial<Wine> = {}): Wine => ({ ...wine, id: `0000000${n}-0000-4000-8000-000000000000`, name: `Wine ${n}`, withFriendIds: undefined, ...more })
const namesAndPhotos = (offered: readonly Wine[] | null) => offered?.map((w) => [w.name, w.photos])

test('on a full phone, whose a guest\u2019s wines are is saved before they are offered (#946)', async () => {
  type App = typeof import('../src/lib/guestCarryOver')
  const answers: Record<string, (app: App, offered: Wine[]) => void> = {
    'no answer': () => {},
    'Add, cut off': (app, offered) => void app.acceptGuestCarryOver(ANN, offered),
    'Add, refused, Not now': (app, offered) => {
      app.acceptGuestCarryOver(ANN, offered)
      app.acceptGuestCarryOver(ANN, offered, true)
      app.declineGuestCarryOver(ANN, offered)
    },
    'the guest\u2019s deletion succeeds after Add': (app, offered) => {
      app.acceptGuestCarryOver(ANN, offered)
      app.clearGuestCarryOver(GUEST_ID)
      app.forgetDeletedAccount(GUEST_ID)
    },
  }
  for (const wines of [[guestWine(1)], [guestWine(1, { photos: [photo('A')] })], [guestWine(1, { photos: [photo('A')] }), guestWine(2)]]) {
    for (const [answer, run] of Object.entries(answers)) {
      for (const spare of [0, 1, 7, 20, 45, 60, 100, 400]) {
        const at = `${wines.length} wines, ${answer}, room for ${spare}`
        store.clear()
        const app = await relaunch()
        app.saveGuestCarryOver(GUEST_ID, wines)
        await withRoomFor(spare, async () => {
          const offered = app.offerGuestCarryOver(ANN)
          assert.deepEqual(namesAndPhotos(offered), namesAndPhotos(wines), at)
          assert.ok(offered?.every((w) => w.id && !wines.some(({ id }) => id === w.id)), `${at}: ids of their own`)
          run(app, offered!)
          assert.equal((await relaunch()).offerGuestCarryOver(BOB), null, `${at}: still full`)
        })
        assert.equal((await relaunch()).offerGuestCarryOver(BOB), null, `${at}: with room again`)
        const again = (await relaunch()).offerGuestCarryOver(ANN)
        assert.deepEqual(namesAndPhotos(again), namesAndPhotos(wines), at)
        assert.deepEqual(ids((await relaunch()).offerGuestCarryOver(ANN)), ids(again), `${at}: ids that stay, once there is room`)
      }
    }
  }
})

test('on a full phone, a guest who saves their account keeps what they were offered (#946)', async () => {
  for (const spare of [0, 20, 60, 100]) {
    store.clear()
    const app = await relaunch()
    app.saveGuestCarryOver(GUEST_ID, [guestWine(1, { photos: [photo('A')] }), guestWine(2)])
    await withRoomFor(spare, () => {
      assert.equal(app.offerGuestCarryOver(ANN, undefined, true)?.length, 2)
      app.keepOfferFor(ANN)
    })
    assert.equal((await relaunch()).offerGuestCarryOver(BOB), null, `room for ${spare}`)
    assert.equal((await relaunch()).offerGuestCarryOver(ANN)?.length, 2)
  }
})

test('with no room to save whose they are, the wines are not offered and stay as they were (#946)', async () => {
  const app = await relaunch()
  app.saveGuestCarryOver(GUEST_ID, [guestWine(1)])
  app.offerGuestCarryOver(ANN)
  app.saveGuestCarryOver('second', [guestWine(2, { photos: [photo('A')] })])
  const before = store.get(KEY)
  await whileFull(async () => {
    for (const launch of [app, await relaunch()]) {
      assert.deepEqual(launch.offerGuestCarryOver(ANN)?.map((w) => w.name), ['Wine 1'], 'only the one already noted as hers')
      assert.equal(launch.offerGuestCarryOver(BOB), null)
    }
  })
  assert.equal(store.get(KEY), before)
  assert.deepEqual(namesAndPhotos((await relaunch()).offerGuestCarryOver(ANN)), [['Wine 2', [photo('A')]], ['Wine 1', undefined]].reverse())
  assert.equal((await relaunch()).offerGuestCarryOver(BOB), null)
})

test('a guest\u2019s wines that don\u2019t fit give up their own photos before those kept already (#946)', async () => {
  const both = async (spare: number) => {
    store.clear()
    const app = await relaunch()
    app.saveGuestCarryOver('first', [withPhoto('A')])
    await withRoomFor(spare, () => app.saveGuestCarryOver('second', [withPhoto('B')]))
    return savedPhotos()
  }
  const uploaded = 'https://photos/uploaded'
  assert.deepEqual(await both(9000), [[photo('A'), uploaded], [photo('B'), uploaded]])
  assert.deepEqual(await both(1000), [[photo('A'), uploaded], [uploaded]])
  // Or the second guest's wines would be lost.
  assert.deepEqual(await both(0), [[uploaded], [uploaded]])
})
