import assert from 'node:assert/strict'
import { comeBack, gate, later, shownCellar, versionFile, withApp } from '../check-helpers.mjs'

export const name = 'update: the app opens as usual when the check cannot answer, and the web never asks (#454)'

export const check = async () => {
  const down = { status: 200, headers: {}, body: { ios: { minBuild: 101 }, android: { minBuild: 101 } } }
  const answers = {
    'request error': () => null,
    '404': () => ({ ...down, status: 404 }),
    '500': () => ({ ...down, status: 500 }),
    'not JSON': () => ({ ...down, body: '<html></html>' }),
    'no entry': () => ({ ...down, body: {} }),
    'bad minimum': () => ({ ...down, body: { ios: { minBuild: '101' } } }),
    'the same build': () => ({ ...down, body: { ios: { minBuild: 100 }, android: { minBuild: 999 } } }),
    'bad test build': () => ({ ...down, body: { ios: { minBuild: 100, testBuild: '100' } } }),
    // Later than the 5 seconds it has.
    'a late answer': () => later(6000).then(() => down),
  }
  const usual = await withApp({ account: 'free', phone: 'ios' }, shownCellar)
  const opensAsUsual = async (page, name) => {
    // Offline, the saved copy shows once the load has given up.
    await page.locator('.wine-list .wine-name').first().waitFor()
    assert.equal(await gate(page).count(), 0, name)
    assert.equal(await page.locator('[inert]').count(), 0, name)
    assert.deepEqual(await shownCellar(page), usual, name)
    assert.equal(await page.locator('.toast').count(), 0, name)
  }
  await Promise.all(Object.entries(answers).map(([name, answer]) => {
    const server = versionFile(answer)
    return withApp({ account: 'free', phone: 'ios', routes: server.routes }, async (page) => {
      assert.ok(server.asked > 0, name)
      await opensAsUsual(page, name)
    })
  }))
  await Promise.all([null, '', '1.0', '99b'].map((build) => withApp({ account: 'free', phone: 'ios', build, routes: versionFile().routes }, (page) => opensAsUsual(page, `build ${build}`))))
  // Blocked, then relaunched with no connection: the answer wasn't kept.
  await withApp({ account: 'free', phone: 'ios', routes: versionFile().routes }, async (page) => {
    await gate(page).waitFor()
    await page.context().setOffline(true)
    await page.reload()
    await page.locator('.app-launch-overlay').waitFor({ state: 'detached' })
    await page.locator('.cellar-load-error').waitFor()
    await opensAsUsual(page, 'offline launch')
  })
  const server = versionFile()
  await withApp({ account: 'free', routes: server.routes }, async (page) => {
    await comeBack(page)
    await page.evaluate(() => window.dispatchEvent(new Event('online')))
    await later(500)
    await opensAsUsual(page, 'web')
    assert.equal(server.asked, 0)
  })
}
