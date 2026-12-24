import assert from 'node:assert/strict'
import { later, looks, openProfile, withSilentStore } from '../check-helpers.mjs'

export const name = 'launch limit: a level that isn\'t known yet isn\'t shown as a lower one (#564 gap 3)'

export const check = async () => {
  const sizes = looks.filter(({ textScale }) => textScale === 100)
  await Promise.all(['free', 'member'].flatMap((who) => sizes.map((look) => withSilentStore(who, look, async (page, store) => {
    const where = `${who} ${Object.values(look).join(' ')}`
    const level = page.locator('.profile-panel .profile-level')
    // An open where the store answers: the level as it really is.
    await page.reload()
    await store.asked(1)
    store.answer(1, who === 'member' ? 'confirmed' : 'inactive')
    await openProfile(page)
    await level.waitFor()
    await later(2000)
    const known = await level.innerText()
    // Now one where it doesn't.
    await page.reload()
    await store.asked(2)
    await openProfile(page)
    await page.locator('.profile-panel').waitFor({ timeout: 8000 })
    await later(1500)
    assert.equal(await level.count(), 0, `${where}: ${(await level.count()) ? await level.innerText() : ''} against ${known}`)
    store.answer(2, who === 'member' ? 'confirmed' : 'inactive')
    await level.waitFor()
    await later(2000)
    assert.equal(await level.innerText(), known, where)
  }))))
}
