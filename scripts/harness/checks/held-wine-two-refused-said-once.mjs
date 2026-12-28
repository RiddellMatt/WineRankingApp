import assert from 'node:assert/strict'
import { NAME_21, expectWaitingForPro, fullCellar, isFree, later, missedMember, outbox, saveWine, startMissed, typeWine } from '../check-helpers.mjs'

export const name = 'held wine: two held wines a free account is then refused are said once (#564, criterion 5)'

export const check = async () => {
  const cap = fullCellar()
  const post = cap.routes['POST /rest/v1/wines']
  let release
  let slow = false
  cap.routes['POST /rest/v1/wines'] = (request) => {
    if (!slow || ![request.body].flat().some((row) => row.name === 'Twenty Second')) return post(request)
    slow = false
    return new Promise((resolve) => (release = () => resolve(post(request))))
  }
  await missedMember({ extraRoutes: cap.routes }, async (page, store) => {
    await startMissed(page, store)
    await page.context().setOffline(true)
    for (const name of [NAME_21, 'Twenty Second']) {
      await typeWine(page, name)
      await saveWine(page)
      await later(500)
    }
    await page.context().setOffline(false)
    await expectWaitingForPro(page, 2)
    // The second is still on its way when the store says no.
    slow = true
    // As two never refused yet, so both are sent: one already known to wait holds the others back (#586).
    await page.evaluate(() => {
      const key = Object.keys(localStorage).find((name) => name.startsWith('decanti.cellar-outbox.'))
      localStorage.setItem(key, JSON.stringify(JSON.parse(localStorage.getItem(key)).map((entry) => ({ ...entry, waits: undefined }))))
    })
    await page.reload()
    await store.asked(2)
    await later(1500)
    assert.ok(release, 'the second was never sent')
    store.answer(2, 'inactive')
    await isFree(page)
    release()
    await later(4000)
    assert.deepEqual(await outbox(page), [])
    assert.equal(await page.evaluate(() => window.said.filter((words) => /didn't fit/.test(words)).length), 1)
  })
}
