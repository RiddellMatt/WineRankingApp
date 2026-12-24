import assert from 'node:assert/strict'
import { createBackend, NOW, USER_ID } from '../backend.mjs'
import { holdReads, later, planServer, savedCopy, shownCellar, withApp } from '../check-helpers.mjs'

export const name = 'plan: wines held back go up once, under their account, when the cellar is in and before the load ends (#475)'

export const check = async () => {
  const server = planServer('pro')
  const held = holdReads(server)
  const cellar = createBackend({ account: 'pro' })
  let gate = Promise.resolve()
  const sent = []
  server.routes['GET /rest/v1/wines'] = (request) => gate.then(() => cellar.handle(request))
  server.routes['POST /rest/v1/wines'] = (request) => {
    sent.push(...[request.body].flat())
    return cellar.handle(request)
  }
  await withApp({ account: 'pro', routes: server.routes }, async (page) => {
    const name = 'Held Back Blanc'
    const id = '44444444-0000-4000-8000-000000000001'
    const [first] = JSON.parse(await savedCopy(page))
    await page.evaluate(([key, wines]) => localStorage.setItem(key, wines), [
      `decanti.held-back-wines.v1.${USER_ID}`,
      JSON.stringify([{ ...first, id, name, addedAt: NOW }]),
    ])
    let arrive
    gate = new Promise((resolve) => (arrive = resolve))
    held.at(2)
    await page.reload()
    await held.asked
    await later(1500)
    assert.equal(sent.length, 0, 'sent before the cellar came')
    arrive()
    await page.locator('.wine-name').filter({ hasText: name }).first().waitFor({ state: 'attached', timeout: 8000 })
    await later(1000)
    const one = () => assert.deepEqual(sent.map((row) => [row.id, row.user_id]), [[id, USER_ID]])
    one()
    await held.release()
    await later(1500)
    one()
    const shown = await shownCellar(page)
    assert.equal([...shown.tried, ...shown.wishlist].filter((wine) => wine.startsWith(name)).length, 1)
  })
}
