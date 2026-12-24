import assert from 'node:assert/strict'
import { NOW } from '../backend.mjs'
import { DAY, DOWN, PROFILES, later, openEditProfile, planServer, signIn, withApp } from '../check-helpers.mjs'

export const name = 'ads: no consent form, tracking prompt or banner before the plan is known, so never for Pro; a free account gets them after (#558)'

export const check = async () => {
  const adCalls = (page) => page.evaluate(() => window.harnessPhone.adCalls)
  const FIRST_RUN = { eea: ['showConsentForm', 'requestTrackingAuthorization', 'showBanner'], other: ['requestTrackingAuthorization', 'showBanner'] }
  const expectAds = async (page, ads) => {
    await page.waitForFunction(() => window.harnessPhone.adCalls.includes('showBanner'), null, { timeout: 8000 })
    assert.deepEqual(await adCalls(page), FIRST_RUN[ads])
  }
  const slowBy = (ms) => ({ [PROFILES]: () => later(ms).then(() => undefined) })
  // Someone signs in on a phone that knows nothing about them.
  for (const emailAccount of ['pro', 'free']) {
    await Promise.all([0, 150, 300, 600].flatMap((ms) => ['eea', 'other'].map((ads) => withApp({ account: 'signed-out', emailAccount, phone: 'ios', ads, routes: slowBy(ms) }, async (page) => {
      await later(1500)
      assert.deepEqual(await adCalls(page), [], 'signed out')
      await signIn(page)
      if (emailAccount === 'free') return expectAds(page, ads)
      await later(4000)
      assert.deepEqual(await adCalls(page), [], `Pro, ${ads}, profile ${ms} ms late`)
    }))))
  }
  // The profile can't be read: nothing, until it can.
  await Promise.all(['pro', 'free'].flatMap((account) => [['failed', DOWN], ['never answered', new Promise(() => {})]].map(([how, answer]) => {
    const server = planServer(account)
    server.down = answer
    return withApp({ account: 'signed-out', emailAccount: account, phone: 'ios', ads: 'eea', routes: { [PROFILES]: (request) => (request.method === 'GET' && server.down !== undefined ? server.down : undefined) } }, async (page) => {
      await signIn(page)
      await later(12_000)
      assert.deepEqual(await adCalls(page), [], `${account}, ${how}`)
      server.down = undefined
      await page.evaluate(() => window.dispatchEvent(new Event('online')))
      if (account === 'free') return expectAds(page, 'eea')
      await later(4000)
      assert.deepEqual(await adCalls(page), [], `${account}, ${how}, then read`)
    })
  })))
  // A name or photo save answers without the invite end date, so after a failed read it says nothing about the plan.
  await Promise.all(['name', 'photo'].flatMap((edit) => [0, 600].map((ms) => {
    const server = planServer('free')
    server.set({ pro_until: new Date(NOW + 30 * DAY).toISOString() })
    server.down = DOWN
    const routes = { [PROFILES]: async (request) => {
      if (request.method === 'GET') await later(ms)
      return server.routes[PROFILES](request)
    } }
    return withApp({ account: 'free', phone: 'ios', ads: 'eea', routes }, async (page) => {
      const where = `invite Pro, ${edit} saved after a failed read, profile ${ms} ms late`
      // The saved photo is public: the page shows it without a sign-in.
      await page.context().route('**/storage/v1/object/public/**', (route) => route.fulfill({ status: 204 }))
      await openEditProfile(page)
      await later(2000)
      assert.deepEqual(await adCalls(page), [], where)
      // The server is back, and nothing has asked it again yet.
      server.down = undefined
      const saved = page.waitForResponse((response) => response.request().method() === 'PATCH' && response.url().includes(PROFILES))
      if (edit === 'name') {
        await page.getByLabel('Display name').fill('Harper N')
        await page.getByRole('button', { name: 'Save name' }).click()
      } else {
        const png = await page.screenshot({ clip: { x: 0, y: 0, width: 8, height: 8 } })
        await page.locator('.account-panel input[type="file"]').setInputFiles({ name: 'me.png', mimeType: 'image/png', buffer: png })
      }
      await saved
      await later(4000)
      assert.deepEqual(await adCalls(page), [], where)
    })
  })))
  // Pro from an invite, which the paid flag doesn't show.
  const invited = planServer('free')
  invited.set({ pro_until: new Date(NOW + 30 * DAY).toISOString() })
  await withApp({ account: 'free', phone: 'ios', ads: 'eea', routes: invited.routes }, async (page) => {
    await later(4000)
    assert.deepEqual(await adCalls(page), [], 'invite Pro')
  })
  // The server says free and the store never answers: the ads wait 10 seconds for it, not for ever.
  await withApp({ account: 'signed-out', emailAccount: 'free', phone: 'ios', ads: 'eea', store: true }, async (page) => {
    await page.exposeFunction('harnessReconcile', () => new Promise(() => {}))
    await signIn(page)
    await later(5000)
    assert.deepEqual(await adCalls(page), [], 'still asking the store')
    await expectAds(page, 'eea')
  })
}
