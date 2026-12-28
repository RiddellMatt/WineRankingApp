import assert from 'node:assert/strict'
import { CELLAR_FULL, NAME_21, SAVED_UNTIL_PRO, later, missedMember, outbox, refusedUpdate, startMissed, tab, text, typeWine, withApp } from '../check-helpers.mjs'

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
  // Refused after half a second while the screen says Pro: kept on the phone, once (Add, then Mark as tried).
  const sent = []
  const refuse = (request) => (request.method === 'POST' ? (sent.push(request.body), later(500).then(() => CELLAR_FULL)) : refusedUpdate(request))
  await missedMember({ extraRoutes: { '/rest/v1/wines': refuse } }, async (page, store) => {
    await startMissed(page, store)
    const form = page.locator('.wine-form-modal')
    const submit = page.locator('.wine-form-submit')
    const keptOnce = async (where, waiting) => {
      const before = sent.length
      await page.evaluate(() => (window.said = []))
      await submit.click()
      await later(150)
      await submit.evaluate((button) => button.click())
      await form.waitFor({ state: 'detached', timeout: 5000 })
      await later(500)
      assert.equal(sent.length - before, 1, `${where}: sent once`)
      assert.equal(await page.evaluate((words) => window.said.filter((one) => one.includes(words)).length, SAVED_UNTIL_PRO), 1, `${where}: said once`)
      assert.doesNotMatch(await text(page), /Already in your cellar|didn't fit/, where)
      assert.deepEqual(await outbox(page), waiting, where)
      const reveal = page.locator('.rank-reveal-panel')
      if (await reveal.isVisible()) await reveal.getByRole('button').last().click()
      await tab(page, 'Cellar')
    }
    await typeWine(page, NAME_21)
    await keptOnce('add', [`upsert ${NAME_21}`])
    await page.locator('.cellar-segment-btn').nth(1).click()
    const card = page.locator('.wishlist-card').filter({ hasText: 'Brunello di Montalcino' })
    const name = 'Brunello di Montalcino'
    await card.getByRole('button', { name: /Mark as tried/ }).click()
    await form.waitFor()
    // Clear of the first one's retry, which would be sent meanwhile.
    await later(6000)
    await keptOnce('mark as tried', [`upsert ${NAME_21}`, `upsert ${name}`])
  })
}
