import assert from 'node:assert/strict'
import { SECOND_USER_ID, USER_ID, createBackend } from '../backend.mjs'
import { BUSY, OFFLINE_CELLAR, SIGN_UP, fillEmail, isPro, later, openEditProfile, outbox, relaunch, savedUser, signOut, submit, switchToSecondPerson, tab, tap, text, withApp } from '../check-helpers.mjs'

export const name = "a finished deletion clears the deleted account's data only: whoever signed in meanwhile, or signed out earlier, keeps theirs, and a failed one clears nothing (#768)"

/** Signed out here earlier, with changes that were never sent. */
const EARLIER = '33333333-3333-4333-8333-333333333333'
const DONE = { status: 200, body: { ok: true, appleAccess: 'removed' } }
const OWNERLESS = {
  'decanti.wines.v1': '[]', 'wine-rank.pro.v1': 'active', 'decanti.custom-tasting-tags': '["smoky"]', 'decanti.monthly-challenge-join.v1': '1',
  'decanti.badge-catchup-testing.v1': '0', 'cellar-rank.ranking-preference': 'value', 'decanti.ranking-prompt-snoozed.guest': '1',
}
const DEVICE = { 'decanti.shop-age-ok.v1': 'yes', 'decanti.store-review-asked': '1', 'decanti.guest-nudge-dismissed-at': '3', 'decanti.device-id': 'this-phone' }
const change = (id, name) => ({ op: 'upsert', queuedAt: 1, pref: 'enjoyment', wine: { id, name, winery: 'House', vintage: 2019, type: 'red', varietal: '', region: 'Napa, United States', price: null, rating: 8, ratingEnjoyment: 8, notes: '', purchasedAt: '', taste: {}, photos: [], status: 'tried', addedAt: 1 } })
const THEIRS = change('44444444-4444-4444-8444-444444444444', 'Unsent wine')

/** What the phone holds, but the session, and the push note that signing out drops. */
const stored = (page) => page.evaluate(() => Object.fromEntries(Object.entries(localStorage).filter(([key]) => !key.endsWith('-auth-token') && !key.startsWith('decanti.push-')).sort()))
const without = (entries, keys) => Object.fromEntries(Object.entries(entries).filter(([key]) => !keys.includes(key)))
/** What `before` should become once only the first account's data is gone. */
const withoutDeleted = (before) => {
  const after = Object.fromEntries(Object.entries(before).filter(([key]) => !key.endsWith(USER_ID)))
  for (const key of ['decanti.ai-scan-consent.v1', 'decanti.progress-generation.v1']) {
    const { [USER_ID]: _gone, ...others } = JSON.parse(after[key])
    after[key] = JSON.stringify(others)
  }
  for (const [key, value] of Object.entries(after)) assert.ok(!value.includes(USER_ID), `${key} is not the deleted account's`)
  return after
}

/**
 * A free account whose deletion waits for `land(answer)`, on a phone where someone else signed out before. The second
 * person is Pro, and with `server.busy` the server takes none of their changes; `server.sent` names the ones it took.
 */
async function deleting(run) {
  const answer = Promise.withResolvers()
  let asked = 0
  const server = { busy: true, sent: [] }
  const second = createBackend({ account: 'pro', userId: SECOND_USER_ID }).session()
  const whose = ({ headers }) => JSON.parse(Buffer.from(headers.authorization.split('.')[1], 'base64url')).sub
  await withApp({
    account: 'free', emailAccount: 'pro',
    routes: {
      // "Try it first" opens the second person's cellar as a guest's.
      [SIGN_UP]: () => ({ status: 200, body: { ...second, user: { ...second.user, email: '', is_anonymous: true, app_metadata: {} } } }),
      'POST /functions/v1/delete-account': () => (asked++, answer.promise),
      'POST /rest/v1/wines': (request) => {
        if (whose(request) === USER_ID) return undefined
        if (server.busy) return BUSY
        server.sent.push(...[request.body].flat().map((row) => `${row.user_id} ${row.name}`))
        return undefined
      },
    },
  }, async (page) => {
    await page.evaluate(([entries, second, earlier, own, unsent]) => {
      const set = (key, value) => localStorage.setItem(key, typeof value === 'string' ? value : JSON.stringify(value))
      const merge = (key, value) => set(key, { ...JSON.parse(localStorage.getItem(key) ?? '{}'), ...value })
      for (const [key, value] of Object.entries(entries)) set(key, value)
      for (const id of [own, earlier]) {
        for (const key of ['taste-quiz-skipped.v1', 'user-guide.v1', 'cellar-example.dismissed', 'ranking-prompt-snoozed', 'name-prompt', 'level-seen']) set(`decanti.${key}.${id}`, '1')
        set(`decanti.held-back-wines.v1.${id}`, [unsent.wine])
      }
      set(`decanti.cellar-outbox.v1.${earlier}`, [unsent])
      set(`decanti.cellar-cache.v1.${earlier}`, [unsent.wine])
      const choice = { allowed: true, version: JSON.parse(localStorage.getItem('decanti.ai-scan-consent.v1'))[own].version, at: 5 }
      merge('decanti.ai-scan-consent.v1', { [second]: choice, [earlier]: choice })
      merge('decanti.progress-generation.v1', { [own]: 0, [earlier]: 2 })
      set(`decanti.taste-quiz-skipped.v1.${second}`, '1')
    }, [{ ...OWNERLESS, ...DEVICE }, SECOND_USER_ID, EARLIER, USER_ID, THEIRS])
    // The app reads the AI scan choices once, when it opens.
    await page.reload()
    await page.locator('.wine-list .wine-name').first().waitFor()
    await openEditProfile(page)
    await page.locator('.content').getByRole('button', { name: 'Delete account' }).click()
    await page.getByLabel('Type DELETE to confirm').fill('DELETE')
    await page.locator('.account-delete-form').getByRole('button', { name: 'Delete account' }).click()
    for (let i = 0; i < 50 && !asked; i++) await later(100)
    assert.equal(asked, 1)
    const land = async (given) => {
      const heard = page.waitForEvent(given ? 'response' : 'requestfailed', (event) => event.url().endsWith('/delete-account'))
      answer.resolve(given)
      await heard
      await later(1000)
    }
    await run(page, land, server)
  })
}
/** The second person's cellar is on screen, with a change the server won't take and a reminder waiting. */
async function useAsSecond(page) {
  await page.locator('.tabs-dock').waitFor()
  await tab(page, 'Cellar')
  await page.locator('.wine-list .wine-name').first().waitFor()
  await page.evaluate(([id, unsent]) => {
    localStorage.setItem(`decanti.cellar-outbox.v1.${id}`, JSON.stringify([unsent]))
    localStorage.setItem('decanti.how-was-it.v1', JSON.stringify([JSON.parse(localStorage.getItem(`decanti.cellar-cache.v1.${id}`)).find((wine) => wine.status === 'wishlist')?.id ?? 'w']))
  }, [SECOND_USER_ID, THEIRS])
  await later(1500)
}
/** Nothing is said to whoever is using the app. */
const watchMessages = (page) => page.evaluate(() => {
  window.said = []
  new MutationObserver(() => {
    for (const shown of document.querySelectorAll('.toast, [role="dialog"], [role="alertdialog"], .auth-notice')) window.said.push(shown.innerText)
  }).observe(document.body, { childList: true, subtree: true })
})
const assertQuiet = async (page) => assert.deepEqual(await page.evaluate(() => window.said), [])

const stillOpen = () => deleting(async (page, land, server) => {
  await switchToSecondPerson(page)
  await useAsSecond(page)
  const before = await stored(page)
  assert.equal(JSON.parse(before['decanti.pro-plan.v1']).accountId, SECOND_USER_ID)
  assert.equal(JSON.parse(before['decanti.ai-scan-consent.v1'])[SECOND_USER_ID].allowed, true)
  for (const key of ['decanti.how-was-it.v1', ...Object.keys({ ...OWNERLESS, ...DEVICE })]) assert.ok(key in before, key)
  await watchMessages(page)
  await land(DONE)
  assert.deepEqual(await stored(page), withoutDeleted(before))
  assert.equal(await savedUser(page), SECOND_USER_ID)
  await assertQuiet(page)
  // After a restart too, without a connection, and then the change is sent.
  await page.context().setOffline(true)
  await relaunch(page, OFFLINE_CELLAR)
  await isPro(page)
  assert.deepEqual(await outbox(page, SECOND_USER_ID), ['upsert Unsent wine'])
  server.busy = false
  await page.context().setOffline(false)
  await page.reload()
  for (let i = 0; i < 100 && (await outbox(page, SECOND_USER_ID)).length > 0; i++) await later(100)
  assert.deepEqual([await outbox(page, SECOND_USER_ID), server.sent], [[], [`${SECOND_USER_ID} Unsent wine`]])
})

const signInAsSecond = async (page) => {
  await page.locator('.auth-choices').waitFor()
  await fillEmail(page)
  await submit(page)
  await page.locator('.tabs-dock').waitFor({ timeout: 15_000 })
}
const aGuest = () => deleting(async (page, land) => {
  await signOut(page)
  await page.locator('.auth-choices').waitFor()
  await tap(page, 'Try it first, no account needed')
  await useAsSecond(page)
  const before = await stored(page)
  await watchMessages(page)
  await land(DONE)
  assert.deepEqual(await stored(page), withoutDeleted(before))
  assert.equal(await savedUser(page), SECOND_USER_ID)
  await assertQuiet(page)
})
const inAndOut = () => deleting(async (page, land, server) => {
  await signOut(page)
  await signInAsSecond(page)
  await useAsSecond(page)
  await signOut(page)
  await page.getByRole('alertdialog').getByRole('button', { name: 'Sign out' }).click()
  await page.locator('.auth-choices').waitFor()
  await later(1000)
  const before = await stored(page)
  assert.equal(JSON.parse(before['decanti.pro-plan.v1']).accountId, SECOND_USER_ID)
  await land(DONE)
  assert.deepEqual(await stored(page), withoutDeleted(before))
  server.busy = false
  await signInAsSecond(page)
  for (let i = 0; i < 100 && server.sent.length === 0; i++) await later(100)
  assert.deepEqual(server.sent, [`${SECOND_USER_ID} Unsent wine`])
  await isPro(page)
})

const nobodyElse = () => deleting(async (page, land) => {
  await page.evaluate(() => localStorage.setItem('decanti.how-was-it.v1', '["w"]'))
  const before = await stored(page)
  await land(DONE)
  await page.locator('.auth-choices').waitFor()
  await later(500)
  const after = await stored(page)
  const gone = ['decanti.how-was-it.v1', ...Object.keys(OWNERLESS), 'decanti.ranking-preference', 'decanti.ranking-preference-setup-done']
  assert.deepEqual(without(after, gone), without(withoutDeleted(before), gone))
  assert.deepEqual(Object.keys(after).filter((key) => gone.includes(key)), [])
  assert.deepEqual(await outbox(page, EARLIER), ['upsert Unsent wine'])
  assert.equal(await savedUser(page), null)
})

const failed = (answer, someoneElse) => () => deleting(async (page, land) => {
  if (someoneElse) {
    await switchToSecondPerson(page)
    await useAsSecond(page)
  } else await page.evaluate(() => localStorage.setItem('decanti.how-was-it.v1', '["w"]'))
  const before = await stored(page)
  await watchMessages(page)
  await land(answer)
  assert.deepEqual(await stored(page), before)
  await assertQuiet(page)
  if (someoneElse) assert.doesNotMatch(await text(page), /delete your account|account was deleted/i)
  else await page.locator('.account-delete > .form-error').waitFor()
})

export const check = async () => {
  const cases = {
    'someone else is open': stillOpen,
    'a guest is open': aGuest,
    'someone else came and went': inAndOut,
    'nobody else': nobodyElse,
    'refused, someone else open': failed({ status: 500, body: { error: 'Could not delete the account.' } }, true),
    'refused, nobody else': failed({ status: 500, body: { error: 'Could not delete the account.' } }, false),
    'no answer, someone else open': failed(null, true),
    'no answer, nobody else': failed(null, false),
  }
  const results = await Promise.allSettled(Object.values(cases).map((run) => run()))
  const wrong = results.flatMap(({ reason }, n) => (reason ? [`${Object.keys(cases)[n]}: ${reason.message}`] : []))
  assert.equal(wrong.length, 0, wrong.join('\n'))
}
