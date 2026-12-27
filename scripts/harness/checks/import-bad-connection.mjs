import assert from 'node:assert/strict'
import { BACKEND, createBackend, USER_ID } from '../backend.mjs'
import { BUSY, deleteWine, expectUnsent, fillEmail, forceQuit, later, outbox, signOut, submit, tab, text, unsentGone, unsentLine, watchUnsent, withApp, wineCard } from '../check-helpers.mjs'

export const name = 'import: a Decanti file on a bad connection loses nothing, undoes nothing and never blames the file (#663)'

const FILE = "That file doesn't look like a Decanti export."
const REFUSED = "Some changes saved on this phone couldn't be saved to your account."
const REMOVED = 'Whispering Angel'
const EDITED = 'Catena Malbec'
const photo = (size) => `data:image/jpeg;base64,${'A'.repeat(size)}`
let made = 0
const uuid = () => `66300000-0000-4000-8000-${String(++made).padStart(12, '0')}`
const fromFile = (name, more = {}) => ({ id: uuid(), name, winery: 'File Estate', type: 'Red', status: 'tried', ratingScale: 10, rating: 8, ratingEnjoyment: 8, addedAt: Date.UTC(2026, 4, 1), ...more })

/** An account whose wines the check can read, and whose answers to a save it can choose: `answer(rows)`, undefined for the usual. */
function wineServer(account = 'pro') {
  const backend = createBackend({ account })
  const server = { answer: () => undefined, sent: [], photos: 0 }
  const usual = ({ method, url, headers, body }) => backend.handle({ method, url: url.href, headers, body })
  server.wines = () => backend.handle({ method: 'GET', url: `${BACKEND}/rest/v1/wines?select=*&user_id=eq.${USER_ID}` }).body
  server.named = (name) => server.wines().filter((row) => row.name === name)
  server.routes = {
    'POST /rest/v1/wines': async (request) => {
      const rows = [request.body].flat()
      server.sent.push(...rows.map((row) => row.name))
      const given = await server.answer(rows)
      return given === undefined ? usual(request) : given
    },
    '/rest/v1/wines': usual,
  }
  return server
}

const pick = (page, content) => page.locator('input[type=file][accept="application/json"]').setInputFiles({
  name: 'decanti.json', mimeType: 'application/json', buffer: Buffer.from(typeof content === 'string' ? content : JSON.stringify(content)),
})
const said = (page) => page.evaluate(() => window.said.join('\n'))
const shown = (page, name) => wineCard(page, name).count()
const queueEmpty = (page, timeout = 15_000) => page.waitForFunction((key) => localStorage.getItem(key) === null, `decanti.cellar-outbox.v1.${USER_ID}`, { timeout })
/** Waits until the account has this many wines with such a name. */
async function inAccount(server, name, count) {
  for (let i = 0; i < 100 && server.wines().filter((row) => name.test(row.name)).length < count; i++) await later(300)
}
const favourite = (page, name) => wineCard(page, name).getByRole('button', { name: /favou?rite/i }).first().click()

async function open(server, run, options = {}) {
  await withApp({ account: 'pro', routes: server.routes, ...options }, async (page) => {
    await watchUnsent(page)
    await page.addInitScript(() => {
      window.said = []
      const seen = new WeakSet()
      new MutationObserver(() => {
        for (const toast of document.querySelectorAll('.toast')) {
          if (seen.has(toast)) continue
          seen.add(toast)
          window.said.push(toast.textContent)
        }
      }).observe(document, { childList: true, subtree: true })
    })
    await page.reload()
    await page.waitForLoadState('networkidle')
    await tab(page, 'Cellar')
    await page.locator('.wine-list .wine-name').first().waitFor()
    await run(page)
  })
}
const relaunch = async (page) => {
  await forceQuit(page)
  await page.reload()
  await page.waitForLoadState('networkidle')
  await tab(page, 'Cellar')
  await page.locator('.wine-list .wine-name').first().waitFor()
}

const cases = {}
for (const [what, bad] of [['1 and 2: never answered', () => new Promise(() => {})], ['3: a 503', () => BUSY]]) {
  cases[what] = async () => {
    const server = wineServer()
    server.answer = bad
    await open(server, async (page) => {
      await pick(page, [fromFile('From The File')])
      await later(500)
      assert.deepEqual(await outbox(page), ['upsert From The File'], 'queued at once')
      await expectUnsent(page, 1, 14_000)
      assert.doesNotMatch(await said(page), /Decanti export/)
      await relaunch(page)
      assert.equal(await shown(page, 'From The File'), 1, 'shown after a relaunch')
      await expectUnsent(page, 1, 16_000)
      server.answer = () => undefined
      await page.getByRole('button', { name: 'Try again' }).first().click()
      await unsentGone(page, 30_000)
      await queueEmpty(page)
      assert.equal(server.named('From The File').length, 1, 'in the account once')
      assert.deepEqual([...new Set(server.sent)], ['From The File'], 'only what the file brought')
    })
  }
}
cases['5: only what the file brought is sent'] = async () => {
  const server = wineServer()
  await open(server, async (page) => {
    await pick(page, [fromFile('Only This')])
    await inAccount(server, /^Only This$/, 1)
    await later(1000)
    assert.deepEqual(server.sent, ['Only This'])
  })
}
cases['4 and 5: a removal and an edit made while a slow import is out stand'] = async () => {
  const server = wineServer()
  server.answer = (rows) => (rows.some((row) => row.name === 'Slow File') ? later(6000).then(() => undefined) : undefined)
  await open(server, async (page) => {
    const before = server.named(EDITED)[0].rating_buy_again
    await pick(page, [fromFile('Slow File')])
    await later(1000)
    await deleteWine(page, REMOVED)
    await favourite(page, EDITED)
    await later(7000)
    await queueEmpty(page)
    const stands = async (when) => {
      assert.equal(await shown(page, REMOVED), 0, `${when}: the removal, on screen`)
      assert.equal(server.named(REMOVED).length, 0, `${when}: the removal, in the account`)
      assert.notEqual(server.named(EDITED)[0].rating_buy_again, before, `${when}: the edit, in the account`)
      assert.equal(await wineCard(page, EDITED).getByRole('button', { name: /remove.*favou?rite|unfavou?rite/i }).count(), 1, `${when}: the edit, on screen`)
      assert.equal(server.named('Slow File').length, 1, when)
    }
    await stands('afterwards')
    await relaunch(page)
    await stands('after a relaunch')
    assert.deepEqual([...new Set(server.sent)].sort(), [EDITED, 'Slow File'].sort(), 'nothing else was sent')
  })
}
cases['6: a wine from the file, changed or removed while it is on its way, ends as the person left it'] = async () => {
  // One request for each wine, and one for many.
  await Promise.all([0, 8].map(async (others) => {
    const server = wineServer()
    server.answer = (rows) => (rows.some((row) => row.name.startsWith('Mine')) ? later(4000).then(() => undefined) : undefined)
    await open(server, async (page) => {
      await pick(page, [fromFile('Mine Kept'), fromFile('Mine Gone'), ...Array.from({ length: others }, (_, n) => fromFile(`Other ${n}`))])
      await later(1000)
      await favourite(page, 'Mine Kept')
      await deleteWine(page, 'Mine Gone')
      await queueEmpty(page, 30_000)
      for (const when of ['afterwards', 'after a relaunch']) {
        assert.equal(server.named('Mine Kept')[0].rating_buy_again, 5, `${others} others, ${when}`)
        assert.deepEqual([server.named('Mine Gone').length, await shown(page, 'Mine Gone'), await shown(page, 'Mine Kept')], [0, 0, 1], `${others} others, ${when}`)
        await relaunch(page)
      }
    })
  }))
}
cases['7: a good connection saves all of it, in few requests, and the file wins'] = async () => {
  const server = wineServer()
  let requests = 0
  server.answer = () => void requests++
  await open(server, async (page) => {
    const known = server.named(EDITED)[0]
    const file = [fromFile(EDITED, { id: known.id, notes: 'From the file' }), fromFile('Old Phone Id', { id: 'not-a-uuid' }), ...Array.from({ length: 200 }, (_, n) => fromFile(`Many ${n}`))]
    await pick(page, file)
    await inAccount(server, /^Many /, 200)
    await queueEmpty(page, 30_000)
    assert.ok(requests <= 10, `${requests} requests`)
    assert.equal(server.wines().filter((row) => /^Many /.test(row.name)).length, 200)
    assert.deepEqual([server.named(EDITED).length, server.named(EDITED)[0].notes, server.named('Old Phone Id').length], [1, 'From the file', 1])
    await later(500)
    assert.deepEqual([await unsentLine(page).count(), await page.evaluate(() => window.unsentSeen)], [0, false])
    assert.doesNotMatch(await said(page), /couldn't|export/i)
  })
}
cases['8: offline it waits and goes up on reconnect, and a free account gets the Pro sheet'] = async () => {
  const server = wineServer()
  await open(server, async (page) => {
    await page.context().setOffline(true)
    await page.locator('.offline-banner, .cellar-load-error').first().waitFor()
    await pick(page, [fromFile('Offline File')])
    await later(500)
    assert.deepEqual([await outbox(page), await shown(page, 'Offline File'), server.sent], [['upsert Offline File'], 1, []])
    await page.context().setOffline(false)
    await queueEmpty(page, 30_000)
    assert.equal(server.named('Offline File').length, 1)
  })
  await withApp({ account: 'free' }, async (page) => {
    await tab(page, 'More')
    const settings = page.getByRole('button', { name: /^(Account )?[Ss]ettings/ })
    if (await settings.count()) await settings.first().click()
    await page.getByRole('button', { name: /Restore a backup/ }).first().click()
    await page.locator('.pro-paywall').waitFor()
  })
}
cases['9: a file that is no export is said, and changes and sends nothing'] = async () => {
  const server = wineServer()
  await open(server, async (page) => {
    const before = await page.locator('.wine-list .wine-name').allInnerTexts()
    for (const [n, content] of ['no json {', '{"id":"a","name":"b"}', '[{"wine":1},null]'].entries()) {
      await pick(page, content)
      await page.waitForFunction(([count, words]) => window.said.filter((toast) => toast.includes(words)).length === count, [n + 1, FILE], { timeout: 3000 })
    }
    await pick(page, '[]')
    await later(1500)
    assert.equal((await said(page)).split(FILE).length - 1, 3, 'an empty list is no error')
    assert.deepEqual([server.sent, await outbox(page), await page.locator('.wine-list .wine-name').allInnerTexts()], [[], [], before])
  })
}
cases['10: one wine refused for good holds back none of the others'] = async () => {
  await Promise.all([2, 30].map(async (others) => {
    const server = wineServer()
    server.answer = (rows) => (rows.some((row) => row.name === 'Refused') ? { status: 400, body: { code: '23514', message: 'new row violates check constraint' } } : undefined)
    await open(server, async (page) => {
      await pick(page, [fromFile('Refused'), ...Array.from({ length: others }, (_, n) => fromFile(`Fine ${n}`))])
      await page.locator('.toast').filter({ hasText: REFUSED }).waitFor({ timeout: 15_000 })
      await queueEmpty(page)
      assert.equal(server.wines().filter((row) => /^Fine /.test(row.name)).length, others)
      assert.equal(server.named('Refused').length, 0)
      assert.doesNotMatch(await said(page), /Decanti export/)
    })
  }))
}
cases['11: photos in the file reach the account, with room on the phone or without, and a failure is said'] = async () => {
  // Five million characters fit in the phone's storage.
  for (const [what, size, count] of [['room', 1000, 2], ['no room for all', 1_500_000, 5], ['no room for one', 6_000_000, 1]]) {
    const server = wineServer()
    await open(server, async (page) => {
      const known = server.named(EDITED)[0]
      await pick(page, [fromFile('No Photo'), ...Array.from({ length: count }, (_, n) => fromFile(`Photo ${n}`, { photos: [photo(size)], ...(n === 0 ? { id: known.id } : {}) }))])
      await inAccount(server, /^Photo /, count)
      const rows = server.wines().filter((row) => /^Photo /.test(row.name))
      assert.deepEqual([rows.length, rows.every((row) => row.photo_urls.length === 1 && row.photo_urls[0].includes('/wine-photos/')), server.named('No Photo').length], [count, true, 1], what)
      await later(1000)
      await queueEmpty(page)
      for (let n = 0; n < count; n++) assert.equal(await shown(page, `Photo ${n}`), 1, `${what}: on screen`)
      assert.doesNotMatch(await said(page), /Couldn't|couldn't|export/, what)
    })
  }
  // Too big to keep, and no answer: said, and not shown as if it were saved. The rest is kept.
  await Promise.all(['503', 'offline'].map(async (how) => {
    const server = wineServer()
    if (how === '503') server.answer = () => BUSY
    await open(server, async (page) => {
      if (how === 'offline') {
        await page.context().setOffline(true)
        await page.locator('.offline-banner, .cellar-load-error').first().waitFor()
      }
      await pick(page, [fromFile('Kept'), fromFile('Too Big', { photos: [photo(6_000_000)] })])
      await page.locator('.toast').filter({ hasText: "Couldn't upload your wines." }).waitFor({ timeout: 15_000 })
      assert.deepEqual([await outbox(page), await shown(page, 'Kept'), await shown(page, 'Too Big')], [['upsert Kept'], 1, 0], how)
    })
  }))
  // One too big to keep that is on its way, of a wine the person then removes.
  const server = wineServer()
  server.answer = (rows) => (rows.some((row) => row.notes === 'From the file') ? later(3000).then(() => undefined) : undefined)
  await open(server, async (page) => {
    const known = server.named(REMOVED)[0]
    await pick(page, [fromFile(REMOVED, { id: known.id, notes: 'From the file', photos: [photo(6_000_000)] })])
    await later(1500)
    await deleteWine(page, REMOVED)
    await later(5000)
    await queueEmpty(page)
    assert.deepEqual([server.named(REMOVED).length, await shown(page, REMOVED)], [0, 0], 'the removal stands')
  })
}
cases['someone else signs in while an import is out: nothing of it goes to them, and it waits for its own account'] = async () => {
  const release = []
  const writes = []
  const whose = ({ headers }) => JSON.parse(Buffer.from(headers.authorization.split('.')[1], 'base64url')).sub
  const routes = { 'POST /rest/v1/wines': async (request) => {
    writes.push(...[request.body].flat().map((row) => [whose(request), row.user_id]))
    await new Promise((resolve) => release.push(resolve))
    return BUSY
  } }
  await withApp({ account: 'pro', emailAccount: 'pro', routes }, async (page) => {
    await page.waitForLoadState('networkidle')
    await pick(page, [...Array.from({ length: 8 }, (_, n) => fromFile(`Theirs ${n}`)), fromFile('Theirs Too Big', { photos: [photo(6_000_000)] })])
    await later(1000)
    await signOut(page)
    await page.getByRole('alertdialog').getByRole('button', { name: 'Sign out' }).click()
    await page.locator('.auth-choices').waitFor({ timeout: 8000 })
    await fillEmail(page)
    await submit(page)
    await tab(page, 'Cellar')
    await page.locator('.wine-list .wine-name').first().waitFor({ timeout: 15_000 })
    for (const go of release.splice(0)) go()
    await later(3000)
    assert.ok(writes.length >= 8 && writes.every(([token, owner]) => token === USER_ID && owner === USER_ID), JSON.stringify(writes))
    assert.equal((await outbox(page)).length, 8)
    assert.doesNotMatch(await text(page), /Theirs/)
    assert.equal(await page.locator('.toast').count(), 0, 'and they are told nothing about it')
  })
}

export const check = async () => {
  const failed = []
  for (const [what, run] of Object.entries(cases)) {
    try {
      await run()
    } catch (error) {
      failed.push(`[${what}] ${error.message}`)
    }
  }
  assert.equal(failed.length, 0, failed.join('\n'))
}
