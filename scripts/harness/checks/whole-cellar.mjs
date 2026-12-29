import assert from 'node:assert/strict'
import { BACKEND, createBackend } from '../backend.mjs'
import { BUSY, later, savedCopy, segments, UNREACHABLE_CELLAR, withApp } from '../check-helpers.mjs'

export const name = 'whole cellar: 2,500 wines from a server that gives 1,000 at a time, a part that fails keeps the saved copy, and a small cellar takes one request (#900)'

const SIZE = 2500
const WINES = `${BACKEND}/rest/v1/wines`

/** A Pro account's table with `size` tried wines, and the reads of it so far. */
function server(size) {
  const backend = createBackend({ account: 'pro' })
  const [like] = backend.wines.values()
  backend.wines.clear()
  for (let n = 0; n < size; n++) {
    const id = `${((n * 7919) % 1_000_003).toString(16).padStart(8, '0')}-0000-4000-8000-000000000000`
    backend.wines.set(id, { ...like, id, name: `Bottle ${n}`, added_at: like.added_at - n * 60_000 })
  }
  const state = { reads: 0, answer: () => undefined }
  state.routes = {
    'GET /rest/v1/wines': ({ url }) => {
      const given = state.answer(url.searchParams.has('id'), ++state.reads)
      return given ?? backend.handle({ method: 'GET', url: `${WINES}${url.search}` })
    },
  }
  return state
}
const tried = async (page, count) => page.locator('.cellar-segment-btn').filter({ hasText: `Tried (${count})` }).waitFor({ timeout: 30_000 })

export const check = async () => {
  const large = server(SIZE)
  await withApp({ account: 'pro', routes: large.routes }, async (page) => {
    await tried(page, SIZE)
    assert.equal(large.reads, 3)
    const copy = await savedCopy(page)
    assert.equal(new Set(JSON.parse(copy).map((wine) => wine.id)).size, SIZE)

    // The next launch gets the first part, and the rest fails.
    large.answer = (laterPart) => (laterPart ? BUSY : undefined)
    await page.reload()
    await page.locator('.cellar-load-error').filter({ hasText: UNREACHABLE_CELLAR }).waitFor({ timeout: 40_000 })
    assert.equal((await segments(page))[0], `Tried (${SIZE})`)
    assert.equal(await savedCopy(page), copy, 'the saved copy changed')
    large.answer = () => undefined
    await page.getByRole('button', { name: 'Try again' }).first().click()
    await page.locator('.cellar-load-error').waitFor({ state: 'detached', timeout: 20_000 })
    await tried(page, SIZE)
  })

  const small = server(24)
  await withApp({ account: 'pro', routes: small.routes }, async (page) => {
    await tried(page, 24)
    await later(1000)
    assert.equal(small.reads, 1)
  })
}
