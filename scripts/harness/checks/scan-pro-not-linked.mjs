import assert from 'node:assert/strict'
import { assertClearOfTabBar } from '../index.mjs'
import { assertNeverFree, later, looks, missedMember, scanCard, scanMenuPhoto, startMissed } from '../check-helpers.mjs'

export const name = "scan: a member the server missed is told Pro isn't linked yet, in menu and shelf mode, with no paywall and nothing clipped; Try again links first (#564 gap 2, #603)"

const REFUSED = { status: 403, body: { error: "You've used your free AI scans. Decanti Pro includes 30 menu and shelf scans a month.", code: 'pro_required', remaining: 0 } }
const WORDS = "Pro isn't linked yet\nAI scans start once your account has it. Tap Try again, or see More > Subscription."
const WINES = { wines: [{ name: 'Plain Creek Pinot Noir', vintage: '2021', price: '$48' }], remaining: 29 }

/** Anything in the card that is cut off, too small to tap, or outside the card or the screen. */
const faults = (card) => card.evaluate((element) => {
  const wrong = []
  const box = element.getBoundingClientRect()
  if (box.left < 0 || box.right > innerWidth || document.documentElement.scrollWidth > innerWidth) wrong.push('wider than the screen')
  for (const part of element.querySelectorAll('p, button')) {
    const its = part.getBoundingClientRect()
    if (its.left < box.left || its.right > box.right || its.top < box.top || its.bottom > box.bottom) wrong.push(`outside the card: ${part.textContent}`)
    // Measured from the letters: a button's invisible tap area counts as overflow.
    const words = document.createRange()
    words.selectNodeContents(part)
    const letters = words.getBoundingClientRect()
    if (letters.left < its.left - 1 || letters.right > its.right + 1 || letters.top < its.top - 1 || letters.bottom > its.bottom + 1) wrong.push(`cut off: ${part.textContent}`)
    if (part.tagName === 'BUTTON' && its.height < 44) wrong.push(`${its.height}px to tap: ${part.textContent}`)
  }
  return wrong
})

export const check = async () => {
  const all = [...looks, ...['red', 'white'].map((theme) => ({ size: '430x932', theme, textScale: 150 }))]
  const shown = all.flatMap((look) => ['menu', 'shelf'].map((mode) => ({ look, mode })))
  const open = async () => {
    for (let next; (next = shown.shift()); ) {
      const { look, mode } = next
      const where = `${mode}, ${Object.values(look).join(' ')}`
      let answer = REFUSED
      let asked = 0
      const extraRoutes = { 'POST /functions/v1/scan-menu': () => (asked++, answer) }
      await missedMember({ ...look, tabBar: 'ios', extraRoutes }, async (page, store, server) => {
        await startMissed(page, store)
        await scanMenuPhoto(page, mode)
        const card = scanCard(page)
        await card.waitFor()
        await later(500)
        assert.equal(await card.locator('p').allInnerTexts().then((lines) => lines.join('\n')), WORDS, where)
        assert.deepEqual(await card.getByRole('button').allInnerTexts(), mode === 'menu' ? ['Use basic scan', 'Try again'] : ['Try again'], where)
        assert.doesNotMatch(await page.locator('.menu-scan').innerText(), /free (AI )?scan|upgrade|Pro includes/i, where)
        assert.deepEqual(await faults(card), [], where)
        for (const button of await card.getByRole('button').all()) await assertClearOfTabBar(button)
        // The Pro sheet closes itself for a member, so one that opened shows only here.
        await assertNeverFree(page)
        // The same photo again: refused again, then the server has the purchase.
        // Try again links first, and nothing is sent until the store and the server have answered.
        await card.getByRole('button', { name: 'Try again' }).click()
        await store.asked(2)
        await later(500)
        assert.equal(asked, 1, `${where}: linked first`)
        assert.equal(await page.locator('.scan-pour-message').innerText(), 'Linking…', where)
        store.answer(2, 'unconfirmed')
        while (asked < 2) await later(50)
        await card.waitFor()
        assert.match(await card.innerText(), /Pro isn't linked yet/, where)
        if (mode === 'menu' && look.textScale === 100) {
          await card.getByRole('button', { name: 'Use basic scan' }).click()
          await page.locator('.menu-result').first().waitFor({ timeout: 60_000 })
          assert.match(await page.locator('.menu-results').innerText(), /Cabernet Sauvignon/i, `${where}: the photo was kept`)
          assert.equal(asked, 2, `${where}: read on this phone`)
          // Not "once you're connected": the connection is fine.
          assert.equal(await page.locator('.menu-scan-note').innerText(), 'Basic scan, read on this phone.', where)
        } else {
          answer = { status: 200, body: WINES }
          server.set({ is_pro: true })
          await card.getByRole('button', { name: 'Try again' }).click()
          await store.asked(3)
          store.answer(3, 'confirmed')
          await page.locator('.menu-result').first().waitFor()
          assert.equal(asked, 3, where)
        }
        await assertNeverFree(page)
        assert.deepEqual(await page.evaluate(() => window.harnessStoreCalls ?? []), [], `${where}: a purchase or restore`)
      })
    }
  }
  await Promise.all([open(), open(), open(), open()])

  // Tried again without signal: once back online, Try again still links before it scans.
  for (const mode of ['menu', 'shelf']) {
    let sent = 0
    let answer = REFUSED
    await missedMember({ extraRoutes: { 'POST /functions/v1/scan-menu': () => (sent++, answer) } }, async (page, store, server) => {
      await startMissed(page, store)
      await scanMenuPhoto(page, mode)
      await scanCard(page).getByText("Pro isn't linked yet").waitFor()
      const again = scanCard(page).getByRole('button', { name: 'Try again' })
      await page.context().setOffline(true)
      for (let tries = 0; tries < 2; tries++) {
        await again.click()
        await scanCard(page).getByText("You're offline").waitFor()
      }
      await page.context().setOffline(false)
      await later(1000)
      await again.click()
      await store.asked(2)
      await later(500)
      assert.equal(sent, 1, `${mode}: linked first`)
      answer = { status: 200, body: WINES }
      server.set({ is_pro: true })
      store.answer(2, 'confirmed')
      // Linked: the words are the scan's own again, or it is already done.
      await page.locator('.scan-pour-message').getByText('Linking…').waitFor({ state: 'detached' })
      await page.locator('.menu-result').first().waitFor()
      assert.equal(sent, 2, mode)
    })
  }

  // No live subscription after all: the free plan's card, still with no paywall opening by itself.
  await missedMember({ extraRoutes: { 'POST /functions/v1/scan-menu': () => REFUSED } }, async (page, store) => {
    await startMissed(page, store)
    await scanMenuPhoto(page, 'menu')
    await scanCard(page).getByRole('button', { name: 'Try again' }).click()
    await store.asked(2)
    store.answer(2, 'inactive')
    await scanCard(page).getByText('No free AI scans left').waitFor()
    await later(500)
    assert.equal(await page.locator('.pro-paywall').count(), 0)
  })
}
