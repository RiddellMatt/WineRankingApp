import assert from 'node:assert/strict'
import { missedMember, scanCard, scanMenuPhoto, startMissed, withApp } from '../check-helpers.mjs'

export const name = "scan: a free or guest account out of AI scans gets the Pro sheet and a card with a way on, and a member's other refusals read as before (#564 gap 2, criterion 4; #775)"

const refuse = (status, code, error) => ({ status, body: { error, code, remaining: 0 } })
const OUT = "You've used your free AI scans. Decanti Pro includes 30 menu and shelf scans a month."

export const check = async () => {
  await Promise.all([
    ...['guest', 'free'].flatMap((account) => ['menu', 'shelf'].map((mode) => withApp({
      account,
      routes: {
        // This phone still counts free scans; the server says they are gone.
        'HEAD /rest/v1/menu_scan_usage': () => ({ status: 200, headers: { 'content-range': '*/0' }, body: '' }),
        'POST /functions/v1/scan-menu': () => refuse(403, 'pro_required', OUT),
      },
    }, async (page) => {
      const where = `${account}, ${mode}`
      await scanMenuPhoto(page, mode)
      await page.locator('.pro-paywall').waitFor()
      assert.deepEqual(await scanCard(page).locator('p').allInnerTexts(), ['No free AI scans left', OUT], where)
      assert.deepEqual(await scanCard(page).locator('button').allInnerTexts(), mode === 'menu' ? ['Use basic scan', 'Go Pro'] : ['Go Pro'], where)
    }))),
    ...[
      ['No AI scans left this month', refuse(429, 'quota_exceeded', "You've used all 30 AI menu and shelf scans this month.")],
      ['Scans are paused for now', refuse(429, 'rate_limited', "You've scanned a lot today. Try again tomorrow.")],
    ].map(([title, answer]) => missedMember({ extraRoutes: { 'POST /functions/v1/scan-menu': () => answer } }, async (page, store) => {
      await startMissed(page, store)
      await scanMenuPhoto(page, 'menu')
      await scanCard(page).waitFor()
      assert.deepEqual(await scanCard(page).locator('p').allInnerTexts(), [title, answer.body.error])
      assert.equal(await scanCard(page).getByRole('button').count(), 0, title)
    })),
    missedMember({}, async (page, store) => {
      await startMissed(page, store)
      await page.context().setOffline(true)
      await scanMenuPhoto(page, 'menu')
      await scanCard(page).waitFor()
      assert.match(await scanCard(page).innerText(), /^You're offline\s+AI menu scans need a connection\./)
    }),
  ])
}
