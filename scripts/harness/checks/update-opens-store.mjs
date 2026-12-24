import assert from 'node:assert/strict'
import { openedInBrowser } from '../index.mjs'
import { APP_STORE, PLAY_STORE, gate, later, versionFile, withApp } from '../check-helpers.mjs'

export const name = "update: the button opens this phone's store listing, and says so if it stays shut (#454)"

export const check = async () => {
  const phones = { ios: [APP_STORE, "Couldn't open the App Store. Open it and search for Decanti."], android: [PLAY_STORE, "Couldn't open Google Play. Open it and search for Decanti."] }
  await Promise.all(Object.entries(phones).map(([phone, [listing, words]]) => withApp({ phone, routes: versionFile().routes }, async (page) => {
    const button = page.getByRole('button', { name: 'Update Decanti' })
    const line = gate(page).getByRole('status')
    const place = await button.boundingBox()
    await button.click()
    assert.deepEqual(await openedInBrowser(page), [listing])
    assert.equal(await line.innerText(), '')
    await line.filter({ hasText: words }).waitFor({ timeout: 5000 })
    assert.equal(await line.innerText(), words)
    assert.deepEqual(await button.boundingBox(), place, 'the button stays where it was')
    // It still works, and leaving for the store needs no line, then or on return.
    await button.click()
    assert.deepEqual(await openedInBrowser(page), [listing, listing])
    await page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true })
      document.dispatchEvent(new Event('visibilitychange'))
    })
    await later(3500)
    assert.equal(await line.innerText(), '')
    await page.evaluate(() => {
      delete document.visibilityState
      document.dispatchEvent(new Event('visibilitychange'))
      // A phone that refuses outright.
      window.open = () => { throw new Error('refused') }
    })
    await button.click()
    await line.filter({ hasText: words }).waitFor({ timeout: 1000 })
  })))
}
