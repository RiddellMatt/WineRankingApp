import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { BACKEND, createBackend, USER_ID } from '../backend.mjs'
import { BUSY, deleteWine, expectUnsent, fillEmail, forceQuit, later, outbox, signOut, submit, tab, text, unsentGone, unsentLine, unsentWords, watchUnsent, withApp, wineCard } from '../check-helpers.mjs'

export const name = 'import: a Decanti file on a bad connection loses nothing, undoes nothing and never blames the file (#663)'

const FILE = "That file doesn't look like a Decanti export."
const REFUSED = "Some changes saved on this phone couldn't be saved to your account."
const REMOVED = 'Whispering Angel'
const EDITED = 'Catena Malbec'
const photo = (size) => `data:image/jpeg;base64,${'A'.repeat(size)}`
let made = 0
const uuid = () => `66300000-0000-4000-8000-${String(++made).padStart(12, '0')}`
const fromFile = (name, more = {}) => ({ id: uuid(), name, winery: 'File Estate', type: 'Red', status: 'tried', ratingScale: 10, rating: 8, ratingEnjoyment: 8, addedAt: Date.UTC(2026, 4, 1), ...more })

/** An account whose wines the check can read, and whose answers to a save it can choose: `answer(rows)`, undefined for the usual. `save()` stores them whatever is then answered. */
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
      const given = await server.answer(rows, () => usual(request))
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
      assert.doesNotMatch(await said(page), /Couldn't|couldn't|restored|export/, what)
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
      await page.locator('.toast').filter({ hasText: "1 wine from the file wasn't restored." }).waitFor({ timeout: 15_000 })
      assert.equal(/back online/.test(await said(page)), how === 'offline', 'offline is said only then')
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

cases['a slow connection gets 25 wines through, waiting or from a file, where one request for all of them is too much'] = async () => {
  await Promise.all(['waiting', 'file'].map(async (from) => {
    const server = wineServer()
    // 3 kB a second, and half a second to answer. What takes over 12 seconds never arrives.
    server.answer = (rows) => {
      const ms = 500 + JSON.stringify(rows).length / 3
      return ms > 12_000 ? new Promise(() => {}) : later(ms).then(() => undefined)
    }
    await open(server, async (page) => {
      const file = Array.from({ length: 25 }, (_, n) => fromFile(`Slow ${n}`, { notes: 'x'.repeat(1500) }))
      if (from === 'waiting') {
        await page.context().setOffline(true)
        await page.locator('.offline-banner, .cellar-load-error').first().waitFor()
      }
      await pick(page, file)
      await later(500)
      await page.context().setOffline(false)
      await queueEmpty(page, 60_000)
      assert.equal(new Set(server.wines().filter((row) => /^Slow /.test(row.name)).map((row) => row.id)).size, 25, from)
      await unsentGone(page)
    })
  }))
}
cases['a restore that fails is said on the screen it was started from, once'] = async () => {
  const image = photo(1000)
  for (const [what, bad, file, count] of [
    ['never answered', () => new Promise(() => {}), [fromFile('One')], 1],
    ['never answered, many', () => new Promise(() => {}), Array.from({ length: 8 }, (_, n) => fromFile(`Many ${n}`)), 8],
    ['never answered, photos', () => new Promise(() => {}), Array.from({ length: 4 }, (_, n) => fromFile(`Photo ${n}`, { photos: [image] })), 4],
    ['a 503', () => BUSY, [fromFile('One'), fromFile('Two')], 2],
    ['a 500 for one', (rows) => (rows.some((row) => row.name === 'Two') ? { status: 500, body: { message: 'no' } } : undefined), [fromFile('One'), fromFile('Two')], 1],
  ]) {
    const server = wineServer()
    server.answer = bad
    await open(server, async (page) => {
      await tab(page, 'More')
      await pick(page, file)
      const words = unsentWords(count)
      await page.locator('.toast').filter({ hasText: words }).waitFor({ timeout: 14_000 }).catch(async () => assert.fail(`${what}: "${await said(page)}"`))
      await tab(page, 'Cellar')
      await expectUnsent(page, count, 1000)
      // Past the first retry, which fails too.
      await later(7000)
      assert.equal((await said(page)).split('reached your account').length - 1, 1, `${what}: said once`)
    })
  }
}
cases['too big to keep: one that cannot go yet holds back none of the others, and how many are missing is said'] = async () => {
  const big = () => ({ photos: [photo(6_000_000)] })
  // An earlier change to one of them waits, because the server fails on it.
  const server = wineServer()
  server.answer = (rows) => (rows.some((row) => row.name === EDITED) ? { status: 500, body: { message: 'no' } } : undefined)
  await open(server, async (page) => {
    await favourite(page, EDITED)
    await expectUnsent(page, 1)
    await pick(page, [fromFile(EDITED, { id: server.named(EDITED)[0].id, ...big() }), fromFile('Big One', big()), fromFile('Big Two', big())])
    await page.locator('.toast').filter({ hasText: "1 wine from the file wasn't restored. Please try again." }).waitFor({ timeout: 20_000 })
    assert.deepEqual([server.named('Big One').length, server.named('Big Two').length], [1, 1])
    assert.doesNotMatch(await said(page), /offline|back online/)
  })
  const down = wineServer()
  down.answer = () => BUSY
  await open(down, async (page) => {
    await pick(page, [fromFile('Kept'), fromFile('Big One', big()), fromFile('Big Two', big())])
    await page.locator('.toast').filter({ hasText: "2 wines from the file weren't restored. Please try again." }).waitFor({ timeout: 20_000 })
  })
}
cases['too big to keep, and edited while it is on its way: the edit goes up next and the photo stays'] = async () => {
  const server = wineServer()
  server.answer = (rows) => (rows.some((row) => row.notes === 'From the file') ? later(3000).then(() => undefined) : undefined)
  await open(server, async (page) => {
    const known = server.named(EDITED)[0]
    const big = { notes: 'From the file', photos: [photo(6_000_000)] }
    await pick(page, [fromFile(EDITED, { id: known.id, ...big }), fromFile('Big One', big), fromFile('Big Two', big)])
    for (let i = 0; i < 50 && server.sent.length === 0; i++) await later(100)
    await favourite(page, EDITED)
    await inAccount(server, /^Big/, 2)
    await queueEmpty(page)
    const [row] = server.named(EDITED)
    assert.deepEqual([row.rating_buy_again, row.photo_urls.length], [5, 1])
    assert.deepEqual(server.sent, [EDITED, EDITED, 'Big One', 'Big Two'], 'before the rest of the file')
    assert.doesNotMatch(await said(page), /restored/)
  })
}

const digest = (dataUrl) => createHash('sha256').update(dataUrl.slice(dataUrl.indexOf(',') + 1)).digest('hex')
/**
 * Notes what each photo upload holds, by its path: the stand-in keeps no files. Takes hold at the next load.
 * The upload of the photo whose digest is `uploads.hold` is never sent, and `uploads.holding` says it got that far.
 */
async function watchUploads(page) {
  const uploads = new Map()
  await page.exposeFunction('uploaded', (path, data) => {
    if (digest(data) !== uploads.hold) return void uploads.set(path, digest(data))
    uploads.holding = true
    return 'hold'
  })
  await page.addInitScript(() => {
    const send = window.fetch
    window.fetch = async (input, init) => {
      const [, path] = /\/storage\/v1\/object\/wine-photos\/([^?]+)/.exec(input?.url ?? String(input)) ?? []
      const file = path && init?.body instanceof FormData && [...init.body.values()].find((value) => value instanceof Blob)
      if (file) {
        const reader = new FileReader()
        await new Promise((resolve) => Object.assign(reader, { onloadend: resolve }).readAsDataURL(file))
        if (await window.uploaded(path, reader.result) === 'hold') await new Promise(() => {})
      }
      return send(input, init)
    }
  })
  return uploads
}
cases['closed while wines too big to keep are on their way: restoring the file again gets every one in once, with its photo (#789)'] = async () => {
  // Each photo differs, so one in another's place shows. The last two don't fit on the phone.
  const picture = (fill, bytes) => `data:image/jpeg;base64,${Buffer.alloc(bytes, fill).toString('base64')}`
  const never = () => new Promise(() => {})
  const hasRow = (rows, name) => rows.some((row) => row.name === name)
  await Promise.all([
    { when: 'neither had arrived', last: 'Big One', answer: (rows) => (hasRow(rows, 'Big One') ? never() : undefined), arrived: [0, 0] },
    { when: 'one had arrived', last: 'Big Two', answer: (rows) => (hasRow(rows, 'Big Two') ? never() : undefined), arrived: [1, 0] },
    { when: 'one had arrived, unanswered', last: 'Big One', answer: (rows, save) => (hasRow(rows, 'Big One') ? (save(), never()) : undefined), arrived: [1, 0] },
    { when: 'the first big photo was uploading', uploading: 'Big One', arrived: [0, 0] },
  ].map(async ({ when, last, uploading, answer = () => undefined, arrived }) => {
    const server = wineServer()
    server.answer = answer
    const file = [
      fromFile('No Photo'),
      fromFile('Small Photo', { photos: [picture(1, 1000)] }),
      fromFile('Big One', { photos: [picture(2, 4_500_000)] }),
      fromFile('Big Two', { photos: [picture(3, 4_500_000)] }),
    ]
    await open(server, async (page) => {
      const uploads = await watchUploads(page)
      await relaunch(page)
      const before = server.wines().length
      uploads.hold = uploading && digest(file.find(({ name }) => name === uploading).photos[0])
      await pick(page, file)
      const onItsWay = () => (uploading ? uploads.holding : server.sent.includes(last))
      for (let i = 0; i < 100 && !onItsWay(); i++) await later(100)
      assert.ok(onItsWay(), `${when}: ${uploading ?? last} on its way`)
      assert.deepEqual([server.named('Big One').length, server.named('Big Two').length], arrived, `${when}: in the account at the close`)
      assert.deepEqual((await outbox(page)).filter((entry) => entry.includes('Big ')), [], `${when}: the phone doesn't keep them`)
      server.answer = () => undefined
      uploads.hold = undefined
      await relaunch(page)
      // What the phone kept goes up by itself. Anything else waits for the file.
      await queueEmpty(page, 30_000)
      await later(5000)
      const there = [1, 1, ...arrived]
      assert.deepEqual(file.map(({ name }) => [name, server.named(name).length]), file.map(({ name }, n) => [name, there[n]]), `${when}: in the account before the second restore`)
      assert.equal(server.wines().length, before + there.reduce((sum, n) => sum + n), `${when}: and nothing else yet`)
      for (const [n, { name }] of file.entries()) assert.equal(await shown(page, name), there[n], `${when}: ${name} on screen before the second restore`)
      await pick(page, file)
      await inAccount(server, /^Big /, 2)
      await queueEmpty(page, 30_000)
      // Time for a message about a wine that didn't go.
      await later(1500)
      assert.deepEqual(file.map(({ name }) => [name, server.named(name).length]), file.map(({ name }) => [name, 1]), `${when}: in the account once`)
      assert.equal(server.wines().length, before + file.length, `${when}: and nothing else`)
      for (const { name, photos = [] } of file) {
        const [row] = server.named(name)
        assert.deepEqual(row.photo_urls.map((url) => uploads.get(url.split('/wine-photos/')[1])), photos.map(digest), `${when}: ${name}'s photo`)
      }
      assert.doesNotMatch(await said(page), /restored/, `${when}: "${await said(page)}"`)
      await relaunch(page)
      for (const { name } of file) assert.equal(await shown(page, name), 1, `${when}: ${name} on screen`)
    })
  }))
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
