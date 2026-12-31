import assert from 'node:assert/strict'
import { DOWN, assertConfirmed, goOnline, isPro, later, missedMember, savedPlan, signIn, signOut } from '../check-helpers.mjs'

export const name = 'plan: the server confirming a started-over load\'s store check outranks a "free" it gave before, not one it gives after (#908)'

const PAID = { is_pro: true }
/** On any tab: after signing in again the app may not open on the cellar. */
const isFree = (page) => page.getByRole('button', { name: 'Stats (Pro feature)' }).waitFor({ timeout: 8000 })

/** The connection comes back while the store is asked: the load starts over, reads "free" and asks again. */
async function startOver(page, store, loads = 2) {
  await page.reload()
  await store.asked(1)
  for (let n = 2; n <= loads; n++) {
    await goOnline(page)
    await store.asked(n)
  }
}

/** Each ends as Pro or free. `store.answer(1, 'confirmed')` is the check of the load that was started over. */
const cases = {
  'the new load then fails': [true, async (page, store, server) => {
    await startOver(page, store)
    server.set(PAID)
    store.answer(1, 'confirmed')
    await isPro(page)
    await later(1000)
    server.down = DOWN
    store.answer(2, 'unknown')
  }],
  'three loads, the first confirmed': [true, async (page, store, server) => {
    await startOver(page, store, 3)
    server.set(PAID)
    store.answer(1, 'confirmed')
    await later(1000)
    server.down = DOWN
    store.answer(2, 'unknown')
    store.answer(3, 'unknown')
  }],
  'three loads, the second confirmed': [true, async (page, store, server) => {
    await startOver(page, store, 3)
    server.set(PAID)
    store.answer(2, 'confirmed')
    await later(1000)
    server.down = DOWN
    store.answer(3, 'unknown')
    store.answer(1, 'unknown')
  }],
  // The new load's "free" was used already, so the server is asked again.
  'the confirmation comes last': [true, async (page, store, server) => {
    await startOver(page, store)
    store.answer(2, 'unknown')
    await isFree(page)
    await later(1000)
    server.set(PAID)
    store.answer(1, 'confirmed')
  }],
  'it comes last and the server cannot be asked again': [false, async (page, store, server) => {
    await startOver(page, store)
    store.answer(2, 'unknown')
    await isFree(page)
    await later(1000)
    server.down = DOWN
    store.answer(1, 'confirmed')
  }],
  'the server says free after it': [false, async (page, store, server) => {
    await startOver(page, store)
    server.set(PAID)
    store.answer(1, 'confirmed')
    await later(1000)
    server.set({ is_pro: false })
    store.answer(2, 'unknown')
  }],
  'the newer store check says no after it': [false, async (page, store, server) => {
    await startOver(page, store)
    store.answer(1, 'confirmed')
    await later(1000)
    server.down = DOWN
    store.answer(2, 'inactive')
  }],
  'no store check can be answered': [false, async (page, store, server) => {
    await startOver(page, store)
    server.down = DOWN
    store.answer(1, 'unknown')
    await later(1000)
    store.answer(2, 'unknown')
  }],
  'signed out and in again before it comes': [false, async (page, store, server) => {
    await startOver(page, store)
    await signOut(page)
    await page.locator('.auth-choices').waitFor()
    await signIn(page)
    await store.asked(3)
    server.down = DOWN
    store.answer(1, 'confirmed')
    store.answer(2, 'confirmed')
    await later(1000)
    store.answer(3, 'unknown')
  }],
}

export const check = async () => {
  const waiting = Object.entries(cases)
  // Three pages at a time, so a busy machine keeps up.
  await Promise.all(Array.from({ length: 3 }, async () => {
    for (let next = waiting.shift(); next; next = waiting.shift()) {
      const [where, [pro, run]] = next
      const options = where.startsWith('signed out') ? { emailAccount: undefined } : {}
      await missedMember(options, async (page, store, server) => {
        await run(page, store, server)
        const settled = async () => {
          await (pro ? isPro : isFree)(page).catch(() => assert.fail(`${where}: not ${pro ? 'Pro' : 'free'}`))
          if (pro) await assertConfirmed(page, where)
          else assert.deepEqual(await savedPlan(page), { flag: null, plan: null }, where)
        }
        await later(1500)
        await settled()
        await later(1500)
        await settled()
      })
    }
  }))
}
