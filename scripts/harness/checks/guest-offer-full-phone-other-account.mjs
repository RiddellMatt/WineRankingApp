import assert from 'node:assert/strict'
import { SECOND_USER_ID } from '../backend.mjs'
import { BUSY, GUEST_COPY, broughtNames, guestOffer, later, offerButton, offerGone, savedUser, tab, withGuestOffer } from '../check-helpers.mjs'

export const name = 'guest offer: on a full phone the wines stay the first account\'s after a restart, and another account is never offered them (#946)'

const OTHER = '77777777-7777-4777-8777-777777777777'
const photo = `data:image/jpeg;base64,${'A'.repeat(4000)}`

/** The phone fills up just as the offer is saved, leaving room for `spare` more characters. */
const fillAtTheOffer = (page, spare) =>
  page.evaluate(([copy, left]) => {
    const save = Storage.prototype.setItem
    Storage.prototype.setItem = function (key, value) {
      if (key === copy && value.includes('"offeredTo"') && localStorage.getItem('filler') === null) {
        let kept = ''
        for (let size = 1 << 22; size >= 1; size = Math.floor(size / 2)) {
          for (;;) {
            try {
              save.call(localStorage, 'filler', kept + 'x'.repeat(size))
              kept += 'x'.repeat(size)
            } catch {
              break
            }
          }
        }
        save.call(localStorage, 'filler', kept.slice(left))
      }
      return save.call(this, key, value)
    }
  }, [GUEST_COPY, spare])

async function restart(page) {
  await page.reload()
  await page.locator('.tabs-dock').waitFor()
  await later(2500)
}

/** Restarts the app signed in to another account, runs `run`, and puts the first one's session back. */
async function asOther(page, run) {
  const [key, first] = await page.evaluate(() => {
    const found = Object.keys(localStorage).find((each) => localStorage.getItem(each)?.includes('refresh_token'))
    return [found, localStorage.getItem(found)]
  })
  const session = JSON.parse(first.replaceAll(SECOND_USER_ID, OTHER))
  const [head, claims, signature] = session.access_token.split('.')
  session.access_token = [head, Buffer.from(Buffer.from(claims, 'base64url').toString().replaceAll(SECOND_USER_ID, OTHER)).toString('base64url'), signature].join('.')
  const path = /auth\/v1\/(user|token)/
  const asThem = (route) => (route.request().method() === 'OPTIONS'
    ? route.fallback()
    : route.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: route.request().url().includes('/user') ? session.user : session }))
  await page.context().route(path, asThem)
  await page.evaluate(([at, value]) => localStorage.setItem(at, value), [key, JSON.stringify(session)])
  await restart(page)
  assert.equal(await savedUser(page), OTHER)
  await run()
  await page.context().unroute(path, asThem)
  await page.evaluate(([at, value]) => localStorage.setItem(at, value), [key, first])
}

export const check = async () => {
  for (const { cellar, button, how } of [
    { cellar: 3, button: 'Add 2 wines', how: 'tab' },
    { cellar: 3, button: 'Add 2 wines', how: 'refused' },
    { cellar: 19, button: 'Bring 1', how: 'refused' },
    { cellar: 19, button: 'Go Pro, bring all', how: 'refused' },
    { cellar: 20, button: 'Go Pro, bring all', how: 'held' },
    { cellar: 20, button: 'Keep for later', how: 'held' },
  ]) {
    // The tightest phone for every button; the unit tests go through the other amounts.
    for (const photos of how === 'held' ? [[photo]] : [[photo], []]) {
      for (const spare of how === 'tab' ? [0, 80] : [0]) {
        const at = `${button}, ${how}, ${photos.length} photos, room for ${spare}`
        const prepare = (_account, page) => fillAtTheOffer(page, spare)
        await withGuestOffer({ cellar, guest: [['Mine 1', { photo_urls: photos }], 'Mine 2'], prepare }, async (page, account, everyWine) => {
          if (how === 'tab') await tab(page, 'Cellar')
          else {
            if (how === 'refused') account.before = ({ method }) => (method === 'POST' ? BUSY : undefined)
            await offerButton(page, button).click()
            if (how === 'refused') await page.locator('.toast').filter({ hasText: "Couldn't upload your wines" }).first().waitFor({ timeout: 10_000 })
            else await later(1000)
          }
          account.before = undefined
          await asOther(page, async () => {
            assert.equal(await guestOffer(page).count(), 0, `${at}: the other account is offered them`)
            assert.deepEqual(broughtNames(account), [], at)
          })
          account.pro()
          await restart(page)
          if (await guestOffer(page).count()) {
            await guestOffer(page).getByRole('button', { name: /^Add / }).click()
            await offerGone(page)
          }
          await everyWine(['Mine 1', 'Mine 2'])
          assert.equal(account.all().find((row) => row.name === 'Mine 1').photo_urls.length, photos.length, `${at}: its photo`)
        })
      }
    }
  }
}
