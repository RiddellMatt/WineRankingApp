import assert from 'node:assert/strict'
import { USER_ID } from '../backend.mjs'
import { deleteWine, fillEmail, fillOutbox, later, outbox, signOut, submit, tab, text, wineCard, wineWrites, withApp } from '../check-helpers.mjs'

export const name = 'a removal, or a send from the queue, given up after someone else signed in: kept for its own account, never sent as them, and no news to them (#658, #580)'

export const check = async () => {
  await Promise.all(['removal', 'queue'].map(async (stuck) => {
    let down = true
    const writes = wineWrites(() => (down ? new Promise(() => {}) : undefined))
    const kept = stuck === 'removal' ? ['delete 22222222-0000-4000-8000-000000000002'] : ['upsert Dinner Barolo']
    await withApp({ account: 'pro', emailAccount: 'free', routes: writes.routes }, async (page) => {
      const first = await page.evaluate(() => Object.entries(localStorage).find(([key]) => key.endsWith('-auth-token')))
      if (stuck === 'removal') await deleteWine(page, 'Whispering Angel')
      else {
        await fillOutbox(page, ['Dinner Barolo'])
        await page.reload()
        await page.locator('.wine-list .wine-name').first().waitFor()
      }
      const until = Date.now() + 5000
      while (writes.tries.length === 0 && Date.now() < until) await later(50)
      await signOut(page)
      // It counts as unsent until the account has it.
      await page.getByRole('alertdialog').getByRole('button', { name: 'Sign out' }).click()
      await page.locator('.auth-choices').waitFor({ timeout: 8000 })
      down = false
      await fillEmail(page)
      await submit(page)
      await page.locator('.tabs-dock').waitFor({ timeout: 15_000 })
      await later(14_000)
      await tab(page, 'Cellar')
      assert.deepEqual(await outbox(page), kept, `${stuck}: not kept for its account`)
      assert.equal(await page.locator('.toast, .cellar-load-error').count(), 0, `${stuck}: told to someone else`)
      assert.doesNotMatch(await text(page), /Dinner Barolo/)
      assert.ok(writes.tries.every(({ who }) => who === USER_ID) && writes.arrived.length === 0, `${stuck}: ${JSON.stringify(writes.tries)}`)
      // The first person again: now it goes, as them.
      await page.evaluate(([key, session]) => localStorage.setItem(key, session), first)
      await page.reload()
      await page.waitForFunction((id) => !localStorage.getItem(`decanti.cellar-outbox.v1.${id}`), USER_ID, { timeout: 10_000 })
      await later(1500)
      assert.deepEqual([writes.arrived, writes.tries.at(-1).who], [[stuck === 'removal' ? 'removal' : 'Dinner Barolo'], USER_ID], stuck)
      await page.reload()
      await page.locator('.wine-list .wine-name').first().waitFor()
      assert.equal(await wineCard(page, stuck === 'removal' ? 'Whispering Angel' : 'Dinner Barolo').count(), stuck === 'removal' ? 0 : 1, stuck)
    })
  }))
}
