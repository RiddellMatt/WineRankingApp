import assert from 'node:assert/strict'
import { DOWN, SETTINGS, TOKEN, UNREACHABLE_CELLAR, deleteWine, later, outbox, recordData, reopenLater, saveWine, segments, shownCellar, tab, typeWine, whatOf, withApp } from '../check-helpers.mjs'

export const name = 'added, edited, rated, "Had it again" and deleted offline: each survives a force-close and reaches the account once, in order, with the screen left alone (#452 B6, B13, B14, B15)'

export const check = async () => {
  await Promise.all(['offline', 'unreachable'].map(async (how) => {
    let down = false
    const fail = () => (down ? { status: 503, body: {} } : undefined)
    await withApp({ account: 'pro', routes: { [SETTINGS]: fail, [TOKEN]: fail } }, async (page) => {
      await reopenLater(page, how === 'offline' ? null : () => { down = true })
      const sent = recordData(page)
      await typeWine(page, 'Offline Gamay')
      await saveWine(page)
      await page.locator('.wine-name').filter({ hasText: 'Offline Gamay' }).waitFor()
      await page.reload()
      await page.locator('.wine-name').filter({ hasText: 'Offline Gamay' }).waitFor()
      assert.deepEqual(await outbox(page), ['upsert Offline Gamay'])
      await deleteWine(page, 'Whispering Angel')
      await page.locator('.wine-name').filter({ hasText: 'Catena Malbec' }).click()
      await page.getByRole('button', { name: 'Had it again' }).click()
      await later(500)
      await page.keyboard.press('Escape')
      await page.locator('.wine-detail-sheet').waitFor({ state: 'detached' })
      await page.locator('.wine-name').filter({ hasText: 'Meiomi' }).click()
      await page.locator('.wine-detail-edit').click()
      await page.getByPlaceholder('e.g. Barolo Riserva').fill('Meiomi Coastal')
      await saveWine(page)
      await page.reload()
      await page.locator('.cellar-load-error').waitFor()
      assert.deepEqual((await outbox(page)).sort(), ['delete 22222222-0000-4000-8000-000000000002', 'upsert Catena Malbec', 'upsert Meiomi Coastal', 'upsert Offline Gamay'])
      const names = await page.locator('.wine-name').allInnerTexts()
      assert.ok(names.some((name) => name.includes('Meiomi Coastal')) && !names.some((name) => name.includes('Whispering Angel')))
      // Search, filter and sort work as usual.
      await page.getByRole('searchbox', { name: 'Search by name, winery, region or tag' }).fill('gamay')
      await page.waitForFunction(() => document.querySelectorAll('.wine-list .wine-name').length === 1)
      await page.getByRole('searchbox', { name: 'Search by name, winery, region or tag' }).fill('')
      await later(15_000)
      assert.deepEqual(whatOf(sent), [], `${how}: nothing sent, however long it takes`)

      // Back, with a wine half typed: it stays, and the queue goes up first.
      await typeWine(page, 'Half typed')
      down = false
      const back = Date.now()
      await page.context().setOffline(false)
      while ((await outbox(page)).length) {
        assert.ok(Date.now() - back < 60_000, `${how}: not sent within a minute`)
        await later(200)
      }
      await later(2500)
      assert.equal(await page.getByPlaceholder('e.g. Barolo Riserva').inputValue(), 'Half typed')
      const order = whatOf(sent)
      const writes = sent.filter(({ what }) => /^(POST|DELETE) \/rest\/v1\/wines/.test(what))
      assert.equal(writes.length, 4, `${how}: each once: ${order}`)
      const cellarRead = order.findIndex((what) => what === 'GET /rest/v1/wines')
      const lastWrite = order.findLastIndex((what) => /^(POST|DELETE) \/rest\/v1\/wines/.test(what))
      assert.match(sent[0].url, /profiles.*progress_generation/, `the reset check is first: ${sent.map(({ url }) => url.split('/v1/')[1])}`)
      assert.ok(lastWrite < cellarRead, `${how}: the cellar is read after the queue: ${order}`)
      const profileRead = sent.findIndex(({ url }) => url.includes('/profiles') && url.includes('referral_code'))
      assert.ok(profileRead > cellarRead, `${how}: the profile after the cellar: ${order}`)
      await page.locator('.wine-form-modal').getByRole('button', { name: 'Close' }).click()
      if (await page.getByRole('alertdialog').count()) await page.getByRole('alertdialog').getByRole('button').first().click()
      await page.reload()
      await page.locator('.wine-list .wine-name').first().waitFor()
      await tab(page, 'Cellar')
      assert.equal(await page.locator('.cellar-load-error').count(), 0)
      const final = await page.locator('.wine-name').allInnerTexts()
      assert.equal(final.filter((name) => name.includes('Offline Gamay')).length, 1)
      assert.ok(!final.some((name) => name.includes('Whispering Angel')), 'deleted stays deleted')
      assert.deepEqual(await segments(page), ['Tried (24)', 'Want to try (8)'])
    })
  }))
  // A load that fails after reconnecting keeps the saved wines on screen, and the place on it.
  let broken = false
  await withApp({ account: 'pro', routes: { 'GET /rest/v1/wines': () => (broken ? DOWN : undefined) } }, async (page) => {
    const cellar = await shownCellar(page)
    await reopenLater(page)
    broken = true
    await page.context().setOffline(false)
    await page.locator('.cellar-load-error').filter({ hasText: UNREACHABLE_CELLAR }).waitFor({ timeout: 40_000 })
    assert.deepEqual(await shownCellar(page), cellar)
    broken = false
    await page.locator('.cellar-load-error').getByRole('button', { name: 'Try again' }).click()
    await page.locator('.cellar-load-error').waitFor({ state: 'detached' })
  })
  // In Chromium, and as in an iPhone's web view, which doesn't keep the place by itself.
  for (const anchors of [true, false]) await withApp({ account: 'pro' }, async (page) => {
    if (!anchors) {
      await page.addInitScript(() => {
        const supports = CSS.supports.bind(CSS)
        CSS.supports = (...asked) => asked[0] !== 'overflow-anchor' && supports(...asked)
        document.addEventListener('DOMContentLoaded', () => document.head.append(Object.assign(document.createElement('style'), { textContent: '* { overflow-anchor: none !important }' })))
      })
    }
    await reopenLater(page)
    const target = page.locator('.wine-list .wine-name').nth(12)
    await target.scrollIntoViewIfNeeded()
    const before = (await target.boundingBox()).y
    await page.context().setOffline(false)
    await page.locator('.cellar-load-error').waitFor({ state: 'detached', timeout: 60_000 })
    await later(1500)
    assert.ok(Math.abs((await target.boundingBox()).y - before) < 2, `the list moved ${(await target.boundingBox()).y - before}px`)
  })
  // "Try again" brings the account back at once, without waiting for the next look.
  let down = false
  const fail = () => (down ? { status: 503, body: {} } : undefined)
  await withApp({ account: 'free', routes: { [SETTINGS]: fail, [TOKEN]: fail } }, async (page) => {
    await reopenLater(page, () => { down = true })
    await later(20_000)
    down = false
    const start = Date.now()
    await page.locator('.cellar-load-error').getByRole('button', { name: /Try/ }).click()
    await page.locator('.cellar-load-error').waitFor({ state: 'detached', timeout: 20_000 })
    assert.ok(Date.now() - start < 12_000, `${Date.now() - start}ms`)
  })
}
