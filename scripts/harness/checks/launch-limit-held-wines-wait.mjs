import assert from 'node:assert/strict'
import { USER_ID } from '../backend.mjs'
import { NAME_21, askedAt, expectWaitingForPro, fullCellar, later, missedMember, openProfile, outbox, saveWine, signIn, signInFirstPersonAgain, signOut, startMissed, tab, typeWine, unsentGone, wineCard } from '../check-helpers.mjs'

export const name = 'launch limit: a held wine, and wines held back for Pro, wait for the answer, not for the limit (#564 gaps 1 and 3)'

export const check = async () => {
  await Promise.all(['confirmed', 'inactive'].flatMap((answer) => ['same', 'after someone else'].map(async (who) => {
    const where = `${answer}, ${who}`
    const cap = fullCellar()
    await missedMember({ extraRoutes: cap.routes }, async (page, store, server) => {
      await startMissed(page, store)
      await page.context().setOffline(true)
      await typeWine(page, NAME_21)
      await saveWine(page)
      await later(1000)
      await page.context().setOffline(false)
      await expectWaitingForPro(page, 1)
      let n = 2
      if (who === 'same') await page.reload()
      else {
        await signOut(page)
        await page.getByRole('alertdialog').getByRole('button', { name: 'Sign out' }).click()
        await page.locator('.auth-choices').waitFor()
        await signIn(page)
        await store.asked(2)
        store.answer(2, 'inactive')
        await later(2000)
        await signInFirstPersonAgain(page)
        n = 3
      }
      const asked = await askedAt(store, n)
      const refused = cap.refused
      await openProfile(page)
      await page.locator('.profile-panel').waitFor({ timeout: 8000 })
      await tab(page, 'Cellar')
      await later(asked + 11_000 - Date.now())
      assert.ok(cap.refused > refused || cap.refused > 1, `${where}: never refused`)
      assert.deepEqual([await outbox(page), cap.arrived.includes(NAME_21)], [[`upsert ${NAME_21}`], false], `${where}: past the limit`)
      await wineCard(page, NAME_21).waitFor()
      assert.doesNotMatch(await page.evaluate(() => window.said.join('\n')), /didn't fit/, where)
      if (answer === 'confirmed') {
        cap.full = false
        server.set({ is_pro: true })
      }
      store.answer(n, answer)
      if (answer === 'confirmed') {
        await unsentGone(page, 4000)
        await later(1500)
        assert.deepEqual([await outbox(page), cap.arrived.filter((name) => name === NAME_21).length], [[], 1], where)
      } else {
        await page.locator('.toast').filter({ hasText: "didn't fit in your free cellar" }).waitFor({ timeout: 10_000 })
        await wineCard(page, NAME_21).waitFor({ state: 'detached' })
        assert.deepEqual([await outbox(page), cap.arrived.includes(NAME_21)], [[], false], where)
      }
    })
  })))
  // Wines a free plan couldn't take go up once, when Pro is known to be real.
  const cap = fullCellar()
  await missedMember({ extraRoutes: cap.routes }, async (page, store, server) => {
    const key = `decanti.held-back-wines.v1.${USER_ID}`
    await page.evaluate(([to, from]) => {
      const [model] = JSON.parse(localStorage.getItem(from))
      localStorage.setItem(to, JSON.stringify([{ ...model, id: crypto.randomUUID(), name: 'Held Back', status: 'tried' }]))
    }, [key, `decanti.cellar-cache.v1.${USER_ID}`])
    await page.reload()
    const asked = await askedAt(store, 1)
    await later(asked + 7000 - Date.now())
    assert.deepEqual([cap.refused, await page.evaluate((name) => localStorage.getItem(name) !== null, key)], [0, true], 'sent on the limit')
    cap.full = false
    server.set({ is_pro: true })
    store.answer(1, 'confirmed')
    await wineCard(page, 'Held Back').waitFor({ timeout: 8000 })
    assert.equal(await page.evaluate((name) => localStorage.getItem(name), key), null)
  })
}
