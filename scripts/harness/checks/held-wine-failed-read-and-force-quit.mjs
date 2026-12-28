import assert from 'node:assert/strict'
import { USER_ID } from '../backend.mjs'
import { DOWN, NAME_21, PROFILES, expectWaitingForPro, fullCellar, later, missedMember, outbox, saveWine, signIn, signInFirstPersonAgain, signOut, startMissed, tab, typeWine, wineCard } from '../check-helpers.mjs'

export const name = 'held wine: a failed profile read after someone else is no answer, and a save cut off by a force-quit counts as made under Pro (#564, criterion 7)'

export const check = async () => {
  await Promise.all(['unconfirmed', 'inactive'].map(async (answer) => {
    const cap = fullCellar()
    let down = false
    const unread = ({ url }) => (down && url.searchParams.get('select')?.includes('referral_code') ? DOWN : undefined)
    await missedMember({ extraRoutes: { ...cap.routes, [`GET ${PROFILES}`]: unread } }, async (page, store) => {
      await startMissed(page, store)
      await page.context().setOffline(true)
      await typeWine(page, NAME_21)
      await saveWine(page)
      await later(1000)
      await page.context().setOffline(false)
      await expectWaitingForPro(page, 1)
      await signOut(page)
      await page.getByRole('alertdialog').getByRole('button', { name: 'Sign out' }).click()
      await page.locator('.auth-choices').waitFor()
      await signIn(page)
      await store.asked(2)
      store.answer(2, 'inactive')
      await later(2000)
      // The first person's profile can't be read on their return: only its whole read fails.
      down = true
      const refused = cap.refused
      await signInFirstPersonAgain(page)
      await later(3000)
      await tab(page, 'Cellar')
      await wineCard(page, NAME_21).waitFor()
      assert.ok(cap.refused > refused, 'never refused')
      assert.deepEqual(await outbox(page), [`upsert ${NAME_21}`], 'unread')
      assert.doesNotMatch(await page.evaluate(() => window.said.join('\n')), /didn't fit/)
      // Read at the next launch: then it is an answer.
      down = false
      await page.reload()
      await store.asked(3)
      store.answer(3, answer)
      if (answer === 'unconfirmed') {
        await expectWaitingForPro(page, 1)
        await wineCard(page, NAME_21).waitFor()
        assert.deepEqual(await outbox(page), [`upsert ${NAME_21}`], answer)
      } else {
        await page.locator('.toast').filter({ hasText: "didn't fit in your free cellar" }).waitFor({ timeout: 10_000 })
        await wineCard(page, NAME_21).waitFor({ state: 'detached' })
        assert.deepEqual(await outbox(page), [], answer)
      }
    })
  }))
  const cap = fullCellar()
  const post = cap.routes['POST /rest/v1/wines']
  let hang = false
  cap.routes['POST /rest/v1/wines'] = (request) => (hang ? new Promise(() => {}) : post(request))
  await missedMember({ extraRoutes: cap.routes }, async (page, store) => {
    await startMissed(page, store)
    hang = true
    await typeWine(page, NAME_21)
    await page.locator('.wine-form-modal button[type=submit]').click()
    await page.waitForFunction((key) => localStorage.getItem(key) !== null, `decanti.cellar-outbox.v1.${USER_ID}`)
    const [entry] = await page.evaluate((key) => JSON.parse(localStorage.getItem(key)), `decanti.cellar-outbox.v1.${USER_ID}`)
    assert.equal(entry.pro, true, 'not marked while on its way')
  })
}
