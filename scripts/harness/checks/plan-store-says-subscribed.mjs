import assert from 'node:assert/strict'
import { DOWN, assertConfirmed, assertNeverFree, comeBack, favorite, isPro, later, looks, missedMember, relaunch, savedPlan, text, watchForFree } from '../check-helpers.mjs'

export const name = 'plan: a subscription in the store the server keeps missing: never a free sign, Add opens the form, offline and at the next start too (#525, criteria 1 and 3)'

export const check = async () => {
  const sizes = looks.filter(({ textScale }) => textScale === 100)
  await Promise.all(sizes.map((look) => missedMember(look, async (page, store, server) => {
    await watchForFree(page)
    await page.reload()
    await store.asked(1)
    await isPro(page)
    store.answer(1, 'unconfirmed')
    await later(1500)
    await isPro(page)
    await assertConfirmed(page, 'saved like a purchase')
    await assertNeverFree(page)
    // Every later read says free: after a save, on coming back, and once the connection returns.
    await favorite(page)
    await comeBack(page)
    // Coming back asks again (#603), with the same answer.
    await store.asked(2)
    store.answer(2, 'unconfirmed')
    await page.context().setOffline(true)
    await later(500)
    await page.context().setOffline(false)
    await favorite(page)
    await later(1000)
    await assertConfirmed(page, 'later reads')
    await assertNeverFree(page)
    await page.locator('.tab-fab, .tabs-dock button').filter({ hasText: 'Add' }).first().evaluate((button) => button.click())
    await page.getByRole('button', { name: 'Type it in' }).click()
    await page.locator('.wine-form-modal').waitFor()
    assert.doesNotMatch(await text(page), /free AI scan/)
    // The next start without signal, then with it.
    await page.context().setOffline(true)
    await relaunch(page)
    await isPro(page)
    assert.equal((await savedPlan(page)).plan.unconfirmedOpens, 1, 'the 7 days run as for any member')
    await page.context().setOffline(false)
    await store.asked(3)
    store.answer(3, 'unconfirmed')
    await later(1500)
    await assertConfirmed(page, 'back online')
    await page.reload()
    await store.asked(4)
    store.answer(4, 'unconfirmed')
    await later(1500)
    await isPro(page)
    await assertNeverFree(page)
    // The profile can't be read, then "Try again" reads it.
    server.down = DOWN
    await relaunch(page, "Couldn't reach your account.")
    server.down = undefined
    await page.locator('.cellar-load-error').getByRole('button', { name: 'Try again' }).click()
    await store.asked(5)
    store.answer(5, 'unconfirmed')
    await later(1500)
    await assertConfirmed(page, 'after Try again')
    await assertNeverFree(page)
  })))
}
