import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { assertClearOfTabBar } from '../index.mjs'
import { NAME_21, assertNeverFree, comeBack, expectWaitingForPro, fullCellar, isPro, later, looks, missedMember, outbox, startMissed, text, typeWine, saveWine, unsentGone } from '../check-helpers.mjs'

export const name = 'pro: a member the server missed can link again in More > Subscription, by tap or by coming back, and is never bought or restored for (#603, criteria 1 to 6 and 10)'

const LINE = "Your account doesn't have Pro yet. AI scans and adding more than 20 wines wait for it."
const FAILED = 'Still not linked. Try again later, or email support.'

const more = async (page) => {
  await page.locator('.tabs-dock button, [aria-label="Tab bar"] button').filter({ hasText: 'More' }).first().evaluate((button) => button.click())
  await page.getByRole('button', { name: /^Manage subscription/ }).first().click()
  const card = page.locator('#subscription')
  await card.waitFor()
  await later(500)
  return card
}
// The harness's clock can't be set, only wrapped.
const aMinuteLater = (page) => page.evaluate(() => {
  const before = window.Date
  const now = () => before.now() + 61_000
  window.Date = new Proxy(before, { get: (target, key) => (key === 'now' ? now : Reflect.get(target, key)) })
})
const linkButton = (card) => card.getByRole('button', { name: 'Try linking again' })
const noStoreCalls = async (page) => assert.deepEqual(await page.evaluate(() => window.harnessStoreCalls ?? []), [], 'a purchase or restore was made')

/** Anything on the page wider than the screen, cut off or too small to tap. */
const faults = (card) => card.evaluate((element) => {
  const wrong = []
  if (document.documentElement.scrollWidth > innerWidth) wrong.push('wider than the screen')
  for (const part of element.querySelectorAll('.sub-status p, .sub-link-pro *')) {
    if (!part.textContent) continue
    const its = part.getBoundingClientRect()
    if (its.left < 0 || its.right > innerWidth || part.scrollWidth > part.clientWidth + 1) wrong.push(`cut off: ${part.textContent}`)
    if (part.matches('button, a') && its.height < 44) wrong.push(`${its.height}px to tap: ${part.textContent}`)
  }
  return wrong
})

export const check = async () => {
  const all = [...looks, ...['red', 'white'].map((theme) => ({ size: '430x932', theme, textScale: 150 }))]
  await Promise.all(all.map(async (look, at) => {
    const where = Object.values(look).join(' ')
    const cap = fullCellar()
    await missedMember({ ...look, tabBar: 'ios', extraRoutes: cap.routes }, async (page, store, server) => {
      const picture = async (state) => {
        if (!process.env.HARNESS_PICTURES) return
        mkdirSync(process.env.HARNESS_PICTURES, { recursive: true })
        await page.screenshot({ path: `${process.env.HARNESS_PICTURES}/${where.replaceAll(' ', '-')}-${state}.png` })
      }
      await startMissed(page, store)
      const card = await more(page)
      assert.equal(await card.locator('.sub-status-detail').innerText(), LINE, where)
      assert.doesNotMatch(await card.innerText(), /Billed through|Thanks for supporting|Restore purchases/, where)
      assert.equal(await card.getByRole('link', { name: 'Email support' }).getAttribute('href'), 'mailto:info@decantiwine.com', where)
      assert.deepEqual(await faults(card), [], where)
      await picture('unlinked')
      // Offline, a tap says so and asks nothing.
      await page.context().setOffline(true)
      await linkButton(card).click()
      await page.getByText('Connect to the internet to do this.').first().waitFor()
      await page.context().setOffline(false)
      await later(1000)
      let asked = 1
      // While it runs, then each way it can fail.
      for (const answer of ['unconfirmed', 'unknown']) {
        await linkButton(card).click()
        await store.asked(++asked)
        assert.equal(await card.getByRole('button', { name: 'Linking…' }).isDisabled(), true, where)
        await picture('linking')
        store.answer(asked, answer)
        await card.getByText(FAILED, { exact: true }).waitFor()
        assert.equal(await linkButton(card).isEnabled(), true, `${where} ${answer}`)
        await isPro(page)
      }
      assert.deepEqual(await faults(card), [], `${where}: failed`)
      for (const part of [linkButton(card), card.getByRole('link', { name: 'Email support' })]) {
        await part.scrollIntoViewIfNeeded()
        await assertClearOfTabBar(part)
      }
      await picture('failed')
      if (at === 0) {
        // No answer at all: it gives up after 12 seconds, and not before.
        await linkButton(card).click()
        await store.asked(++asked)
        await later(10_500)
        assert.equal(await card.getByRole('button', { name: 'Linking…' }).count(), 1, 'still waiting')
        await card.getByText(FAILED, { exact: true }).waitFor({ timeout: 4000 })
        await isPro(page)
      }
      await assertNeverFree(page)
      // The server has it now: the usual card, without a restart, and the waiting wine goes.
      await page.context().setOffline(true)
      await typeWine(page, NAME_21)
      await saveWine(page)
      await page.context().setOffline(false)
      await expectWaitingForPro(page, 1)
      const again = await more(page)
      cap.full = false
      server.set({ is_pro: true })
      await linkButton(again).click()
      await store.asked(++asked)
      store.answer(asked, 'confirmed')
      await again.getByText(/^Billed through /).waitFor()
      assert.doesNotMatch(await again.innerText(), /Try linking again|Email support|Still not linked/, where)
      await picture('linked')
      await page.locator('.tabs-dock button').filter({ hasText: 'Cellar' }).first().evaluate((button) => button.click())
      await unsentGone(page)
      assert.deepEqual(await outbox(page), [], where)
      assert.equal(cap.arrived.filter((wine) => wine === NAME_21).length, 1, where)
      await noStoreCalls(page)
      await assertNeverFree(page)
    })
  }))

  // The store says there is no live subscription: free, with Restore purchases.
  await missedMember({ phone: 'ios' }, async (page, store) => {
    await startMissed(page, store)
    const card = await more(page)
    await linkButton(card).click()
    await store.asked(2)
    store.answer(2, 'inactive')
    await card.getByRole('button', { name: 'Restore purchases' }).waitFor()
    assert.match(await card.innerText(), /Free plan/)
    assert.doesNotMatch(await text(page), /Try linking again/)
    await noStoreCalls(page)
  })

  // Coming back asks without a tap, at most once a minute.
  await missedMember({}, async (page, store, server) => {
    let asks = 0
    page.on('console', (message) => message.text() === 'store asked' && asks++)
    await page.addInitScript(() => {
      const ask = window.harnessReconcile
      window.harnessReconcile = () => (console.log('store asked'), ask())
    })
    await startMissed(page, store)
    const card = await more(page)
    assert.equal(asks, 1)
    await comeBack(page)
    await store.asked(2)
    store.answer(2, 'unconfirmed')
    await later(500)
    assert.equal(await card.getByText(FAILED).count(), 0, 'nothing is said about a check nobody asked for')
    await comeBack(page)
    await later(1000)
    assert.equal(asks, 2, 'again within the minute')
    await aMinuteLater(page)
    server.set({ is_pro: true })
    await comeBack(page)
    await store.asked(3)
    store.answer(3, 'confirmed')
    await card.getByText(/^Billed through /).waitFor()
    // Linked: coming back asks nothing more.
    await aMinuteLater(page)
    await comeBack(page)
    await later(1000)
    assert.equal(asks, 3)
    await noStoreCalls(page)
  })
}
