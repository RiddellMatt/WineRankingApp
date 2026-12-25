import assert from 'node:assert/strict'
import { askedAt, later, looks, openProfile, text, withApp, withSilentStore } from '../check-helpers.mjs'

export const name = 'launch limit: an answer within 5 seconds, an error, or no store at all shows what it always did (#564 gap 3, criterion 7)'

export const check = async () => {
  const sizes = looks.filter(({ textScale }) => textScale === 100)
  await Promise.all(['confirmed', 'unconfirmed', 'inactive', 'unknown'].flatMap((answer, n) => ['free', 'member'].map((who) => withSilentStore(who, sizes[n], async (page, store, server) => {
    const where = `${who}, ${answer}`
    await page.reload()
    const asked = await askedAt(store, 1)
    await openProfile(page)
    await later(asked + 2000 - Date.now())
    assert.ok(await page.getByText('Loading profile…', { exact: true }).isVisible(), `${where}: waiting`)
    if (answer === 'confirmed') server.set({ is_pro: true })
    store.answer(1, answer)
    await page.locator('.profile-panel').waitFor({ timeout: 5000 })
    const pro = answer === 'confirmed' || answer === 'unconfirmed'
    await page.getByRole('button', { name: pro ? 'Stats' : 'Stats (Pro feature)', exact: true }).waitFor()
    // Nothing changes when the 5 seconds have passed. The points arrive a moment after the profile.
    await later(1000)
    const before = await text(page)
    await later(asked + 7000 - Date.now())
    assert.equal(await text(page), before, where)
    assert.equal(await page.locator('.profile-panel .pro-badge').count(), pro ? 1 : 0, where)
  }))))
  // On the web there is no store to ask.
  await withApp({ account: 'free' }, async (page) => {
    await page.reload()
    await openProfile(page)
    await page.locator('.profile-panel').waitFor({ timeout: 4000 })
  })
}
