import assert from 'node:assert/strict'
import { SECOND_USER_ID } from '../backend.mjs'
import { BUSY, UNREACHABLE_CELLAR, deleteWine, expectUnsent, fillEmail, fillOutbox, later, outbox, signOut, submit, tab, tap, unsentLine, watchUnsent, wineWrites, withApp } from '../check-helpers.mjs'

export const name = 'unsent changes belong to one account: nothing of them shows or is sent for the next person, and they are back with their own (#524, criteria 4 and 11)'

export const check = async () => {
  const writes = wineWrites(() => BUSY)
  await withApp({ account: 'free', emailAccount: 'pro', routes: writes.routes }, async (page) => {
    await watchUnsent(page)
    await fillOutbox(page, ['Mine alone'])
    await page.reload()
    await expectUnsent(page, 1)
    await signOut(page)
    await page.getByRole('alertdialog').getByRole('button', { name: 'Sign out' }).click()
    await page.locator('.auth-choices').waitFor({ timeout: 8000 })
    const before = writes.tries.length
    await later(7000)
    await page.evaluate(() => { window.unsentSeen = false })
    await fillEmail(page)
    await submit(page)
    await page.locator('.tabs-dock').waitFor({ timeout: 15_000 })
    await tab(page, 'Cellar')
    await later(18_000)
    assert.deepEqual([writes.tries.length, await page.evaluate(() => window.unsentSeen)], [before, false], 'nothing sent or shown for the second person')
    // Their own failed save is counted alone.
    await deleteWine(page, 'Whispering Angel')
    await expectUnsent(page, 1)
    assert.ok(writes.tries.slice(before).every(({ what, who }) => what === 'removal' && who === SECOND_USER_ID))
    assert.deepEqual(await outbox(page), ['upsert Mine alone'])
  })
  // The same person again.
  const own = wineWrites(() => BUSY)
  await withApp({ account: 'free', routes: own.routes }, async (page) => {
    await fillOutbox(page, ['Mine alone'])
    const session = await page.evaluate(() => Object.entries(localStorage).find(([key]) => key.endsWith('-auth-token')))
    await page.reload()
    await expectUnsent(page, 1)
    await signOut(page)
    await page.getByRole('alertdialog').getByRole('button', { name: 'Sign out' }).click()
    await page.locator('.auth-choices').waitFor({ timeout: 8000 })
    const before = own.tries.length
    await page.evaluate(([key, value]) => localStorage.setItem(key, value), session)
    await page.reload()
    await expectUnsent(page, 1)
    assert.ok(own.tries.length > before)
  })
  // Never beside the other line.
  let down = false
  const both = wineWrites(() => BUSY)
  await withApp({ account: 'pro', routes: { ...both.routes, 'GET /rest/v1/wines': () => (down ? BUSY : undefined) } }, async (page) => {
    await fillOutbox(page, ['Dinner Barolo'])
    down = true
    await page.reload()
    await page.locator('.cellar-load-error').filter({ hasText: UNREACHABLE_CELLAR }).waitFor()
    await later(6000)
    assert.equal(await page.locator('.cellar-load-error').count(), 1)
    assert.equal(await unsentLine(page).count(), 0)
    down = false
    await tap(page, 'Try again')
    await expectUnsent(page, 1)
    assert.equal(await page.locator('.cellar-load-error').count(), 1)
    await page.context().setOffline(true)
    await page.locator('.offline-banner').waitFor()
    assert.equal(await unsentLine(page).count(), 0)
  })
}
