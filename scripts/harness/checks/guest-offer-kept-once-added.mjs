import assert from 'node:assert/strict'
import { SECOND_USER_ID } from '../backend.mjs'
import { BUSY, NEEDS_CONNECTION, REFUSED, broughtNames, guestOffer, heldNames, later, offerButton, offerGone, offerWords, offeredAgain, offeredWhileDeleting, withGuestOffer } from '../check-helpers.mjs'

export const name = 'guest offer: wines someone tapped Add on are not lost when the add did not go through and the guest account is then deleted (#946)'

const MINE = ['Mine 1', 'Mine 2']
const ADD = 'Add 2 wines'
const ASKED = "Your wines weren't added. We'll ask again next time you open Decanti."
const REPEAT = /^Your wines weren't added last time\. You have /
const LAST = "If you close this without adding them, we won't ask again."
const UNSURE = "We couldn't tell if your wines were added. If not, we'll ask again next time you open Decanti."
const held = async (page) => (await heldNames(page, SECOND_USER_ID)).sort()
const isSave = ({ method }) => method === 'POST'
const toast = (page, words) => page.locator('.toast').filter({ hasText: words }).first().waitFor({ timeout: 10_000 })

/** Tapped without a connection, which is then back. */
async function addOffline(page, button = ADD) {
  await page.context().setOffline(true)
  await offerButton(page, button).click()
  await toast(page, NEEDS_CONNECTION)
  await page.context().setOffline(false)
  await later(500)
}
/** Tapped, and the server refuses to save. */
async function addRefused(page, account) {
  account.before = (request) => (isSave(request) ? REFUSED : undefined)
  await offerButton(page, ADD).click()
  await toast(page, "Couldn't upload your wines")
  account.before = undefined
}
/** `says`: the message after it, when a try before it failed. */
async function notNow(page, says) {
  await offerButton(page, 'Not now').click()
  await offerGone(page)
  if (!says) return
  await toast(page, says)
  assert.deepEqual((await page.locator('.toast').allInnerTexts()).map((words) => words.replaceAll('\u2019', "'").split('\n')[0]), [says])
}
/** Fills the phone's storage to the last character, or empties that again. */
const fill = (page, full) =>
  page.evaluate((on) => {
    localStorage.removeItem('filler')
    if (!on) return
    let kept = ''
    for (let size = 1 << 22; size >= 1; size = Math.floor(size / 2)) {
      for (;;) {
        try {
          localStorage.setItem('filler', kept + 'x'.repeat(size))
          kept += 'x'.repeat(size)
        } catch {
          break
        }
      }
    }
  }, full)
/** Trying again brings each wine once, and then there is nothing left to offer. */
async function addAgain(page, account, where) {
  await offerButton(page, ADD).click()
  await offerGone(page)
  assert.deepEqual([broughtNames(account), await held(page), await offeredAgain(page)], [MINE, [], false], where)
}

export const check = async () => {
  const lost = []
  for (const [where, tap, deletedFirst] of [
    ['offline, then deleted', (page) => addOffline(page), false],
    ['refused, then deleted', addRefused, false],
    ['deleted while it was sent, then refused', addRefused, true],
  ]) {
    for (const leave of ['Not now', 'closing the app']) {
      await offeredWhileDeleting({}, async (page, account, land) => {
        if (deletedFirst) {
          const sent = Promise.withResolvers()
          const go = Promise.withResolvers()
          account.before = async (request) => (isSave(request) ? (sent.resolve(), await go.promise, REFUSED) : undefined)
          await offerButton(page, ADD).click()
          await sent.promise
          await land()
          await later(500)
          go.resolve()
          await toast(page, "Couldn't upload your wines")
          account.before = undefined
        } else {
          await tap(page, account)
          await land()
          await later(500)
        }
        const at = `${where}, ${leave}`
        if (leave === 'Not now' && (await guestOffer(page).count())) await notNow(page, ASKED)
        if (!(await offeredAgain(page))) return void lost.push(at)
        assert.match(await offerWords(page), REPEAT, at)
        assert.ok((await offerWords(page)).endsWith(LAST), at)
        await addAgain(page, account, at)
      })
    }
  }
  assert.deepEqual(lost, [], 'the wines are gone')

  // The app closes while they are sent.
  await offeredWhileDeleting({}, async (page, account, land) => {
    const sent = Promise.withResolvers()
    account.before = (request) => (isSave(request) ? (sent.resolve(), new Promise(() => {})) : undefined)
    await offerButton(page, ADD).click()
    await sent.promise
    await land()
    await later(500)
    account.before = undefined
    assert.equal(await offeredAgain(page), true)
    assert.match(await offerWords(page), /^We couldn't tell if your wines were added last time\. /)
    await addAgain(page, account, 'closed while sending')
  })
  // They were saved, and only the answer was lost: the account has them, so there is nothing to offer.
  // With one removed there since, only that one is offered, and "Not now" then ends it.
  for (const removed of [false, true]) {
    await offeredWhileDeleting({}, async (page, account, land) => {
      account.answered = (request, answer) => (isSave(request) ? null : answer)
      await offerButton(page, ADD).click()
      await toast(page, "Couldn't upload your wines")
      await land()
      account.answered = undefined
      if (removed) account.remove('Mine 1')
      assert.equal(await offeredAgain(page), removed, 'offered when the account lacks one')
      if (!removed) return assert.deepEqual(broughtNames(account), MINE)
      assert.match(await offerWords(page), /^We couldn't tell if your wine was added last time\. You have 1 wine /)
      assert.ok((await offerWords(page)).endsWith("If you close this without adding it, we won't ask again."))
      await notNow(page)
      assert.deepEqual([await offeredAgain(page), broughtNames(account)], [false, ['Mine 2']])
    })
  }
  // "Not now" straight after a failed Add waits for the next launch; there it ends the offer.
  await withGuestOffer({ cellar: 3, guest: MINE }, async (page, account) => {
    assert.doesNotMatch(await offerWords(page), REPEAT)
    assert.ok(!(await offerWords(page)).includes(LAST))
    await addRefused(page, account)
    await notNow(page, ASKED)
    assert.equal(await offeredAgain(page), true)
    assert.match(await offerWords(page), REPEAT)
    // After another failed try "Not now" isn't final, and the sheet no longer says so.
    await addRefused(page, account)
    assert.match(await offerWords(page), REPEAT)
    assert.ok(!(await offerWords(page)).includes(LAST))
    await notNow(page, ASKED)
    assert.equal(await offeredAgain(page), true)
    assert.ok((await offerWords(page)).endsWith(LAST))
    await notNow(page)
    assert.deepEqual([await offeredAgain(page), broughtNames(account)], [false, []])
  })
  // The save got through and its answer was lost: nobody can say yet that they weren't added.
  await withGuestOffer({ cellar: 3, guest: MINE }, async (page, account) => {
    account.answered = (request, answer) => (isSave(request) ? null : answer)
    await offerButton(page, ADD).click()
    await toast(page, "Couldn't upload your wines")
    account.answered = undefined
    await notNow(page, UNSURE)
    assert.deepEqual([await offeredAgain(page), broughtNames(account)], [false, MINE])
  })
  // The same when a gateway answers in the server's place, whether they were saved or not.
  for (const status of [502, 503, 504]) {
    for (const saved of [true, false]) {
      await withGuestOffer({ cellar: 3, guest: MINE }, async (page, account) => {
        const gateway = { ...BUSY, status }
        if (saved) account.answered = (request, answer) => (isSave(request) ? gateway : answer)
        else account.before = (request) => (isSave(request) ? gateway : undefined)
        await offerButton(page, ADD).click()
        await toast(page, "Couldn't upload your wines")
        account.answered = undefined
        account.before = undefined
        await notNow(page, UNSURE)
        assert.deepEqual([await offeredAgain(page), broughtNames(account)], [!saved, saved ? MINE : []], `${status}`)
        if (saved) return
        assert.match(await offerWords(page), /^We couldn't tell if your wines were added last time\. You have 2 wines /)
        // A tap outside is as final as "Not now", as the sheet says.
        assert.ok((await offerWords(page)).endsWith(LAST))
        await page.locator('.app-launch-overlay').waitFor({ state: 'detached' })
        await page.mouse.click(200, 5)
        await offerGone(page)
        assert.equal(await offeredAgain(page), false)
      })
    }
  }
  // Where some wait for Pro, "Not now" holds them: they are not asked about again.
  await withGuestOffer({ cellar: 19, guest: MINE }, async (page) => {
    await addOffline(page, 'Bring 1')
    await notNow(page, "Your wines weren't added. They go in as soon as you go Pro.")
    assert.deepEqual([await offeredAgain(page), await held(page)], [false, MINE])
  })
  // A phone with no room to save the tap: the open app keeps them all the same.
  for (const [where, run] of [
    ['full, refused, Not now', async (page, account) => {
      await addRefused(page, account)
      await notNow(page, "Your wines weren't added.")
      await fill(page, false)
      assert.equal(await offeredAgain(page), true, 'full, refused, Not now')
    }],
    ['full, offline, then deleted', async (page, account, land) => {
      await addOffline(page)
      await land()
      await later(700)
      assert.equal(await guestOffer(page).count(), 1, 'full, offline, then deleted')
      await fill(page, false)
    }],
    ['full, deleted while it was sent, then refused', async (page, account, land) => {
      const sent = Promise.withResolvers()
      const go = Promise.withResolvers()
      account.before = async (request) => (isSave(request) ? (sent.resolve(), await go.promise, REFUSED) : undefined)
      await offerButton(page, ADD).click()
      await sent.promise
      await land()
      await later(500)
      assert.equal(await guestOffer(page).count(), 1, 'full, deleted while it was sent')
      go.resolve()
      await toast(page, "Couldn't upload your wines")
      account.before = undefined
      await fill(page, false)
    }],
  ]) {
    await offeredWhileDeleting({}, async (page, account, land) => {
      await fill(page, true)
      await run(page, account, land)
      await addAgain(page, account, where)
    })
  }
  // A free account with room for one: the limit holds, and the other waits for Pro.
  await offeredWhileDeleting({ cellar: 19 }, async (page, account, land, everyWine) => {
    await addOffline(page, 'Bring 1')
    await land()
    assert.equal(await offeredAgain(page), true)
    assert.match(await offerWords(page), REPEAT)
    await offerButton(page, 'Bring 1').click()
    await offerGone(page)
    assert.deepEqual([broughtNames(account).length, (await held(page)).length, account.total()], [1, 1, 20])
    await everyWine(MINE)
  })
  // Said "Not now" to a working offer: gone, deleted or not.
  await offeredWhileDeleting({}, async (page, account, land) => {
    await notNow(page)
    await land()
    assert.deepEqual([await offeredAgain(page), broughtNames(account), await held(page)], [false, [], []])
  })
}
