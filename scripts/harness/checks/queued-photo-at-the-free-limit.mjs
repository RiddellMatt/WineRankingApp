import assert from 'node:assert/strict'
import { BUSY, TINY_PHOTO, deleteWine, fillOutbox, later, outbox, saveWine, typeWine, withApp } from '../check-helpers.mjs'

export const name = 'free account at its limit, with a photo going up from the queue: a wine added after a removal is kept, and what is refused is refused in order and said once (#658, #580)'

const REMOVED = '22222222-0000-4000-8000-000000000001'

/** An account that takes `places` tried wines, as the database does. `removal(n)` settles the nth try to remove one. */
function limitedAccount(places, removal = () => undefined) {
  const tried = new Set(Array.from({ length: 20 }, (_, n) => `22222222-0000-4000-8000-${String(n + 1).padStart(12, '0')}`))
  const account = { tried, names: [], refused: [], removals: 0 }
  account.routes = {
    'POST /rest/v1/wines': ({ body }) => {
      const [row] = [body].flat()
      if (row.status === 'tried' && !tried.has(row.id) && tried.size >= places) {
        account.refused.push(row.name)
        return { status: 400, body: { code: 'P0001', message: 'Free cellar is full.' } }
      }
      tried.add(row.id)
      account.names.push(row.name)
      return undefined
    },
    'DELETE /rest/v1/wines': async ({ url }) => {
      const answer = await removal(++account.removals)
      if (answer === undefined) tried.delete(url.searchParams.get('id').replace('eq.', ''))
      return answer
    },
  }
  return account
}
/** Opens the app again with these queued, in order. A name with a photo has it to upload; `ids` makes one an edit. */
async function reopenWith(page, wines, ids = {}) {
  await page.addInitScript(() => {
    window.said = []
    const seen = new WeakSet()
    new MutationObserver(() => {
      for (const toast of document.querySelectorAll('.toast')) {
        if (!seen.has(toast)) window.said.push(toast.textContent)
        seen.add(toast)
      }
    }).observe(document, { childList: true, subtree: true })
  })
  await fillOutbox(page, Object.keys(wines))
  await page.evaluate(([photos, ids]) => {
    const key = Object.keys(localStorage).find((name) => name.includes('cellar-outbox'))
    const box = JSON.parse(localStorage.getItem(key))
    for (const { wine } of box) Object.assign(wine, { photos: photos[wine.name], id: ids[wine.name] ?? wine.id })
    localStorage.setItem(key, JSON.stringify(box))
  }, [wines, ids])
  await page.reload()
  await page.locator('.wine-list .wine-name').first().waitFor()
}
const slowPhotos = (page, ms) => page.context().route('**/storage/v1/object/wine-photos/**', async (route) => {
  if (route.request().method() === 'POST') await later(ms)
  return route.fallback()
})
async function sent(page, within) {
  const until = Date.now() + within
  while ((await outbox(page)).length > 0 && Date.now() < until) await later(200)
  assert.deepEqual(await outbox(page), [], 'still queued')
}

export const check = async () => {
  await Promise.all([
    // Remove one, then add one: what anyone at the limit does. The removal is refused, slow, or never answered at first.
    ...[
      ['refused', 0, (n) => (n === 1 ? BUSY : undefined)],
      ['slow', 0, (n) => (n === 1 ? later(6000) : undefined)],
      ['never answered', 12_600, (n) => (n === 1 ? new Promise(() => {}) : undefined)],
    ].map(async ([how, wait, removal]) => {
      const account = limitedAccount(20, removal)
      await withApp({ account: 'free', routes: account.routes }, async (page) => {
        await slowPhotos(page, 20_000)
        await reopenWith(page, { 'With Photo': [TINY_PHOTO] }, { 'With Photo': '22222222-0000-4000-8000-000000000003' })
        await later(1500)
        await deleteWine(page, 'Barolo Riserva')
        await later(wait)
        await typeWine(page, 'Added After')
        await saveWine(page)
        await later(1500)
        assert.equal(await page.locator('.pro-paywall').count(), 0, `${how}: told the cellar is full`)
        await sent(page, 60_000)
        assert.deepEqual([account.refused, account.names], [[], ['With Photo', 'Added After']], how)
        assert.deepEqual([account.tried.has(REMOVED), account.tried.size], [false, 20], how)
      })
    }),
    // Four that don't fit, three with photos: said once.
    (async () => {
      const account = limitedAccount(20)
      await withApp({ account: 'free', routes: account.routes }, async (page) => {
        await slowPhotos(page, 1500)
        await reopenWith(page, { One: [TINY_PHOTO], Two: [TINY_PHOTO], Three: [TINY_PHOTO], Four: [] })
        await sent(page, 15_000)
        await later(1500)
        assert.deepEqual(account.refused, ['One', 'Two', 'Three', 'Four'])
        assert.equal(await page.evaluate(() => window.said.filter((words) => /didn't fit/.test(words)).length), 1, 'said more than once')
      })
    })(),
    // One place left: the wine added first has it, photo or not.
    (async () => {
      const account = limitedAccount(21)
      await withApp({ account: 'free', routes: account.routes }, async (page) => {
        await slowPhotos(page, 1500)
        await reopenWith(page, { First: [TINY_PHOTO], Second: [] })
        await sent(page, 15_000)
        assert.deepEqual([account.names, account.refused], [['First'], ['Second']])
      })
    })(),
  ])
}
