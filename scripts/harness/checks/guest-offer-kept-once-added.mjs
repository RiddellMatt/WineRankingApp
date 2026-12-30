import assert from 'node:assert/strict'
import { SECOND_USER_ID } from '../backend.mjs'
import { BUSY, NEEDS_CONNECTION, broughtNames, guestOffer, heldNames, later, offerButton, offerGone, offeredAgain, offeredWhileDeleting } from '../check-helpers.mjs'

export const name = 'guest offer: wines someone tapped Add on are not lost when the add did not go through and the guest account is then deleted (#946)'

const MINE = ['Mine 1', 'Mine 2']
const ADD = 'Add 2 wines'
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
  account.before = (request) => (isSave(request) ? BUSY : undefined)
  await offerButton(page, ADD).click()
  await toast(page, "Couldn't upload your wines")
  account.before = undefined
}
async function notNow(page) {
  await offerButton(page, 'Not now').click()
  await offerGone(page)
}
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
          account.before = async (request) => (isSave(request) ? (sent.resolve(), await go.promise, BUSY) : undefined)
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
        if (leave === 'Not now' && (await guestOffer(page).count())) await notNow(page)
        if (!(await offeredAgain(page))) return void lost.push(at)
        // Nor by "Not now" after opening the app again.
        await notNow(page)
        if (!(await offeredAgain(page))) return void lost.push(`${at}, Not now`)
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
    await addAgain(page, account, 'closed while sending')
  })
  // They were saved, and only the answer was lost: "Not now" has nothing left to keep, and adding again doubles none.
  for (const again of [true, false]) {
    await offeredWhileDeleting({}, async (page, account, land) => {
      account.answered = (request, answer) => (isSave(request) ? null : answer)
      await offerButton(page, ADD).click()
      await toast(page, "Couldn't upload your wines")
      await land()
      account.answered = undefined
      assert.equal(await offeredAgain(page), true)
      if (again) await addAgain(page, account, 'answer lost')
      else {
        await notNow(page)
        assert.deepEqual([await offeredAgain(page), broughtNames(account)], [false, MINE])
      }
    })
  }
  // A free account with room for one: the limit holds, and the other waits for Pro.
  await offeredWhileDeleting({ cellar: 19 }, async (page, account, land, everyWine) => {
    await addOffline(page, 'Bring 1')
    await land()
    assert.equal(await offeredAgain(page), true)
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
