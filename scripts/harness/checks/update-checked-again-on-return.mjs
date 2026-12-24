import assert from 'node:assert/strict'
import { comeBack, expectOnlyGate, gate, later, versionFile, withApp } from '../check-helpers.mjs'

export const name = 'update: checked again on return and on reconnect; a failed one keeps the screen, a good one brings the app back as it was (#454)'

export const check = async () => {
  const server = versionFile()
  server.allow()
  await withApp({ account: 'guest', phone: 'android', routes: server.routes }, async (page) => {
    const kept = () => page.evaluate(() => JSON.stringify(Object.entries(localStorage).sort()))
    await page.locator('.tab-fab').click()
    await page.getByRole('button', { name: 'Type it in' }).click()
    const field = page.locator('.wine-form-body input[type="text"], .wine-form-body input:not([type])').first()
    await field.fill('Half typed')
    const before = await kept()
    server.block()
    await comeBack(page)
    await gate(page).waitFor()
    for (const [name, answer] of Object.entries({ error: () => null, 404: () => ({ status: 404, body: '' }), 'not JSON': () => ({ status: 200, body: '<html>' }) })) {
      const { asked } = server
      server.answer = answer
      await comeBack(page)
      await later(300)
      assert.ok(server.asked > asked, name)
      await expectOnlyGate(page, name)
    }
    await page.context().setOffline(true)
    await comeBack(page)
    await later(300)
    await expectOnlyGate(page, 'offline')
    server.allow()
    // Reconnecting is enough.
    await page.context().setOffline(false)
    await gate(page).waitFor({ state: 'detached', timeout: 3000 })
    assert.equal(await page.locator('[inert], body > [aria-hidden]').count(), 0)
    assert.equal(await field.inputValue(), 'Half typed')
    assert.equal(await kept(), before)
    await field.fill('Typed again')
  })
}
