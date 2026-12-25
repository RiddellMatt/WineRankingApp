import assert from 'node:assert/strict'
import { askedAt, assertConfirmed, isFree, isPro, later, looks, missedMember, openEditProfile, openProfile, savedPlan, signIn, signOut, tab, withSilentStore } from '../check-helpers.mjs'

export const name = 'launch limit: an answer after the limit still counts, at 5 and 15 seconds, and one for someone who has left does nothing (#564 gap 3, criterion 4)'

export const check = async () => {
  const sizes = looks.filter(({ textScale }) => textScale === 100)
  const answers = ['confirmed', 'unconfirmed', 'inactive', 'unknown']
  const cases = [5500, 15_000].flatMap((after) => ['free', 'member'].flatMap((who) => answers.map((answer, n) => ({ after, who, answer, look: sizes[n] }))))
  for (const after of [5500, 15_000]) {
    await Promise.all(cases.filter((one) => one.after === after).map(({ who, answer, look }) => withSilentStore(who, look, async (page, store, server) => {
      const where = `${who}, ${answer} after ${after} ms`
      await page.reload()
      const asked = await askedAt(store, 1)
      await openProfile(page)
      await page.locator('.profile-panel').waitFor({ timeout: 8000 })
      assert.equal(await page.locator('.profile-panel .pro-badge').count(), who === 'member' ? 1 : 0, where)
      // A name being typed when the answer comes is left alone.
      const name = await openEditProfile(page)
      await name.fill('Half typ')
      await later(asked + after - Date.now())
      if (answer === 'confirmed') server.set({ is_pro: true })
      store.answer(1, answer)
      await later(2000)
      assert.equal(await name.inputValue(), 'Half typ', where)
      await tab(page, 'Cellar')
      if (answer === 'confirmed' || answer === 'unconfirmed') {
        await isPro(page)
        await assertConfirmed(page, where)
        await openProfile(page)
        await page.locator('.profile-panel .pro-badge').waitFor()
      } else {
        await isFree(page)
        assert.deepEqual(await savedPlan(page), { flag: null, plan: null }, where)
        await openProfile(page)
        assert.equal(await page.locator('.profile-panel .pro-badge').count(), 0, where)
      }
      assert.equal(await page.locator('.profile-panel-name').innerText(), 'Harper Ness', where)
    })))
  }
  // Nobody, or someone else, is in when it comes.
  await Promise.all(['nobody', 'other'].flatMap((who) => ['confirmed', 'unconfirmed'].map((answer) => missedMember({}, async (page, store) => {
    const where = `${answer}, ${who}`
    await page.reload()
    await store.asked(1)
    await openProfile(page)
    await page.locator('.profile-panel').waitFor({ timeout: 8000 })
    await signOut(page)
    await page.locator('.auth-choices').waitFor()
    if (who === 'other') {
      await signIn(page)
      const asked = await askedAt(store, 2)
      // The first person's limit says nothing about this one.
      await openProfile(page)
      await later(asked + 3000 - Date.now())
      assert.ok(await page.getByText('Loading profile…', { exact: true }).isVisible(), where)
      store.answer(2, 'inactive')
      await page.locator('.profile-panel').waitFor()
      await page.getByRole('button', { name: 'Stats (Pro feature)' }).waitFor()
    }
    const before = await savedPlan(page)
    store.answer(1, answer)
    await later(1500)
    assert.deepEqual(await savedPlan(page), before, where)
    if (who === 'nobody') return assert.ok(await page.locator('.auth-choices').isVisible())
    await page.getByRole('button', { name: 'Stats (Pro feature)' }).waitFor()
    assert.equal(await page.locator('.profile-panel-name').innerText(), 'Sam Vale')
  }))))
}
