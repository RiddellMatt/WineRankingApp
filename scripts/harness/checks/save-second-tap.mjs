import assert from 'node:assert/strict'
import { isPro, later, missedMember, outbox, refusedUpdate, tab, text, typeWine, withApp } from '../check-helpers.mjs'

export const name = 'save: while one is out, a second tap does nothing, and the form says it is saving and stays put (#525)'

export const check = async () => {
  // A server that takes its time, and accepts.
  const posts = []
  const slow = (request) => (request.method === 'POST' ? (posts.push(request.body), later(2000)) : undefined)
  await withApp({ account: 'pro', routes: { '/rest/v1/wines': slow } }, async (page) => {
    await page.waitForLoadState('networkidle')
    const form = page.locator('.wine-form-modal')
    const submit = page.locator('.wine-form-submit')
    const saveTwice = async (where) => {
      const before = posts.length
      await submit.click()
      await later(100)
      await submit.evaluate((button) => button.click())
      await form.getByRole('button', { name: 'Saving…', exact: true }).waitFor({ timeout: 1500 })
      assert.equal(await submit.isDisabled(), true, `${where}: save can be tapped again`)
      assert.equal(await form.getByRole('button', { name: 'Close' }).isDisabled(), true, `${where}: the form can be closed`)
      await form.evaluate((element) => element.requestSubmit())
      await page.keyboard.press('Escape')
      await later(200)
      assert.equal(await page.getByText('Already in your cellar').count(), 0, `${where}: a duplicate of itself`)
      assert.equal(await form.count(), 1, `${where}: closed while saving`)
      await form.waitFor({ state: 'detached', timeout: 8000 })
      await later(500)
      assert.equal(posts.length - before, 1, `${where}: sent once`)
    }
    await typeWine(page, 'Twice Tapped')
    await saveTwice('add')
    const reveal = page.locator('.rank-reveal-panel')
    if (await reveal.waitFor({ timeout: 1500 }).then(() => true, () => false)) await reveal.getByRole('button').last().click()
    await tab(page, 'Cellar')
    await page.locator('.cellar-segment-btn').nth(1).click()
    await page.getByRole('button', { name: /Mark as tried/ }).first().click()
    await form.waitFor()
    await saveTwice('mark as tried')
  })
  // A quick answer never shows it.
  await withApp({ account: 'pro' }, async (page) => {
    await page.waitForLoadState('networkidle')
    await page.evaluate(() => {
      window.sawSaving = false
      new MutationObserver(() => (window.sawSaving ||= document.body.innerText.includes('Saving…'))).observe(document.body, { childList: true, subtree: true, characterData: true })
    })
    await typeWine(page, 'Quick Answer')
    await page.locator('.wine-form-submit').click()
    await page.locator('.wine-form-modal').waitFor({ state: 'detached' })
    assert.equal(await page.evaluate(() => window.sawSaving), false)
  })
  // Refused after half a second: the double tap keeps what was typed (Add, then Mark as tried).
  const sent = []
  const refuse = (request) => (request.method === 'POST' ? (sent.push(request.body), later(500).then(() => ({ status: 400, body: { code: 'P0001', message: 'Free cellar is full.' } }))) : refusedUpdate(request))
  await missedMember({ extraRoutes: { '/rest/v1/wines': refuse } }, async (page, store) => {
    await page.reload()
    await store.asked(1)
    store.answer(1, 'unconfirmed')
    await later(1500)
    await isPro(page)
    await page.evaluate(() => {
      window.claims = []
      new MutationObserver(() => {
        for (const claim of document.querySelectorAll('.xp-toast, .pro-paywall, .rank-reveal-panel, .duplicate-wine-dialog, [aria-labelledby="duplicate-wine-title"]')) window.claims.push(claim.className)
      }).observe(document, { childList: true, subtree: true })
    })
    const form = page.locator('.wine-form-modal')
    const submit = page.locator('.wine-form-submit')
    const refusedTwice = async (where) => {
      const before = sent.length
      await submit.click()
      await later(150)
      await submit.evaluate((button) => button.click())
      await form.getByRole('alert').getByText("Couldn't save that. Please try again.", { exact: true }).waitFor({ timeout: 5000 })
      await later(1000)
      assert.equal(sent.length - before, 1, `${where}: sent once`)
      assert.deepEqual(await page.evaluate(() => window.claims), [], `${where}: points, a rank, a sheet or a duplicate`)
      assert.doesNotMatch(await text(page), /Saved to your cellar|didn't fit/)
      assert.equal(await submit.isEnabled(), true, `${where}: can try again`)
      assert.equal((await outbox(page)).length, 0)
    }
    await typeWine(page, 'Twenty First')
    await refusedTwice('add')
    assert.equal(await page.getByPlaceholder('e.g. Barolo Riserva').inputValue(), 'Twenty First')
    // Closing works again once the answer is in.
    await form.getByRole('button', { name: 'Close' }).click()
    await form.waitFor({ state: 'detached' })
    await tab(page, 'Cellar')
    await page.locator('.cellar-segment-btn').nth(1).click()
    await page.getByRole('button', { name: /Mark as tried/ }).first().click()
    await form.waitFor()
    await later(3000)
    await page.evaluate(() => (window.claims = []))
    await refusedTwice('mark as tried')
  })
}
