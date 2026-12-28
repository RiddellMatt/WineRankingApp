import assert from 'node:assert/strict'
import { SECOND_USER_ID } from '../backend.mjs'
import { NAME_21, deleteWine, expectWaitingForPro, fullCellar, isPro, later, missedMember, outbox, saveWine, savedPlan, savedUser, signIn, signInFirstPersonAgain, signOut, startMissed, tab, typeWine, unsentGone, unsentLine, wineCard } from '../check-helpers.mjs'

export const name = 'held wine: an edit keeps the latest, removing it clears the line, and it waits through a sign-out for its own account (#564, criteria 6 and 7)'

export const check = async () => {
  const hold = async (page, store) => {
    await startMissed(page, store)
    await page.context().setOffline(true)
    await typeWine(page, NAME_21)
    await saveWine(page)
    await later(1000)
    await page.context().setOffline(false)
    await expectWaitingForPro(page, 1)
  }
  await Promise.all([
    (async () => {
      const cap = fullCellar()
      await missedMember({ extraRoutes: cap.routes }, async (page, store) => {
        await hold(page, store)
        const heart = page.getByRole('button', { name: new RegExp(`^(Unf|F)avorite ${NAME_21}`) }).first()
        await heart.click()
        await later(1500)
        assert.equal(await heart.getAttribute('aria-pressed'), 'true')
        assert.deepEqual(await outbox(page), [`upsert ${NAME_21}`])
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
    // The same person next, or someone else in between, whose free plan takes the saved one off this phone.
    ...['same', 'other'].map(async (who) => {
      const cap = fullCellar()
      await missedMember({ ...(who === 'same' ? { emailAccount: undefined } : {}), extraRoutes: cap.routes }, async (page, store) => {
        await hold(page, store)
        await signOut(page)
        const dialog = page.getByRole('alertdialog')
        assert.match(await dialog.innerText(), /1 change hasn't reached your account/)
        await dialog.getByRole('button', { name: 'Sign out' }).click()
        await page.locator('.auth-choices').waitFor()
        await signIn(page)
        await store.asked(2)
        if (who === 'other') {
          store.answer(2, 'inactive')
          await later(2000)
          await tab(page, 'Cellar')
          await page.locator('.wine-list .wine-name').first().waitFor()
          assert.deepEqual([await savedUser(page), await wineCard(page, NAME_21).count(), await unsentLine(page).count(), (await savedPlan(page)).plan], [SECOND_USER_ID, 0, 0, null])
          await signInFirstPersonAgain(page)
          await store.asked(3)
        }
        // The queue has been answered "full" before the store says anything.
        const refused = cap.refused
        await later(2500)
        assert.deepEqual(await outbox(page), [`upsert ${NAME_21}`], `${who}: while the store is asked`)
        assert.ok(cap.refused > 0 && refused > 0, who)
        store.answer(who === 'other' ? 3 : 2, 'unconfirmed')
        await isPro(page)
        await tab(page, 'Cellar')
        await expectWaitingForPro(page, 1)
        await wineCard(page, NAME_21).waitFor()
        assert.doesNotMatch(await page.evaluate(() => window.said.join('\n')), /didn't fit/, who)
        assert.deepEqual(await outbox(page), [`upsert ${NAME_21}`], who)
      })
    }),
  ])
}
