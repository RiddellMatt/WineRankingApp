import assert from 'node:assert/strict'
import { expireSession } from '../index.mjs'
import { PROFILES, SETTINGS, TOKEN, deleteWine, later, launchOf, outbox, recordData, watchLaunch, whatOf, withApp } from '../check-helpers.mjs'

export const name = 'a working account is never called unreachable: a connection check that is slow or failing, and everything slow (#452, fix round 1)'

export const check = async () => {
  const cases = {
    'check takes 3 seconds': (path) => (path === SETTINGS ? later(3000).then(() => undefined) : undefined),
    'check never answers': (path) => (path === SETTINGS ? new Promise(() => {}) : undefined),
    'check says 503': (path) => (path === SETTINGS ? { status: 503, body: {} } : undefined),
    'check says 429': (path) => (path === SETTINGS ? { status: 429, body: {} } : undefined),
    'everything takes 3 seconds': () => later(3000).then(() => undefined),
  }
  await Promise.all(Object.entries(cases).flatMap(([name, answer]) => [false, true].map(async (expired) => {
    let on = false
    const routes = Object.fromEntries([SETTINGS, TOKEN, PROFILES, 'GET /rest/v1/wines'].map((path) => [path, () => (on ? answer(path) : undefined)]))
    await withApp({ account: 'pro', routes }, async (page) => {
      await watchLaunch(page)
      if (expired) await expireSession(page)
      on = true
      const sent = recordData(page)
      await page.reload()
      await page.locator('.wine-list .wine-name').first().waitFor({ timeout: 8000 })
      await later(20_000)
      const what = `${name}, ${expired ? 'expired' : 'good'} token`
      assert.deepEqual((await launchOf(page)).seen, [], what)
      assert.ok(whatOf(sent).includes('GET /rest/v1/wines'), `${what}: its requests go out`)
      // Saving isn't held back.
      const before = sent.length
      await deleteWine(page, 'Whispering Angel')
      await later(4000)
      assert.deepEqual([whatOf(sent).slice(before).includes('DELETE /rest/v1/wines'), await outbox(page)], [true, []], what)
    })
  })))
}
