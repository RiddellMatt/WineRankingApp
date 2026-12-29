import assert from 'node:assert/strict'
import { USER_ID } from '../backend.mjs'
import { deleteWine, fillEmail, later, outbox, reopenLater, saveWine, signOut, submit, tab, text, typeWine, withApp } from '../check-helpers.mjs'

export const name = 'a change on its way when someone else signs in: never sent as them, kept for its own account, and their cellar opens at once (#452, fix round 1)'

export const check = async () => {
  const whose = ({ headers }) => JSON.parse(Buffer.from(headers.authorization.split('.')[1], 'base64url')).sub
  // The wine itself is stuck, or the photo it waits for is.
  await Promise.all(['wine', 'photo'].map(async (stuck) => {
    const writes = []
    const release = []
    const hold = () => new Promise((resolve) => release.push(resolve))
    const routes = { 'POST /rest/v1/wines': async (request) => {
      const rows = [request.body].flat()
      writes.push([whose(request), rows[0].user_id])
      if (stuck === 'wine') await hold()
      return undefined
    } }
    await withApp({ account: 'free', emailAccount: 'pro', routes }, async (page) => {
      await deleteWine(page, 'Barolo Riserva')
      // Gone before the connection is: still queued, it would be the first entry, where the typed wine is looked for.
      await page.waitForFunction((key) => JSON.parse(localStorage.getItem(key) ?? '[]').length === 0, `decanti.cellar-outbox.v1.${USER_ID}`, { timeout: 15_000 })
      await page.context().route('**/storage/v1/object/wine-photos/**', async (route) => {
        if (stuck === 'photo' && route.request().method() === 'POST') await hold()
        return route.fallback()
      })
      await reopenLater(page)
      await typeWine(page, 'Mine alone')
      await saveWine(page)
      if (stuck === 'photo') await page.evaluate((key) => {
        const box = JSON.parse(localStorage.getItem(key))
        box[0].wine.photos = ['data:image/png;base64,iVBORw0KGgo=']
        localStorage.setItem(key, JSON.stringify(box))
      }, `decanti.cellar-outbox.v1.${USER_ID}`)
      await page.context().setOffline(false)
      await page.reload()
      const until = Date.now() + 15_000
      while (release.length === 0) {
        assert.ok(Date.now() < until, `${stuck}: never sent`)
        await later(50)
      }
      // Its own cellar isn't held up either.
      await page.locator('.wine-list .wine-name').first().waitFor({ timeout: 8000 })
      await signOut(page)
      const dialog = page.getByRole('alertdialog')
      await dialog.getByRole('button', { name: 'Sign out' }).click()
      await page.locator('.auth-choices').waitFor({ timeout: 8000 })
      await fillEmail(page)
      await submit(page)
      const start = Date.now()
      await page.locator('.tabs-dock').waitFor({ timeout: 15_000 })
      await tab(page, 'Cellar')
      await page.locator('.wine-list .wine-name').first().waitFor({ timeout: 15_000 })
      assert.ok(Date.now() - start < 6000, `${stuck}: ${Date.now() - start}ms`)
      for (const go of release.splice(0)) go()
      await later(3000)
      assert.ok(writes.every(([token, owner]) => token === USER_ID && owner === USER_ID), `${stuck}: ${JSON.stringify(writes)}`)
      // The wine had left under its own sign-in and arrived. The photo's wine hadn't, so it waits.
      assert.deepEqual(await outbox(page), stuck === 'wine' ? [] : ['upsert Mine alone'], stuck)
      assert.doesNotMatch(await text(page), /Mine alone/, stuck)
      assert.equal(await page.locator('.toast').count(), 0, `${stuck}: and says nothing about it to them`)
    })
  }))
}
