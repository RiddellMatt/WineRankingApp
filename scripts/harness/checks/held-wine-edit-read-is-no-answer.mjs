import assert from 'node:assert/strict'
import { DOWN, NAME_21, PROFILES, expectWaitingForPro, fullCellar, isPro, later, missedMember, outbox, saveWine, signIn, signInFirstPersonAgain, signOut, startMissed, tab, typeWine, wineCard } from '../check-helpers.mjs'

export const name = 'held wine: after someone else, an edit whose own profile read says free is no answer until the launch has asked the store (#564, criterion 7)'

export const check = async () => {
  await Promise.all(['slow store', 'failed read'].flatMap((how) => ['unconfirmed', 'inactive'].map(async (answer) => {
    const where = `${how}, ${answer}`
    const cap = fullCellar()
    let down = false
    let reads = 0
    const profile = ({ url }) => {
      if (!url.searchParams.get('select')?.includes('referral_code')) return undefined
      reads++
      return down ? DOWN : undefined
    }
    await missedMember({ extraRoutes: { ...cap.routes, [`GET ${PROFILES}`]: profile } }, async (page, store) => {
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
      down = how === 'failed read'
      await signInFirstPersonAgain(page)
      if (how === 'slow store') await store.asked(3)
      await later(3000)
      down = false
      await tab(page, 'Cellar')
      // Another rated wine: saving it reads the profile, which says free.
      const before = reads
      await page.getByRole('button', { name: /^(Unf|F)avorite Barolo Riserva/ }).first().click()
      await later(9000)
      assert.ok(reads > before, `${where}: the edit read no profile`)
      assert.deepEqual(await outbox(page), [`upsert ${NAME_21}`], `${where}: before the store answers`)
      await wineCard(page, NAME_21).waitFor()
      assert.doesNotMatch(await page.evaluate(() => window.said.join('\n')), /didn't fit/, where)
      // A launch whose read failed asked the store nothing: the edit runs it again.
      await store.asked(3)
      store.answer(3, answer)
      if (answer === 'unconfirmed') {
        await isPro(page)
        await tab(page, 'Cellar')
        await later(2500)
        assert.deepEqual(await outbox(page), [`upsert ${NAME_21}`], where)
        await wineCard(page, NAME_21).waitFor()
        assert.doesNotMatch(await page.evaluate(() => window.said.join('\n')), /didn't fit/, where)
      } else {
        await page.locator('.toast').filter({ hasText: "didn't fit in your free cellar" }).waitFor({ timeout: 10_000 })
        await wineCard(page, NAME_21).waitFor({ state: 'detached' })
        assert.deepEqual([await outbox(page), cap.arrived.includes(NAME_21)], [[], false], where)
        assert.equal(await page.evaluate(() => window.said.filter((words) => /didn't fit/.test(words)).length), 1, where)
      }
    })
  })))
}
