import assert from 'node:assert/strict'
import { NOW, USER_ID, withRows, wineRow } from '../backend.mjs'
import { deleteWine, later, outbox, withApp, wineCard } from '../check-helpers.mjs'

export const name = 'While the Undo of "Had it again" runs, nothing else sends or edits that wine, and it is free again however the Undo ends (#1015)'

const OLD = { triedOn: '2026-05-01' }
const rows = ['First Wine', 'Second Wine'].map((name, i) => ({ ...wineRow(i, 'tried', USER_ID, NOW), name, notes: '', pours: [OLD] }))
const [first, second] = rows.map((row) => row.id)
const WAIT = 'Still undoing the last one.'
const COULD_NOT = "Couldn't undo that. You can take the date off in Edit, under Had it again."
const DOWN = { status: 500, body: { message: 'down' } }

export const check = async () => {
  const stored = new Map()
  /** Every save that reached the server, in order. */
  let saves = []
  /** What the next requests do, each set by the case that needs it. */
  const server = {}
  const reset = () => {
    saves = []
    Object.assign(server, {
      /** Saves to refuse with a 500, by wine id, once each. */
      fail: new Set(),
      /** A save of this wine waits for `hold` before it is stored. */
      holdId: null,
      hold: null,
      /** The read of a wine's dates: 'down', or a promise it waits for. */
      read: null,
    })
  }
  const routes = {
    'GET /rest/v1/wines': ({ url }) => {
      if (url.searchParams.get('select') === 'pours') {
        const answer = () => withRows({ status: 200 }, [{ pours: stored.get(url.searchParams.get('id').slice(3)).pours }])
        if (server.read === 'down') return DOWN
        return server.read ? server.read.then(answer) : answer()
      }
      return withRows({ status: 200 }, [...stored.values()])
    },
    'POST /rest/v1/wines': ({ body }) => {
      const sent = [body].flat()
      saves.push(...sent)
      if (sent.some((row) => server.fail.delete(row.id))) return DOWN
      const store = () => sent.forEach((row) => stored.set(row.id, { ...stored.get(row.id), ...row }))
      if (sent.some((row) => row.id === server.holdId)) return server.hold.then(() => (store(), undefined))
      store()
    },
    'PATCH /rest/v1/wines': ({ url, body }) => {
      const id = url.searchParams.get('id').slice(3)
      if (url.searchParams.get('pours') !== `eq.${JSON.stringify(stored.get(id).pours)}`) return withRows({ status: 200 }, [])
      stored.set(id, { ...stored.get(id), ...body })
      return withRows({ status: 200 }, [{ id }])
    },
  }
  for (const row of rows) stored.set(row.id, row)
  reset()

  await withApp({ size: '375x667', theme: 'red', account: 'pro', tabBar: 'ios', routes }, async (page) => {
    const sheet = page.locator('.wine-detail-sheet')
    const form = page.locator('.wine-form-modal')
    const toast = page.locator('.toast')
    const undo = toast.getByRole('button', { name: 'Undo' })
    const again = sheet.getByRole('button', { name: 'Had it again' })
    const says = (words, timeout = 8000) => toast.filter({ hasText: words }).waitFor({ timeout })
    const open = async (wine) => {
      await wineCard(page, wine).locator('.wine-main').click()
      await sheet.waitFor()
    }
    const close = async () => {
      await page.keyboard.press('Escape')
      await sheet.waitFor({ state: 'detached' })
    }
    const heart = (wine) => wineCard(page, wine).locator('.wine-favorite-btn').click()
    const dates = (pours) => pours.map((pour) => (pour.triedOn === OLD.triedOn ? 'old' : 'mine'))
    const inAccount = () => dates(stored.get(first).pours)
    const savesOf = (id) => saves.filter((row) => row.id === id)
    const hearted = (row) => row.rating_buy_again !== rows[0].rating_buy_again
    const until = async (what, holds) => {
      for (let i = 0; i < 300 && !(await holds()); i++) await later(100)
      assert.ok(await holds(), what)
    }
    const allSent = () => until('the queue did not empty', async () => (await outbox(page)).length === 0)
    const startOver = async () => {
      reset()
      await allSent()
      stored.set(first, rows[0])
      stored.set(second, rows[1])
      await page.reload()
      await wineCard(page, 'First Wine').waitFor()
      await open('First Wine')
    }
    const logged = async () => {
      await again.click()
      await says("You've had it 3 times.")
      await until('logged', () => inAccount().length === 2)
    }
    /** Taps Undo with the read of the dates held back, and returns what lets it answer. */
    const undoSlowly = async () => {
      let answer
      server.read = new Promise((resolve) => (answer = resolve))
      await undo.click()
      await says('Undoing…')
      return () => {
        server.read = null
        answer()
      }
    }
    const reloaded = async (times) => {
      await page.reload()
      await wineCard(page, 'First Wine').waitFor()
      await open('First Wine')
      await sheet.locator('.wine-record-row', { hasText: 'Tried' }).filter({ hasText: times }).waitFor({ timeout: 8000 })
    }

    // The queue's retry comes due during the Undo: it waits, and the date doesn't come back.
    await startOver()
    server.fail.add(first)
    await again.click()
    await says("You've had it 3 times.")
    await until('the tap waits', async () => (await outbox(page)).length === 1)
    await later(3500)
    let answer = await undoSlowly()
    await later(3000)
    assert.equal(savesOf(first).length, 1, 'retried during the Undo')
    answer()
    await says("Undone. You've had it 2 times.")
    await later(1500)
    await allSent()
    assert.deepEqual(inAccount(), ['old'])
    await reloaded('2 times')

    // A heart during the Undo waits for it, then goes with the dates as the Undo left them. Another wine's goes at once.
    await startOver()
    await logged()
    answer = await undoSlowly()
    await close()
    await heart('First Wine')
    await heart('Second Wine')
    await until("the other wine's heart waited", () => savesOf(second).length === 1)
    await later(1000)
    assert.equal(savesOf(first).length, 1, 'the heart was sent during the Undo')
    assert.equal(await page.locator('.cellar-load-error').count(), 0, 'called unsent')
    answer()
    await allSent()
    assert.equal(savesOf(first).length, 2)
    assert.deepEqual(dates(savesOf(first)[1].pours), ['old'], 'sent with the date')
    assert.ok(hearted(stored.get(first)), 'the heart was lost')
    assert.deepEqual(inAccount(), ['old'])

    // The Undo ends while the queue is still on another wine: what it had read of this one is not sent.
    await startOver()
    await close()
    server.fail.add(second)
    await heart('Second Wine')
    await until('the heart waits', async () => (await outbox(page)).length === 1)
    await open('First Wine')
    server.fail.add(first)
    let land
    server.hold = new Promise((resolve) => (land = resolve))
    await again.click()
    await says("You've had it 3 times.")
    await until('both wait', async () => (await outbox(page)).length === 2)
    server.holdId = second
    await until('the queue is on the other wine', () => savesOf(second).length === 2)
    await undo.click()
    await says("Undone. You've had it 2 times.")
    land()
    await allSent()
    await later(1000)
    assert.equal(savesOf(first).length, 1, 'sent as it was before the Undo')
    assert.deepEqual(inAccount(), ['old'])

    // Edit waits: no way in from the sheet opens the form, and it opens as soon as the Undo is over.
    await startOver()
    await logged()
    answer = await undoSlowly()
    for (const button of [sheet.locator('.wine-detail-edit'), sheet.getByRole('button', { name: 'Write a note' })]) {
      await button.click()
      await says(WAIT)
      await later(400)
      assert.equal(await form.count(), 0, 'the form opened during the Undo')
      assert.equal(await sheet.count(), 1, 'the sheet went')
    }
    // Longer than an ordinary message: it stays until there is something else to say.
    await later(5000)
    assert.match(await toast.innerText(), /Still undoing/)
    answer()
    await says('Undone.')
    await sheet.locator('.wine-detail-edit').click()
    await form.waitFor()
    await form.getByRole('button', { name: /^Save/ }).first().click()
    await until('saved', () => savesOf(first).length === 2)
    assert.deepEqual(inAccount(), ['old'], 'Edit put the date back')

    /** The wine is free: a heart goes at once, and Edit opens. */
    const free = async (what) => {
      const before = savesOf(first).length
      await close()
      await heart('First Wine')
      await until(`${what}: the heart was not sent`, () => savesOf(first).length > before)
      await open('First Wine')
      await sheet.locator('.wine-detail-edit').click()
      await form.waitFor()
      await form.getByRole('button', { name: 'Close' }).click()
    }

    // It fails: said for as long as the tap's message, and the wine is free.
    await startOver()
    await logged()
    server.read = 'down'
    await undo.click()
    await says(COULD_NOT)
    server.read = null
    await later(8500)
    assert.equal(await toast.filter({ hasText: COULD_NOT }).count(), 1, 'gone too soon')
    await toast.filter({ hasText: COULD_NOT }).waitFor({ state: 'detached', timeout: 4000 })
    await free('after a failure')

    // It goes with its sheet, so it never stands over another wine.
    await startOver()
    await logged()
    server.read = 'down'
    await undo.click()
    await says(COULD_NOT)
    server.read = null
    await close()
    await open('Second Wine')
    await later(500)
    assert.equal(await toast.filter({ hasText: "Couldn't undo" }).count(), 0, 'it stood over another wine')

    // No room left on the phone: what can't wait for the Undo isn't made, and the app says so.
    const fillPhone = () =>
      page.evaluate(() => {
        for (let size = 1 << 20; size >= 1; size >>= 1) {
          for (let i = 0; ; i++) {
            try {
              localStorage.setItem(`fill-${size}-${i}`, 'x'.repeat(size))
            } catch {
              break
            }
          }
        }
      })
    const emptyPhone = () => page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith('fill-')).forEach((key) => localStorage.removeItem(key)))
    const favorite = wineCard(page, 'First Wine').locator('.wine-favorite-btn')
    await startOver()
    await logged()
    answer = await undoSlowly()
    await close()
    await fillPhone()
    const pressed = await favorite.getAttribute('aria-pressed')
    await heart('First Wine')
    await says("Couldn't save that. Please try again.")
    assert.equal(await favorite.getAttribute('aria-pressed'), pressed, 'the heart shows as saved')
    await deleteWine(page, 'First Wine')
    await says("Couldn't remove that. Please try again.")
    assert.equal(await wineCard(page, 'First Wine').count(), 1, 'the wine shows as removed')
    answer()
    await until('the Undo did not reach the account', () => inAccount().length === 1)
    await later(1000)
    assert.equal(savesOf(first).length, 1, 'something was sent after all')

    // The same for a tap made while another change is being sent: it is never called logged.
    await emptyPhone()
    await startOver()
    await close()
    let arrive
    server.hold = new Promise((resolve) => (arrive = resolve))
    server.holdId = first
    await heart('First Wine')
    await until('the heart is on its way', () => savesOf(first).length === 1)
    await fillPhone()
    await open('First Wine')
    await again.click()
    await says("First Wine: Couldn't save that. Please try again.")
    assert.equal(await undo.count(), 0, 'an Undo for nothing')
    arrive()
    await later(1500)
    assert.equal(savesOf(first).length, 1)
    assert.deepEqual(inAccount(), ['old'])
    await emptyPhone()

    // No answer at all: the time limit ends it, what waited goes with the date still there, and the wine is free.
    await startOver()
    await logged()
    await undoSlowly()
    await close()
    await heart('First Wine')
    await says("Couldn't undo that for “First Wine”", 20_000)
    server.read = null
    await allSent()
    assert.equal(savesOf(first).length, 2)
    assert.deepEqual(inAccount(), ['old', 'mine'])
    assert.ok(hearted(stored.get(first)), 'the heart was lost')
    await open('First Wine')
    await free('after no answer')
  })
}
