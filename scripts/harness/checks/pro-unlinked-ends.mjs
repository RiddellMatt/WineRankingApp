import assert from 'node:assert/strict'
import { openPaywall } from '../index.mjs'
import { CELLAR_FULL, NAME_21, holdStoreChecks, isPro, later, missedMember, planServer, saveWine, scanCard, scanMenuPhoto, startMissed, tab, tap, typeWine, unsentLine, withApp, withSilentStore } from '../check-helpers.mjs'

export const name = "pro: what says a purchase isn't linked goes once it is and not before, whatever answers late, and someone with Pro from invites can link one too (#603)"

const LINE = "Your account doesn't have Pro yet. AI scans and adding more than 20 wines wait for it."
const NOTE = "Pro is restored on this phone. We couldn't link it to your account yet. See More > Subscription."
const REFUSED = { status: 403, body: { error: 'No free scans left.', code: 'pro_required', remaining: 0 } }

const more = async (page) => {
  await tab(page, 'More')
  await page.locator('.settings-pro-card').waitFor()
  return page.locator('.settings-pro-card-detail').innerText()
}
const subscription = async (page) => {
  await more(page)
  await page.getByRole('button', { name: /^Manage subscription/ }).first().click()
  const card = page.locator('#subscription')
  await card.waitFor()
  return card
}
const line = (card) => card.locator('.sub-status-detail').innerText()
const link = (card) => card.getByRole('button', { name: 'Try linking again' })
/** An answer that waits: `sent` settles when it is asked for, `answer(it)` gives it. */
const slow = () => {
  const [sent, reply] = [Promise.withResolvers(), Promise.withResolvers()]
  return { sent: sent.promise, answer: reply.resolve, route: () => (sent.resolve(), reply.promise) }
}

export const check = async () => {
  // Restored on this page, not linked, then linked: the note goes, and so does the menu's line.
  const free = planServer('free')
  await withApp({ account: 'free', store: true, phone: 'ios', routes: free.routes }, async (page) => {
    const store = await holdStoreChecks(page)
    let card = await subscription(page)
    await card.getByRole('button', { name: 'Restore purchases' }).click()
    await page.locator('.account-flash').getByText(NOTE, { exact: true }).waitFor()
    assert.equal(await line(card), LINE)
    // Not linked this time either: the note still holds.
    await link(card).click()
    await store.asked(1)
    store.answer(1, 'unconfirmed')
    await card.getByText('Still not linked. Try again later, or email support.').waitFor()
    assert.equal(await page.getByText(NOTE, { exact: true }).count(), 1)
    free.set({ is_pro: true })
    await link(card).click()
    await store.asked(2)
    store.answer(2, 'confirmed')
    await card.getByText(/^Billed through /).waitFor()
    assert.equal(await page.getByText(NOTE, { exact: true }).count(), 0, 'the note stayed')
  })

  // The top of More doesn't call the plan active until it is.
  await missedMember({}, async (page, store, server) => {
    await startMissed(page, store)
    assert.equal(await more(page), "Pro isn't linked yet")
    const card = await subscription(page)
    server.set({ is_pro: true })
    await link(card).click()
    await store.asked(2)
    store.answer(2, 'confirmed')
    await card.getByText(/^Billed through /).waitFor()
    await tab(page, 'Cellar')
    assert.equal(await more(page), 'Active. Manage your plan')
  })

  // A wine or a scan sent before the link, refused after it.
  for (const what of ['queued wine', 'typed wine', 'scan']) {
    const first = slow()
    let tries = 0
    const answer = () => (tries++ === 0 ? first.route() : undefined)
    const extraRoutes = what === 'scan' ? { 'POST /functions/v1/scan-menu': answer } : { 'POST /rest/v1/wines': answer }
    await missedMember({ extraRoutes }, async (page, store, server) => {
      await startMissed(page, store)
      if (what === 'scan') await scanMenuPhoto(page, 'menu')
      else {
        if (what === 'queued wine') await page.context().setOffline(true)
        await typeWine(page, NAME_21)
        if (what === 'queued wine') {
          await saveWine(page)
          await page.context().setOffline(false)
        } else await page.locator('.wine-form-submit').click()
      }
      await first.sent
      server.set({ is_pro: true })
      // Coming back links it meanwhile.
      await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
      await store.asked(2)
      store.answer(2, 'confirmed')
      await later(1500)
      first.answer(what === 'scan' ? REFUSED : CELLAR_FULL)
      if (what === 'scan') await scanCard(page).waitFor()
      if (what === 'typed wine') {
        await page.locator('.wine-form-modal').waitFor({ state: 'detached' })
        const reveal = page.locator('.rank-reveal-panel')
        if (await reveal.waitFor({ timeout: 1500 }).then(() => true, () => false)) await reveal.getByRole('button').last().click()
        await tab(page, 'Cellar')
        // Linked by now, so nothing waits for it (#586).
        assert.doesNotMatch(await page.evaluate(() => window.said.join('\n')), /once Pro is linked/)
        assert.equal(await unsentLine(page).count(), 0)
      }
      await later(1500)
      assert.match(await line(await subscription(page)), /^Billed through /, what)
      if (what !== 'scan') assert.equal(tries, 2, `${what}: went again, once`)
    })
  }

  // The launch's check answers "no subscription" only after a restore that didn't link.
  await withSilentStore('free', {}, async (page, store) => {
    await page.reload()
    await store.asked(1)
    await openPaywall(page)
    await tap(page, 'Restore purchases')
    await page.locator('.toast').getByText(NOTE, { exact: true }).waitFor()
    await isPro(page)
    store.answer(1, 'inactive')
    await later(2000)
    await isPro(page)
    const card = await subscription(page)
    assert.equal(await line(card), LINE)
    // Asked again, the store's "no" counts.
    await link(card).click()
    await store.asked(2)
    store.answer(2, 'inactive')
    await card.getByText('Free plan').waitFor()
    assert.equal(await link(card).count(), 0)
  })

  // Pro from invites, and a purchase that isn't linked: they do have Pro, and can link it.
  const invited = planServer('free')
  invited.set({ pro_until: '2099-01-15T12:00:00Z' })
  await withApp({ account: 'free', store: true, phone: 'ios', routes: invited.routes }, async (page) => {
    const store = await holdStoreChecks(page)
    await isPro(page)
    const card = await subscription(page)
    const invites = 'Pro from invites through January 15, 2099.'
    assert.equal(await line(card), invites)
    assert.equal(await link(card).count(), 0, 'nothing to link yet')
    await card.getByRole('button', { name: 'Restore purchases' }).click()
    await link(card).waitFor()
    assert.equal(await line(card), invites)
    assert.equal(await card.getByRole('link', { name: 'Email support' }).count(), 1)
    await tab(page, 'Cellar')
    assert.equal(await more(page), 'Active. Manage your plan')
    await subscription(page)
    invited.set({ is_pro: true })
    await link(card).click()
    await store.asked(1)
    store.answer(1, 'confirmed')
    await card.getByText(/^Billed through /).waitFor()
    assert.equal(await link(card).count(), 0)
  })
  // And after a restart, once the launch has asked the store.
  await missedMember({ phone: 'ios' }, async (page, store, server) => {
    server.set({ pro_until: '2099-01-15T12:00:00Z' })
    await page.reload()
    await store.asked(1)
    store.answer(1, 'unconfirmed')
    await later(1500)
    const card = await subscription(page)
    assert.match(await line(card), /^Pro from invites through /)
    // No subscription after all: Pro from invites as ever, with plans and Restore.
    await link(card).click()
    await store.asked(2)
    store.answer(2, 'inactive')
    await card.getByRole('button', { name: 'Restore purchases' }).waitFor()
    assert.match(await line(card), /^Pro from invites through /)
    assert.equal(await link(card).count(), 0)
    await isPro(page)
  })
}
