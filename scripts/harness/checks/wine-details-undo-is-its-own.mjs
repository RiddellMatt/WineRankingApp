import assert from 'node:assert/strict'
import { NOW, USER_ID, withRows, wineRow } from '../backend.mjs'
import { later, outbox, withApp, wineCard } from '../check-helpers.mjs'

export const name = 'The Undo of "Had it again" stays with its own wine\'s sheet, another wine\'s failed save leaves it alone, and it takes only the date its tap added from what the account holds by then, or none and says so, offline too (#1015)'

const TODAY = new Date(NOW).toLocaleDateString('en-CA', { timeZone: 'America/New_York' })
const OLD = { triedOn: '2026-05-01' }
/** What another phone logged the same day. */
const OTHER = { triedOn: TODAY, id: 'another-device' }
const rows = ['First Wine', 'Second Wine'].map((name, i) => ({ ...wineRow(i, 'tried', USER_ID, NOW), name, pours: [OLD] }))
const CHANGED = 'The dates for “First Wine” have changed since, so none was removed.'

export const check = async () => {
  const stored = new Map()
  /** Saves of this wine wait, then fail. Reads of it for an Undo fail this many times. */
  let failing = null
  let release
  let readsToFail = 0
  const routes = {
    'GET /rest/v1/wines': ({ url }) => {
      if (url.searchParams.get('id')?.startsWith('in.') && readsToFail-- > 0) return { status: 500, body: { message: 'down' } }
      return withRows({ status: 200 }, [...stored.values()])
    },
    'POST /rest/v1/wines': ({ body }) => {
      const sent = [body].flat()
      if (sent.some((row) => row.id === failing)) return new Promise((resolve) => (release = () => resolve({ status: 500, body: { message: 'down' } })))
      for (const row of sent) stored.set(row.id, { ...stored.get(row.id), ...row })
      return undefined
    },
    'PATCH /rest/v1/wines': ({ url, body }) => {
      const id = url.searchParams.get('id').slice(3)
      stored.set(id, { ...stored.get(id), ...body })
      return undefined
    },
  }
  const [first, second] = rows.map((row) => row.id)
  for (const row of rows) stored.set(row.id, row)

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
    const ids = () => pours().map((pour) => (pour.triedOn === OLD.triedOn ? 'old' : pour.id === OTHER.id ? 'other' : pour.id ? 'mine' : 'unnamed'))
    const inAccount = async (expected, what) => {
      for (let i = 0; i < 300 && String(ids()) !== String(expected); i++) await later(100)
      assert.deepEqual(ids(), expected, what)
    }
    const waiting = () => page.evaluate((id) => JSON.parse(localStorage.getItem(`decanti.pour-undos.v1.${id}`) ?? '[]').length, USER_ID)
    const allSent = async () => {
      for (let i = 0; i < 300 && ((await waiting()) || (await outbox(page)).length); i++) await later(100)
      assert.equal(await waiting(), 0, 'no Undo waits')
    }
    const logged = async () => {
      await again.click()
      await says("You've had it 3 times.")
      await inAccount(['old', 'mine'], 'logged')
    }
    const startOver = async () => {
      await allSent()
      stored.set(first, rows[0])
      await page.reload()
      await wineCard(page, 'First Wine').waitFor()
    }

    // Another device added a date since: it stays, and shows.
    await open('First Wine')
    await logged()
    stored.set(first, { ...stored.get(first), pours: [...pours(), OTHER] })
    await undo.click()
    await inAccount(['old', 'other'], "the other device's date was taken")
    await tried('3 times')

    // Rewritten by a build that keeps no ids: which date was this tap's can't be told.
    await startOver()
    await open('First Wine')
    await logged()
    stored.set(first, { ...stored.get(first), pours: [OLD, { triedOn: TODAY }, { triedOn: TODAY }] })
    await undo.click()
    await says(CHANGED)
    await tried('4 times')
    assert.deepEqual(ids(), ['old', 'unnamed', 'unnamed'])

    // Written over by a phone that never saw the tap.
    await startOver()
    await open('First Wine')
    await logged()
    stored.set(first, { ...stored.get(first), pours: [OLD, OTHER] })
    await undo.click()
    await says(CHANGED)
    await tried('3 times')
    assert.deepEqual(ids(), ['old', 'other'])

    // The account doesn't answer the Undo at first: it is sent again.
    await startOver()
    await open('First Wine')
    await logged()
    readsToFail = 1
    await undo.click()
    await says('Undone on this phone.')
    await tried('2 times')
    await inAccount(['old'], 'not sent again')

    // The message goes with its sheet, so it is never over another wine, and with a removed wine.
    await startOver()
    await open('First Wine')
    await logged()
    await close()
    await undo.waitFor({ state: 'detached', timeout: 2000 })
    await open('Second Wine')
    assert.equal(await undo.count(), 0, 'Undo over another wine')
    await close()
    await open('Second Wine')
    await again.click()
    await undo.waitFor()
    await sheet.getByRole('button', { name: /Delete|Remove/ }).click()
    await page.locator('.confirm-sheet').getByRole('button', { name: 'Remove' }).click()
    await wineCard(page, 'Second Wine').waitFor({ state: 'detached' })
    await undo.waitFor({ state: 'detached', timeout: 2000 })
    stored.set(second, rows[1])

    // One wine's save fails while another's Undo is up.
    await startOver()
    failing = first
    await open('First Wine')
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
    failing = null
    await undo.click()
    await says("Undone. You've had it 2 times.")
    await close()
    stored.set(second, rows[1])

    // Offline, both tap and Undo: another device's date, added meanwhile, is not written over.
    await startOver()
    await page.context().setOffline(true)
    await open('First Wine')
    await again.click()
    await says('Saved on this phone.')
    await undo.click()
    await says('Undone on this phone.')
    stored.set(first, { ...stored.get(first), pours: [OLD, OTHER] })
    await page.reload()
    await page.context().setOffline(false)
    await allSent()
    await later(1000)
    assert.deepEqual(ids(), ['old', 'other'])

    // A heart already waiting: it still goes, without the undone date.
    await startOver()
    await page.context().setOffline(true)
    await wineCard(page, 'First Wine').locator('.wine-favorite-btn').click()
    await open('First Wine')
    await again.click()
    await says("You've had it 3 times.")
    await undo.click()
    await says('Undone on this phone.')
    assert.deepEqual(await outbox(page), ['upsert First Wine'])
    await page.reload()
    await page.context().setOffline(false)
    await allSent()
    assert.deepEqual(ids(), ['old'])
    assert.notEqual(stored.get(first).rating_buy_again, rows[0].rating_buy_again, 'the heart was lost')

    // The tap had arrived, the Undo is made offline and sent after a restart.
    await startOver()
    await open('First Wine')
    await logged()
    await page.context().setOffline(true)
    await undo.click()
    await says('Undone on this phone.')
    await tried('2 times')
    stored.set(first, { ...stored.get(first), pours: [...pours(), OTHER] })
    await page.reload()
    await page.context().setOffline(false)
    await inAccount(['old', 'other'], 'sent later')
    await allSent()
    await open('First Wine')
    await tried('3 times')
  })
}
