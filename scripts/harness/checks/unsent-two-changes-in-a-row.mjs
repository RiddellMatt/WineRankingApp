import assert from 'node:assert/strict'
import { BUSY, deleteWine, later, outbox, saveWine, text, typeWine, unsentLine, watchUnsent, wineWrites, withApp } from '../check-helpers.mjs'

export const name = 'two changes to one wine in a row: the last one made is what the screen and the account keep, whichever is answered first or fails (#524, criterion 9)'

export const check = async () => {
  const NAME = 'Whispering Angel'
  // What the first and the second change are answered, and after how long. Later tries get through.
  const cases = [
    { name: 'the first fails, then the second gets through', answers: [[600, BUSY], [1500]] },
    { name: 'the first is dropped, then the second gets through', answers: [[600, null], [1500]] },
    { name: 'the second is quick, the first fails late', answers: [[2500, BUSY], [300]] },
    { name: 'the second is quick, the first gets through late', answers: [[2500], [300]] },
    { name: 'the first gets through, the second fails', answers: [[2000], [300, BUSY]] },
    { name: 'both fail', answers: [[600, BUSY], [600, BUSY]] },
    { name: 'removed, the save fails first', remove: true, answers: [[3000, BUSY], [4000]] },
    { name: 'removed, the save fails late', remove: true, answers: [[4000, BUSY], [100]] },
    { name: 'removed, the save gets through late', remove: true, answers: [[4000], [100]] },
    { name: 'removed, and both fail', remove: true, answers: [[2000, BUSY], [100, BUSY]] },
  ]
  const results = await Promise.allSettled(cases.map(async ({ name, remove, answers }) => {
    let tries = 0
    let sending = 0
    let together = 0
    const answer = async (request) => {
      const rows = request.method === 'DELETE' ? null : [request.body].flat()
      if (rows && !rows.some((row) => row.name.startsWith(NAME))) return undefined
      const [ms, body] = answers[tries++] ?? [50]
      together = Math.max(together, ++sending)
      await later(ms)
      sending--
      return body
    }
    await withApp({ account: 'pro', routes: { 'POST /rest/v1/wines': answer, 'DELETE /rest/v1/wines': answer } }, async (page) => {
      const heart = page.getByRole('button', { name: new RegExp(`^(Unf|F)avorite ${NAME}`) })
      const state = async () => ((await heart.count()) ? await heart.first().getAttribute('aria-pressed') : 'gone')
      const wanted = remove ? 'gone' : await state()
      await heart.first().click()
      if (remove) await deleteWine(page, NAME)
      else {
        await page.waitForFunction(([label, before]) => [...document.querySelectorAll('button[aria-pressed]')].some((button) => button.getAttribute('aria-label')?.includes(label) && button.getAttribute('aria-pressed') !== before), [NAME, wanted])
        await heart.first().click()
      }
      await later(100)
      // Long enough for a retry of whatever failed.
      for (const end = Date.now() + 11_000; Date.now() < end; await later(100)) {
        assert.equal(await state(), wanted, `${name}: the screen went back to the older change`)
      }
      assert.deepEqual(await outbox(page), [], `${name}: still queued`)
      await page.reload()
      await page.locator('.wine-list .wine-name').first().waitFor()
      await later(1500)
      assert.equal(await state(), wanted, `${name}: the account has the older change`)
      assert.equal(together, 1, `${name}: sent at the same time`)
    })
  }))
  const wrong = results.filter(({ status }) => status === 'rejected').map(({ reason }) => reason.message.split('\n')[0])
  assert.equal(wrong.length, 0, wrong.join('\n'))
  // A newer change waiting for a slow first one hasn't failed, and isn't said to.
  await withApp({ account: 'pro', routes: { 'POST /rest/v1/wines': ({ body }) => ([body].flat()[0].name.startsWith(NAME) ? later(3000).then(() => undefined) : undefined) } }, async (page) => {
    await watchUnsent(page)
    await page.reload()
    const heart = page.getByRole('button', { name: new RegExp(`^(Unf|F)avorite ${NAME}`) })
    await heart.first().click()
    await later(150)
    await heart.first().click()
    // Another wine saved meanwhile sends the queue.
    await deleteWine(page, 'Barolo Riserva')
    await later(7000)
    assert.deepEqual([await outbox(page), await page.evaluate(() => window.unsentSeen)], [[], false], 'waiting its turn')
  })
  // Saved, but the profile read after it fails: the wine arrived, so it isn't queued or sent again over a newer change.
  let profileDown = false
  const once = wineWrites(() => undefined)
  await withApp({ account: 'pro', routes: { ...once.routes, 'GET /rest/v1/profiles': () => (profileDown ? BUSY : undefined) } }, async (page) => {
    profileDown = true
    await page.getByRole('button', { name: new RegExp(`^(Unf|F)avorite ${NAME}`) }).first().click()
    // The client asks for the profile four times over 7 seconds before it gives up; a retry would come 5 after.
    await later(14_000)
    assert.deepEqual([once.tries.length, await outbox(page), await unsentLine(page).count(), await page.locator('.toast').count()], [1, [], 0, 0], 'the profile failed, not the save')
  })
  // Online, a dropped save or removal says it will be tried again, not "when you're back online".
  await withApp({ account: 'pro', routes: wineWrites(() => null).routes }, async (page) => {
    await typeWine(page, 'Dinner Barolo')
    await saveWine(page)
    await page.locator('.toast').filter({ hasText: "It hasn't reached your account yet, so Decanti will try again." }).waitFor()
    await deleteWine(page, NAME)
    await page.locator('.toast').filter({ hasText: "It's still in your account, so Decanti will try again." }).waitFor()
    assert.doesNotMatch(await text(page), /back online/)
  })
}
