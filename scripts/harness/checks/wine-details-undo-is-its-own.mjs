import assert from 'node:assert/strict'
import { NOW, USER_ID, withRows, wineRow } from '../backend.mjs'
import { later, outbox, recordData, savedCopy, withApp, wineCard } from '../check-helpers.mjs'

export const name = 'The Undo of "Had it again" takes only its own date, from the account as it is at that moment, or changes nothing and says so, and what it says stays with its own wine\'s sheet (#1015)'

const TODAY = new Date(NOW).toLocaleDateString('en-CA', { timeZone: 'America/New_York' })
const OLD = { triedOn: '2026-05-01' }
/** What another phone logged the same day. */
const OTHER = { triedOn: TODAY, id: 'another-device' }
const THIRD = { triedOn: TODAY, id: 'a-third' }
const rows = ['First Wine', 'Second Wine'].map((name, i) => ({ ...wineRow(i, 'tried', USER_ID, NOW), name, pours: [OLD] }))
const COULD_NOT = "Couldn't undo that. You can take the date off in Edit, under Had it again."
const DOWN = { status: 500, body: { message: 'down' } }

export const check = async () => {
  const stored = new Map()
  /** What the next requests do, each set by the case that needs it. */
  const server = {}
  const reset = () => Object.assign(server, {
    /** Saves of this wine wait until `release`, then fail. */
    failSave: null,
    /** Saves are stored, and their answers are lost. */
    loseSave: false,
    /** The read of a wine's dates: 'down', 'dropped', or a promise it waits for. */
    read: null,
    /** Dates another device writes just before each of the next writes. */
    between: [],
    refuse: false,
    /** Other saves wait for this before they are stored. */
    holdSave: null,
  })
  let release
  const idOf = (url) => url.searchParams.get('id').slice(3)
  const routes = {
    'GET /rest/v1/wines': ({ url }) => {
      if (url.searchParams.get('select') === 'pours') {
        const answer = () => withRows({ status: 200 }, stored.has(idOf(url)) ? [{ pours: stored.get(idOf(url)).pours }] : [])
        if (server.read === 'down') return DOWN
        return server.read ? server.read.then(answer) : answer()
      }
      return withRows({ status: 200 }, [...stored.values()])
    },
    'POST /rest/v1/wines': ({ body }) => {
      const sent = [body].flat()
      if (sent.some((row) => row.id === server.failSave)) return new Promise((resolve) => (release = () => resolve(DOWN)))
      const store = () => sent.forEach((row) => stored.set(row.id, { ...stored.get(row.id), ...row }))
      if (server.holdSave) return server.holdSave.then(() => (store(), undefined))
      store()
      return server.loseSave ? DOWN : undefined
    },
    'PATCH /rest/v1/wines': ({ url, body }) => {
      if (server.refuse) return { status: 403, body: { message: 'no' } }
      const id = idOf(url)
      const then = server.between.shift()
      if (then) stored.set(id, { ...stored.get(id), pours: [...stored.get(id).pours, then] })
      const pours = url.searchParams.get('pours')
      if (pours && pours !== `eq.${JSON.stringify(stored.get(id).pours)}`) return withRows({ status: 200 }, [])
      stored.set(id, { ...stored.get(id), ...body })
      return withRows({ status: 200 }, [{ id }])
    },
  }
  const [first, second] = rows.map((row) => row.id)
  for (const row of rows) stored.set(row.id, row)
  reset()

  await withApp({ width: 375, height: 667, theme: 'red', account: 'pro', tabBar: 'ios', routes }, async (page) => {
    const sheet = page.locator('.wine-detail-sheet')
    const toast = page.locator('.toast')
    const undo = toast.getByRole('button', { name: 'Undo' })
    const again = sheet.getByRole('button', { name: 'Had it again' })
    const says = (words) => toast.filter({ hasText: words }).waitFor({ timeout: 8000 })
    const tried = (words) => sheet.locator('.wine-record-row', { hasText: 'Tried' }).filter({ hasText: words }).waitFor({ timeout: 8000 })
    const open = async (wine) => {
      await wineCard(page, wine).locator('.wine-main').click()
      await sheet.waitFor()
    }
    const close = async () => {
      await page.keyboard.press('Escape')
      await sheet.waitFor({ state: 'detached' })
    }
    const pours = () => stored.get(first).pours
    const ids = (list = pours()) => list.map((pour) => (pour.triedOn === OLD.triedOn ? 'old' : pour.id === OTHER.id ? 'other' : pour.id === THIRD.id ? 'third' : pour.id ? 'mine' : 'unnamed'))
    const inAccount = async (expected, what) => {
      for (let i = 0; i < 300 && String(ids()) !== String(expected); i++) await later(100)
      assert.deepEqual(ids(), expected, what)
    }
    /** The dates in the copy the phone keeps. */
    const onPhone = async () => ids(JSON.parse(await savedCopy(page)).find((wine) => wine.id === first).pours)
    const allSent = async () => {
      for (let i = 0; i < 300 && (await outbox(page)).length; i++) await later(100)
      assert.deepEqual(await outbox(page), [])
    }
    const logged = async () => {
      await again.click()
      await says("You've had it 3 times.")
      await inAccount(['old', 'mine'], 'logged')
    }
    const startOver = async () => {
      release?.()
      reset()
      await page.context().setOffline(false)
      await allSent()
      stored.set(first, rows[0])
      stored.set(second, rows[1])
      await page.reload()
      await wineCard(page, 'First Wine').waitFor()
      await open('First Wine')
    }
    /** Nothing changed: on the sheet, on the phone and in Edit the date is still there, and the message says why. */
    const stays = async (what) => {
      await says(COULD_NOT)
      await tried('3 times')
      assert.deepEqual(await onPhone(), ['old', 'mine'], `${what}: the phone's copy`)
      await sheet.locator('.wine-detail-edit').click()
      const form = page.locator('.wine-form-modal')
      await form.waitFor()
      // The first tasting and the two later ones.
      assert.match(await form.innerText(), /3 times/i, `${what}: Edit`)
      await form.getByRole('button', { name: 'Close' }).click()
    }
    const sent = recordData(page)
    const writes = (from) => sent.slice(from).filter(({ what }) => /^(POST|PATCH) .*\/wines$/.test(what)).length

    // Sent: only its own date goes, from the account as it is, and another device's stays.
    await startOver()
    await logged()
    stored.set(first, { ...stored.get(first), pours: [...pours(), OTHER] })
    await undo.click()
    await says("Undone. You've had it 2 times.")
    await inAccount(['old', 'other'], "the other device's date was taken")

    // It changes between the read and the write: read again, and written once more.
    await startOver()
    await logged()
    server.between = [OTHER]
    await undo.click()
    await says('Undone.')
    assert.deepEqual(ids(), ['old', 'other'], 'written over a date added in between')

    // It changes both times: nothing is written.
    await startOver()
    await logged()
    server.between = [OTHER, THIRD]
    await undo.click()
    await stays('changed twice')
    assert.deepEqual(ids(), ['old', 'mine', 'other', 'third'])

    // No answer, and a refusal.
    for (const [what, fault] of [['no answer', { read: 'down' }], ['refused', { refuse: true }]]) {
      await startOver()
      await logged()
      Object.assign(server, fault)
      await undo.click()
      await stays(what)
      assert.deepEqual(ids(), ['old', 'mine'], what)
    }

    // Rewritten by a build that keeps no ids: which date was this tap's can't be told.
    await startOver()
    await logged()
    stored.set(first, { ...stored.get(first), pours: [OLD, { triedOn: TODAY }] })
    await undo.click()
    await stays("can't tell")
    assert.deepEqual(ids(), ['old', 'unnamed'])

    // No connection: nothing is changed or left to send.
    await startOver()
    await logged()
    await page.context().setOffline(true)
    await undo.click()
    await stays('offline')
    assert.deepEqual(await outbox(page), [])
    const before = sent.length
    await page.context().setOffline(false)
    await later(1500)
    assert.equal(writes(before), 0, 'sent later')
    assert.deepEqual(ids(), ['old', 'mine'])

    // Not sent yet: dropped from the queue, and nothing goes to the account.
    await startOver()
    await page.context().setOffline(true)
    await again.click()
    await says('Saved on this phone.')
    const unsent = sent.length
    await undo.click()
    await says('Undone on this phone.')
    assert.deepEqual(await outbox(page), [])
    stored.set(first, { ...stored.get(first), pours: [OLD, OTHER] })
    await page.reload()
    await page.context().setOffline(false)
    await later(1500)
    assert.equal(writes(unsent), 0, 'an unsent tap was sent')
    assert.deepEqual(ids(), ['old', 'other'])

    // Not sent, with a heart already waiting: the heart still goes, without the date.
    await startOver()
    await close()
    await page.context().setOffline(true)
    await wineCard(page, 'First Wine').locator('.wine-favorite-btn').click()
    await open('First Wine')
    await again.click()
    await says("You've had it 3 times.")
    await undo.click()
    await says('Undone on this phone.')
    assert.deepEqual(await outbox(page), ['upsert First Wine'])
    await page.context().setOffline(false)
    await allSent()
    assert.deepEqual(ids(), ['old'])
    assert.notEqual(stored.get(first).rating_buy_again, rows[0].rating_buy_again, 'the heart was lost')

    // Stored, but the answer lost, so the tap waits too: it leaves both.
    await startOver()
    server.loseSave = true
    await again.click()
    await says("You've had it 3 times.")
    await inAccount(['old', 'mine'], 'stored')
    for (let i = 0; i < 100 && !(await outbox(page)).length; i++) await later(100)
    await undo.click()
    await says('Undone.')
    assert.deepEqual(ids(), ['old'])
    assert.deepEqual(await outbox(page), [], 'the queue would bring it back')

    // While an Undo runs, "Had it again" is refused, and the person's own taps are never called a change.
    await startOver()
    await logged()
    let answer
    server.read = new Promise((resolve) => (answer = resolve))
    await undo.click()
    await says('Undoing…')
    await again.click()
    await says('Still undoing the last one.')
    await tried('3 times')
    answer()
    server.read = null
    await inAccount(['old'], 'undone')
    await tried('2 times')
    await again.click()
    await says("You've had it 3 times.")
    await inAccount(['old', 'mine'], 'tapped again')
    await later(500)
    assert.doesNotMatch(await toast.innerText(), /changed|Couldn't/)

    // A heart tapped while an Undo runs is kept, and doesn't bring the date back.
    await startOver()
    await logged()
    server.read = new Promise((resolve) => (answer = resolve))
    await undo.click()
    await says('Undoing…')
    await close()
    // On a slow line it lands after the Undo, with the date it was sent with: what waits on the phone puts that right.
    let land
    server.holdSave = new Promise((resolve) => (land = resolve))
    await wineCard(page, 'First Wine').locator('.wine-favorite-btn').click()
    await later(500)
    answer()
    server.read = null
    await inAccount(['old'], 'undone')
    await later(500)
    land()
    server.holdSave = null
    await allSent()
    await later(500)
    assert.deepEqual(ids(), ['old'])
    assert.notEqual(stored.get(first).rating_buy_again, rows[0].rating_buy_again, 'the heart was lost')

    // A full phone: nothing about an Undo needs room.
    await startOver()
    await logged()
    await page.evaluate(() => (Storage.prototype.setItem = () => { throw new DOMException('full', 'QuotaExceededError') }))
    await undo.click()
    await says('Undone.')
    assert.deepEqual(ids(), ['old'])

    // "Undone" goes with its sheet.
    await startOver()
    await logged()
    await undo.click()
    await says('Undone.')
    await close()
    await toast.filter({ hasText: 'Undone' }).waitFor({ state: 'detached', timeout: 1500 })

    // So does the Undo message, so it is never over another wine, and with a removed wine.
    await startOver()
    await logged()
    await close()
    await undo.waitFor({ state: 'detached', timeout: 2000 })
    await open('Second Wine')
    assert.equal(await undo.count(), 0, 'Undo over another wine')
    await again.click()
    await undo.waitFor()
    await sheet.getByRole('button', { name: /Delete|Remove/ }).click()
    await page.locator('.confirm-sheet').getByRole('button', { name: 'Remove' }).click()
    await wineCard(page, 'Second Wine').waitFor({ state: 'detached' })
    await undo.waitFor({ state: 'detached', timeout: 2000 })

    // One wine's save fails while another's Undo is up.
    await startOver()
    server.failSave = first
    await again.click()
    await says("You've had it 3 times.")
    await close()
    await open('Second Wine')
    await again.click()
    await undo.waitFor()
    release()
    await page.locator('.cellar-load-error, .load-error-message').first().waitFor({ state: 'attached' })
    await later(500)
    assert.match(await toast.innerText(), /You've had it 3 times\.[\s\S]*Undo/, "the other wine's failure took the Undo")
    // The queue is now sending the first wine again, unanswered: this Undo doesn't wait for it.
    await undo.click()
    await says("Undone. You've had it 2 times.")
  })
}
