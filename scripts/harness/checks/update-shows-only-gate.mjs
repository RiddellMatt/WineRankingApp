import assert from 'node:assert/strict'
import { ACCOUNTS } from '../backend.mjs'
import { finishSignIn, openPaywall } from '../index.mjs'
import { GOOGLE, SAVED, comeBack, expectOnlyGate, gate, later, openSaveSheet, readableButtons, startSignIn, versionFile, withApp } from '../check-helpers.mjs'

export const name = 'update: a build that is too old shows only "Time to update", in every account state and over everything open (#454)'

export const check = async () => {
  await Promise.all(Object.keys(ACCOUNTS).flatMap((account) => ['ios', 'android'].map((phone) => withApp({ account, phone, routes: versionFile().routes }, async (page) => {
    await expectOnlyGate(page, `${account} ${phone}`)
    assert.equal(await gate(page).innerText().then((words) => words.replace(/\s+/g, ' ').trim()), 'Time to update This version of Decanti is too old to keep working. Update to carry on. Your wines stay where they are. Update Decanti')
  }))))
  // A cold start says the title first.
  await withApp({ phone: 'ios', routes: versionFile().routes }, async (page) => {
    await page.reload()
    await page.locator('.app-launch-overlay').waitFor({ state: 'detached' })
    assert.equal(await page.evaluate(() => document.activeElement.textContent), 'Time to update')
  })
  const open = {
    'the Pro sheet': (page) => openPaywall(page),
    // The top list opens the share sheet on a phone, so this one is from saving the account.
    'a toast': async (page) => {
      await page.evaluate(() => (window.harnessHoldToasts = true))
      await openSaveSheet(page)
      await startSignIn(page, GOOGLE)
      await finishSignIn(page)
      await page.locator('.toast').filter({ hasText: SAVED }).waitFor()
    },
    'the add form': async (page) => {
      await page.locator('.tab-fab').click()
      await page.getByRole('button', { name: 'Type it in' }).click()
      await page.locator('.wine-form-body').waitFor()
    },
    'wine details': async (page) => {
      await page.locator('.wine-list .wine-name').first().click()
      await page.locator('.wine-detail-sheet').waitFor()
    },
    'the guide': async (page) => {
      await page.locator('.tabs-dock button').last().click()
      await page.getByRole('button', { name: /App tour/ }).click()
      await page.locator('[aria-modal="true"]').waitFor()
    },
    'the save sheet': (page) => openSaveSheet(page),
  }
  await Promise.all(Object.entries(open).map(([name, show]) => {
    const server = versionFile()
    server.allow()
    return withApp({ account: 'guest', phone: 'ios', routes: server.routes }, async (page) => {
      await show(page)
      const before = await page.locator('#root').innerHTML()
      server.block()
      await comeBack(page)
      await expectOnlyGate(page, name)
      // Something the app adds later is held back too.
      await page.evaluate(() => document.body.append(Object.assign(document.createElement('button'), { textContent: 'late' })))
      await later(50)
      assert.deepEqual(await readableButtons(page), ['Update Decanti'], name)
      // The offline pill comes on underneath.
      await page.context().setOffline(true)
      await page.locator('.offline-banner').waitFor({ state: 'attached' })
      await expectOnlyGate(page, `${name}, offline`)
      await page.context().setOffline(false)
      await page.locator('.offline-banner').waitFor({ state: 'detached' })
      // Escape didn't close it.
      if (name !== 'a toast') assert.equal((await page.locator('#root [aria-modal="true"]').count()) > 0, before.includes('aria-modal="true"'), name)
    })
  }))
}
