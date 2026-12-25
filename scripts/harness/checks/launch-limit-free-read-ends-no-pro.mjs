import assert from 'node:assert/strict'
import { DOWN, assertNeverFree, favorite, isFree, isPro, later, missedMember, openEditProfile, openProfile, savedPlan, tab, tap, watchForFree } from '../check-helpers.mjs'

export const name = 'launch limit: past the limit a wine save or a name edit that reads "free" ends no saved Pro, and a saved name stays (#564 gap 3, criterion 5)'

export const check = async () => {
  await Promise.all(['inactive', 'unconfirmed'].flatMap((answer) => [false, true].map((readsFail) => missedMember({}, async (page, store, server) => {
    const where = `${answer}${readsFail ? ', later reads fail' : ''}`
    await watchForFree(page)
    await page.reload()
    await store.asked(1)
    const name = await openEditProfile(page)
    await page.waitForFunction(() => document.querySelector('.account-profile-form input').value === 'Harper Ness', null, { timeout: 8000 })
    await name.fill('Harper N')
    await tap(page, 'Save name')
    await page.getByText('Display name saved.').waitFor()
    await later(1000)
    await tab(page, 'Cellar')
    await favorite(page)
    await later(1000)
    await isPro(page)
    await assertNeverFree(page)
    assert.equal((await savedPlan(page)).flag, 'active', where)
    // On a weak signal the answer can come and the reads after it fail: the name read at the start is old by then.
    if (readsFail) server.down = DOWN
    store.answer(1, answer)
    await later(2500)
    if (answer === 'inactive') await isFree(page)
    else {
      await isPro(page)
      await assertNeverFree(page)
    }
    await openProfile(page)
    assert.equal(await page.locator('.profile-panel-name').innerText(), 'Harper N', where)
  }))))
}
