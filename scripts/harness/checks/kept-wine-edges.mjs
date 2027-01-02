import assert from 'node:assert/strict'
import { ACCOUNTS, SECOND_USER_ID, USER_ID } from '../backend.mjs'
import { CELLAR_FULL, NAME_21, SAVED_UNTIL_PRO, assertNeverFree, deleteWine, expectWaitingForPro, fullCellar, isFree, isPro, later, missedMember, outbox, refusedUpdate, saveWine, savedUser, signIn, signInFirstPersonAgain, signOut, startMissed, switchToSecondPerson, tab, text, typeWine, unsentGone, unsentLine, wineCard, withApp } from '../check-helpers.mjs'

export const name = 'kept wine: added online by a member the server missed, it can be edited and removed, belongs to one account even when that changes mid-send, and is refused as ever when not Pro (#586, criteria 5 to 8)'

const said = (page) => page.evaluate(() => window.said)
const NOT_FIT = "Some wines saved on this phone didn't fit in your free cellar, so they're not in your account."

export const check = async () => {
  /** Once `armed`, answers the next save of that wine only on `release`. */
  const heldAnswer = (cap, armed = true) => {
    const post = cap.routes['POST /rest/v1/wines']
    const gate = { armed }
    gate.sent = new Promise((resolve) => {
      cap.routes['POST /rest/v1/wines'] = (request) => {
        if (!gate.armed || gate.release || ![request.body].flat().some((row) => row.name === NAME_21)) return post(request)
        return new Promise((answer) => {
          gate.release = () => answer(post(request))
          resolve()
        })
      }
    })
    return gate
  }
  await Promise.all([
    // Edited, then removed.
    (async () => {
      const cap = fullCellar()
      await missedMember({ extraRoutes: cap.routes }, async (page, store) => {
        await startMissed(page, store)
        await typeWine(page, NAME_21)
        await saveWine(page)
        await expectWaitingForPro(page, 1)
        const heart = page.getByRole('button', { name: new RegExp(`^(Unf|F)avorite ${NAME_21}`) }).first()
        await heart.click()
        await later(1500)
        assert.equal(await heart.getAttribute('aria-pressed'), 'true')
        await expectWaitingForPro(page, 1)
        await page.reload()
        await store.asked(2)
        store.answer(2, 'unconfirmed')
        await expectWaitingForPro(page, 1)
        assert.equal(await heart.getAttribute('aria-pressed'), 'true', 'after a restart')
        await deleteWine(page, NAME_21)
        await unsentGone(page)
        await later(1500)
        assert.deepEqual([await outbox(page), await wineCard(page, NAME_21).count(), cap.arrived.includes(NAME_21)], [[], 0, false])
      })
    })(),
    // Refused only after someone else has the app open: nothing of it is theirs, and it is there for its owner.
    // (The form can't be left while it saves, so the account changes under it, as from another tab.)
    (async () => {
      const cap = fullCellar()
      const gate = heldAnswer(cap)
      await missedMember({ extraRoutes: cap.routes }, async (page, store) => {
        await startMissed(page, store)
        await typeWine(page, NAME_21)
        await page.locator('.wine-form-submit').click()
        await gate.sent
        await switchToSecondPerson(page)
        await store.asked(2)
        store.answer(2, 'inactive')
        await later(2000)
        await page.evaluate(() => (window.said = []))
        gate.release()
        await later(2000)
        await tab(page, 'Cellar')
        await page.locator('.wine-list .wine-name').first().waitFor()
        assert.deepEqual([await savedUser(page), await wineCard(page, NAME_21).count(), await unsentLine(page).count(), await outbox(page, SECOND_USER_ID), await said(page)], [SECOND_USER_ID, 0, 0, [], []])
        assert.doesNotMatch(await text(page), new RegExp(NAME_21))
        assert.deepEqual(await outbox(page), [`upsert ${NAME_21}`], 'lost for its owner')
        await signInFirstPersonAgain(page)
        await store.asked(3)
        store.answer(3, 'unconfirmed')
        await isPro(page)
        await tab(page, 'Cellar')
        await expectWaitingForPro(page, 1)
        await wineCard(page, NAME_21).waitFor()
        assert.ok(!cap.arrived.includes(NAME_21))
      })
    })(),
    // Signing out with one waiting asks, and the next person sees nothing of it.
    (async () => {
      const cap = fullCellar()
      await missedMember({ extraRoutes: cap.routes }, async (page, store) => {
        await startMissed(page, store)
        await typeWine(page, NAME_21)
        await saveWine(page)
        await expectWaitingForPro(page, 1)
        await signOut(page)
        const dialog = page.getByRole('alertdialog')
        assert.match(await dialog.innerText(), /1 change hasn't reached your account/)
        await dialog.getByRole('button', { name: 'Sign out' }).click()
        await page.locator('.auth-choices').waitFor()
        await signIn(page)
        await store.asked(2)
        store.answer(2, 'inactive')
        await later(2000)
        await tab(page, 'Cellar')
        await page.locator('.wine-list .wine-name').first().waitFor()
        assert.deepEqual([await savedUser(page), await wineCard(page, NAME_21).count(), await unsentLine(page).count(), await outbox(page)], [SECOND_USER_ID, 0, 0, [`upsert ${NAME_21}`]])
      })
    })(),
    // Not Pro after all, found out by Try again: the usual words, once, and the wine is gone.
    (async () => {
      const cap = fullCellar()
      await missedMember({ extraRoutes: cap.routes }, async (page, store) => {
        await startMissed(page, store)
        await typeWine(page, NAME_21)
        await saveWine(page)
        await expectWaitingForPro(page, 1)
        await later(5000)
        await page.evaluate(() => (window.said = []))
        await unsentLine(page).getByRole('button', { name: 'Try again' }).click()
        await store.asked(2)
        store.answer(2, 'inactive')
        await isFree(page)
        await wineCard(page, NAME_21).waitFor({ state: 'detached', timeout: 10_000 })
        await later(1500)
        assert.deepEqual([await outbox(page), await unsentLine(page).count(), (await said(page)).filter((words) => words.includes(NOT_FIT)).length], [[], 0, 1])
      })
    })(),
    // The store finds no subscription, or doesn't answer, while Try again waits: no link, the wine stays.
    (async () => {
      const cap = fullCellar()
      await missedMember({ extraRoutes: cap.routes }, async (page, store) => {
        await startMissed(page, store)
        await typeWine(page, NAME_21)
        await saveWine(page)
        await expectWaitingForPro(page, 1)
        await page.evaluate(() => (window.said = []))
        await unsentLine(page).getByRole('button', { name: 'Try again' }).click()
        await store.asked(2)
        store.answer(2, 'unknown')
        await unsentLine(page).getByRole('button', { name: 'Try again' }).waitFor()
        await expectWaitingForPro(page, 1)
        assert.deepEqual([await outbox(page), await said(page)], [[`upsert ${NAME_21}`], []], 'still not linked')
        await assertNeverFree(page)
        // Offline the app knows why it waits: a new wine and a pour say so, an edit to a wine the account has doesn't.
        await page.context().setOffline(true)
        await typeWine(page, 'Twenty Second')
        await saveWine(page)
        await later(500)
        assert.equal((await said(page)).filter((words) => words.includes(SAVED_UNTIL_PRO)).length, 1, 'offline')
        await page.evaluate(() => (window.said = []))
        await page.getByRole('button', { name: /^(Unf|F)avorite Barolo Riserva/ }).first().click()
        await page.locator('.toast').filter({ hasText: "It goes to your account when you're back online." }).waitFor()
        await page.context().setOffline(false)
        await expectWaitingForPro(page, 2)
      })
    })(),
    // Added while the first one is being sent again: it queues behind it, and says so as well.
    (async () => {
      const cap = fullCellar()
      const gate = heldAnswer(cap, false)
      await missedMember({ extraRoutes: cap.routes }, async (page, store) => {
        await startMissed(page, store)
        await typeWine(page, NAME_21)
        await saveWine(page)
        await expectWaitingForPro(page, 1)
        // Past the retry after 5 seconds: the next is 15 later.
        await later(6000)
        gate.armed = true
        await page.evaluate(() => (window.said = []))
        await typeWine(page, 'Twenty Second')
        await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
        await gate.sent
        await saveWine(page)
        gate.release()
        await expectWaitingForPro(page, 2)
        assert.equal((await said(page)).filter((words) => words.includes(SAVED_UNTIL_PRO)).length, 1, 'behind another')
        assert.deepEqual(await outbox(page), [`upsert ${NAME_21}`, 'upsert Twenty Second'])
      })
    })(),
    // Rejected text is refused as ever: said, and not kept as waiting for Pro.
    (async () => {
      const cap = fullCellar()
      cap.reject = NAME_21
      await missedMember({ extraRoutes: cap.routes }, async (page, store) => {
        await startMissed(page, store)
        await typeWine(page, NAME_21)
        await saveWine(page)
        await later(1000)
        assert.ok(!(await said(page)).some((words) => words.includes(SAVED_UNTIL_PRO)), 'another refusal')
        assert.doesNotMatch(await text(page), /waiting for Pro/)
      })
    })(),
    // A full phone: with no room to keep it, the form stays open with what was typed.
    (async () => {
      const cap = fullCellar()
      await missedMember({ extraRoutes: cap.routes }, async (page, store) => {
        await startMissed(page, store)
        await page.evaluate((key) => {
          const write = Storage.prototype.setItem
          Storage.prototype.setItem = function (name, value) {
            if (name === key) throw new DOMException('full', 'QuotaExceededError')
            write.call(this, name, value)
          }
        }, `decanti.cellar-outbox.v1.${USER_ID}`)
        await typeWine(page, NAME_21)
        await page.locator('.wine-form-submit').click()
        await page.locator('.wine-form-modal').getByRole('alert').getByText("Couldn't save that. Please try again.", { exact: true }).waitFor()
        assert.equal(await page.getByPlaceholder('e.g. Barolo Riserva').inputValue(), NAME_21)
        assert.equal((await said(page)).length, 0)
        // Mark as tried the same way, and giving up leaves the wine where it was.
        const form = page.locator('.wine-form-modal')
        const close = () => form.locator('.modal-header').getByRole('button').first().click()
        await close()
        // The typed wine is still in the form, so closing it asks first (#696).
        const question = page.getByRole('alertdialog')
        await question.waitFor()
        assert.deepEqual([await question.getByRole('heading').innerText(), await question.locator('p').innerText()], ['Discard this wine?', "What you've entered won't be saved."])
        await question.getByRole('button', { name: 'Discard' }).click()
        await form.waitFor({ state: 'detached' })
        await tab(page, 'Cellar')
        await page.locator('.cellar-segment-btn').nth(1).click()
        const toTry = page.locator('.wishlist-card').filter({ hasText: 'Brunello di Montalcino' })
        await toTry.getByRole('button', { name: /Mark as tried/ }).click()
        await page.locator('.wine-form-submit').click()
        await form.getByRole('alert').getByText("Couldn't save that. Please try again.", { exact: true }).waitFor()
        await close()
        await form.waitFor({ state: 'detached' })
        await toTry.waitFor()
        assert.equal((await said(page)).length, 0)
      })
    })(),
    // Wines added without the form: a file from another app, and the three to start with.
    (async () => {
      const cap = fullCellar()
      await missedMember({ extraRoutes: cap.routes }, async (page, store, server) => {
        await startMissed(page, store)
        await tab(page, 'More')
        await page.getByRole('button', { name: /^Import your wines/ }).first().click()
        await page.locator('.import-sheet input[type=file]').setInputFiles({ name: 'wines.csv', mimeType: 'text/csv', buffer: Buffer.from('Wine,Rating,Type\nImported One,4,Red\nImported Two,5,White\n') })
        await page.getByRole('button', { name: 'Import 2 wines' }).click()
        await page.getByText('Added 2 wines').waitFor()
        await page.getByRole('button', { name: 'See my cellar' }).click()
        assert.equal((await said(page)).filter((words) => words.includes(SAVED_UNTIL_PRO)).length, 1, 'imported')
        await tab(page, 'Cellar')
        await expectWaitingForPro(page, 2)
        await page.reload()
        await store.asked(2)
        store.answer(2, 'unconfirmed')
        await expectWaitingForPro(page, 2)
        for (const one of ['Imported One', 'Imported Two']) await wineCard(page, one).waitFor()
        // Room is made only once the tap has asked the store: before that, the app's own retry would
        // send both wines and take the line, and its button, away.
        await unsentLine(page).getByRole('button', { name: 'Try again' }).click()
        await store.asked(3)
        cap.full = false
        server.set({ is_pro: true })
        store.answer(3, 'confirmed')
        await unsentGone(page)
        await later(1000)
        assert.deepEqual([await outbox(page), cap.arrived.filter((one) => /^Imported/.test(one)).sort()], [[], ['Imported One', 'Imported Two']])
      })
    })(),
    (async () => {
      const cap = fullCellar()
      ACCOUNTS.emptyFree = { ...ACCOUNTS.free, tried: 0 }
      try {
        await missedMember({ account: 'emptyFree', extraRoutes: cap.routes }, async (page, store) => {
          await startMissed(page, store)
          await page.locator('.cellar-segment-btn').nth(0).click()
          await page.getByRole('button', { name: /3 wines you/ }).click()
          await page.locator('.loved-wines ul button').first().click()
          await page.getByRole('button', { name: /^Next/ }).click()
          await page.getByRole('button', { name: 'Add 1 wine to your cellar' }).click()
          await page.locator('.loved-wines').waitFor({ state: 'detached' })
          await expectWaitingForPro(page, 1)
          assert.deepEqual([(await outbox(page)).length, (await said(page)).filter((words) => words.includes(SAVED_UNTIL_PRO)).length], [1, 1], 'loved wines')
        })
      } finally {
        delete ACCOUNTS.emptyFree
      }
    })(),
    // A free account with one place left that another phone has taken: the upgrade sheet, and nothing is kept.
    (async () => {
      ACCOUNTS.oneLeftOnline = { ...ACCOUNTS.free, tried: ACCOUNTS.free.tried - 1 }
      const refuse = (request) => (request.method === 'POST' ? CELLAR_FULL : refusedUpdate(request))
      try {
        await withApp({ account: 'oneLeftOnline', store: true, routes: { '/rest/v1/wines': refuse } }, async (page) => {
          await page.waitForLoadState('networkidle')
          await typeWine(page, NAME_21)
          await page.locator('.wine-form-submit').click()
          await page.locator('.pro-paywall').filter({ hasText: 'Your cellar is full' }).waitFor()
          await later(1000)
          assert.deepEqual(await outbox(page), [], 'free')
          assert.doesNotMatch(await text(page), /Saved on this phone|waiting for Pro/)
          assert.equal(await wineCard(page, NAME_21).count(), 0)
        })
      } finally {
        delete ACCOUNTS.oneLeftOnline
      }
    })(),
  ])
}
