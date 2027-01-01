import assert from 'node:assert/strict'
import { NOW, USER_ID, withRows, wineRow } from '../backend.mjs'
import { later, looks, outbox, recordData, withApp, wineCard } from '../check-helpers.mjs'

export const name = '"Had it again" on a wine\'s details says so at once, and its Undo puts back exactly the dates that were there, online, offline and after a second tap; once the form opens the dates are the person\'s own, and Undo goes (#1015)'

/** The phone's day, as the app dates a tap. */
const TODAY = new Date(NOW).toLocaleDateString('en-CA', { timeZone: 'America/New_York' })
/** One date of theirs is today's too: it has to stay. */
const THEIRS = [{ triedOn: '2026-05-01' }, { triedOn: TODAY }]
const rows = [
  { ...wineRow(0, 'tried', USER_ID, NOW), name: 'Dated Barolo', pours: THEIRS, rating: 8.25, rating_value: 7, rating_buy_again: 10 },
  { ...wineRow(1, 'tried', USER_ID, NOW), name: 'Once Only', pours: [] },
]

export const check = async () => {
  await Promise.all(looks.filter(({ theme }) => theme === 'red').map(async (look) => {
    const where = Object.values(look).join(' ')
    const stored = new Map(rows.map((row) => [row.id, row]))
    let slow = null
    const routes = {
      'GET /rest/v1/wines': ({ url }) => {
        const one = url.searchParams.get('id')?.match(/^eq\.(.+)$/)?.[1]
        return withRows({ status: 200 }, one ? [stored.get(one)] : [...stored.values()])
      },
      'POST /rest/v1/wines': async ({ body }) => {
        if (slow) await slow
        for (const row of [body].flat()) stored.set(row.id, { ...stored.get(row.id), ...row })
        return undefined
      },
      'PATCH /rest/v1/wines': ({ url, body }) => {
        const id = url.searchParams.get('id').slice(3)
        stored.set(id, { ...stored.get(id), ...body })
        return undefined
      },
    }
    await withApp({ ...look, account: 'pro', tabBar: 'ios', routes }, async (page) => {
      const sheet = page.locator('.wine-detail-sheet')
      const toast = page.locator('.toast')
      const undo = toast.getByRole('button', { name: 'Undo' })
      const again = sheet.getByRole('button', { name: 'Had it again' })
      const says = (words) => toast.filter({ hasText: words }).waitFor({ timeout: 4000 })
      const tried = (words) => sheet.locator('.wine-record-row', { hasText: 'Tried' }).filter({ hasText: words }).waitFor({ timeout: 4000 })
      const open = async (wine) => {
        await wineCard(page, wine).locator('.wine-main').click()
        await sheet.waitFor()
      }
      const inAccount = async (id, pours, what) => {
        const dates = () => JSON.stringify(stored.get(id).pours.map(({ triedOn }) => ({ triedOn })))
        for (let i = 0; i < 100 && dates() !== JSON.stringify(pours); i++) await later(100)
        assert.equal(dates(), JSON.stringify(pours), `${where}: ${what}`)
      }
      const [dated, once] = rows.map((row) => row.id)
      const sent = recordData(page)

      await open('Dated Barolo')
      await again.click()
      await says("Logged. You've had it 4 times.")
      await tried('4 times')
      // The button the message is about, and Undo itself, can both be reached.
      const [message, footer, button] = await Promise.all([toast, sheet.locator('.wine-detail-footer'), undo].map((part) => part.boundingBox()))
      assert.ok(message.y + message.height <= footer.y + 1, `${where}: the message covers the buttons`)
      assert.ok(button.height >= 44 && button.width >= 44, `${where}: Undo is ${button.width}x${button.height}`)
      if (process.env.HARNESS_SHOTS) await page.screenshot({ path: `${process.env.HARNESS_SHOTS}/had-it-again-${where.replaceAll(' ', '-')}.png` })
      await inAccount(dated, [...THEIRS, { triedOn: TODAY }], 'logged')
      await undo.click()
      await says("Undone. You've had it 3 times.")
      await tried('3 times')
      await inAccount(dated, THEIRS, 'undone')
      for (const [key, value] of Object.entries(rows[0])) {
        if (['notes', 'rating', 'rating_enjoyment', 'rating_value', 'rating_buy_again', 'tried_on', 'name'].includes(key)) assert.deepEqual(stored.get(dated)[key], value, `${where}: ${key} after Undo`)
      }

      // Twice: Undo takes the last one back, not both.
      await again.click()
      await says('4 times')
      await again.click()
      await says('5 times')
      await undo.click()
      await says("Undone. You've had it 4 times.")
      await inAccount(dated, [...THEIRS, { triedOn: TODAY }], 'one of two')
      await page.keyboard.press('Escape')

      // A slow server: said at once. Undo tapped before the answer waits for it, and says so.
      await open('Once Only')
      let answer
      slow = new Promise((resolve) => (answer = resolve))
      await again.click()
      await says("You've had it 2 times.")
      await undo.click()
      await says('Undoing…')
      await tried('2 times')
      slow = null
      answer()
      await says("Undone. You've had it once.")
      await tried('Once')
      await inAccount(once, [], 'undone before the answer')
      await later(800)
      assert.deepEqual(stored.get(once).pours, [], `${where}: the late answer brought it back`)
      await tried('Once')

      // Once the form is open the dates are theirs to change.
      await again.click()
      await says("You've had it 2 times.")
      await sheet.locator('.wine-detail-edit').click()
      await page.locator('.wine-form-modal').waitFor()
      await undo.waitFor({ state: 'detached', timeout: 4000 })
      await page.locator('.wine-form-modal').getByRole('button', { name: 'Close' }).click()
      await open('Once Only')
      await tried('2 times')
      assert.equal(await undo.count(), 0, `${where}: Undo came back`)
      await inAccount(once, [{ triedOn: TODAY }], 'kept')
      await page.keyboard.press('Escape')

      // Offline, through a force-close.
      const before = stored.get(dated).pours.map(({ triedOn }) => ({ triedOn }))
      await page.context().setOffline(true)
      await open('Dated Barolo')
      await again.click()
      await says("Saved on this phone. You've had it 5 times.")
      await undo.click()
      await says("Undone on this phone. You've had it 4 times.")
      await tried('4 times')
      assert.deepEqual(await outbox(page), [], `${where}: nothing of the tap is left to send`)
      const writes = sent.length
      await page.reload()
      await page.context().setOffline(false)
      for (let i = 0; i < 100 && (await outbox(page)).length; i++) await later(100)
      assert.equal(sent.slice(writes).filter(({ what }) => /^(POST|PATCH) .*\/wines$/.test(what)).length, 0, `${where}: an unsent tap that was undone was sent`)
      await inAccount(dated, before, 'undone offline')
      await open('Dated Barolo')
      await tried('4 times')
    })
  }))
}
