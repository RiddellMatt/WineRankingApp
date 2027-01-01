import assert from 'node:assert/strict'
import { NOW, USER_ID } from '../backend.mjs'
import { assertClearOfTabBar } from '../index.mjs'
import { looks, tab, withApp } from '../check-helpers.mjs'

export const name = 'friends: names, feed, requests, the typed address on a sent one, cancelling it, a friend cellar and the lookup limit and waiting requests (#614) messages, with only shared profile fields asked for (#593)'

const person = (n) => `33333333-0000-4000-8000-${String(n).padStart(12, '0')}`
const [ALEX, JORDAN, SAM, OTHER_SAM] = [1, 2, 3, 4].map(person)
const PEOPLE = [
  { id: ALEX, display_name: 'Alex Moreau', avatar_url: null, taste_prior: null },
  { id: JORDAN, display_name: 'Jordan Lee', avatar_url: null, taste_prior: null },
  { id: SAM, display_name: 'Sam Okafor', avatar_url: null, taste_prior: null },
  { id: OTHER_SAM, display_name: 'Sam Okafor', avatar_url: null, taste_prior: null },
]
const friendship = (n, from, to, status) => ({ id: person(10 + n), requester_id: from, addressee_id: to, status, created_at: new Date(NOW).toISOString() })
const FRIENDSHIPS = [friendship(1, USER_ID, ALEX, 'accepted'), friendship(2, JORDAN, USER_ID, 'pending'), friendship(3, USER_ID, SAM, 'pending')]
const WINE = {
  id: person(20), user_id: ALEX, name: 'Barolo', winery: 'Vietti', vintage: 2019, type: 'Red', varietal: 'Nebbiolo', region: 'Piedmont, Italy',
  price: 55, rating: 9, rating_enjoyment: 9, rating_scale: 10, notes: '', tasting_tags: [], with_friend_ids: [], compared_with_ids: [], purchased_at: '',
  tried_on: '2026-06-15', pours: [], photo_urls: [], taste: {}, taste_source: 'typical', status: 'tried', added_at: NOW - 86_400_000,
}
const TYPED = 'sam.okafor.the.second@a-long-company-name.example.com'
const LIMIT = 'Too many tries. Try again tomorrow.'
const WAITING = 'You have a lot of requests waiting. Cancel some, then try again.'

export const check = async () => {
  for (const look of looks) {
    const where = Object.values(look).join(' ')
    const othersRead = []
    let lookups = 0
    let friendships = FRIENDSHIPS
    let cancelFails = false
    let reloadFails = false
    let tooManyWaiting = false
    let answer = { status: 200, body: { profile: null } }
    const routes = {
      'GET /rest/v1/friendships': () => (reloadFails ? { status: 500, body: { message: 'down' } } : { status: 200, body: friendships }),
      'POST /rest/v1/friendships': ({ body }) => {
        if (tooManyWaiting) return { status: 429, body: { code: 'PT429', message: 'server words', details: null, hint: null } }
        const sent = friendship(4, body.requester_id, body.addressee_id, 'pending')
        friendships = [...friendships, sent]
        return { status: 201, body: { id: sent.id } }
      },
      'DELETE /rest/v1/friendships': ({ url }) => {
        if (cancelFails) return { status: 500, body: { message: 'down' } }
        friendships = friendships.filter(({ id }) => url.searchParams.get('id') !== `eq.${id}`)
        return { status: 204, body: '' }
      },
      'POST /rest/v1/rpc/friend_profiles': ({ body }) => ({ status: 200, body: PEOPLE.filter(({ id }) => body.ids.includes(id)) }),
      'POST /functions/v1/find-friend': () => (lookups++, answer),
      'GET /rest/v1/wines': ({ url }) => (url.searchParams.get('user_id')?.includes(ALEX) ? { status: 200, body: [WINE] } : undefined),
      'GET /rest/v1/profiles': ({ url }) => {
        if (url.searchParams.get('id') !== `eq.${USER_ID}`) othersRead.push(url.search)
        return undefined
      },
    }
    await withApp({ ...look, account: 'free', tabBar: 'ios', routes }, async (page) => {
      await tab(page, 'Social')
      const feed = page.locator('.activity-item', { hasText: 'Barolo' })
      await feed.first().waitFor()
      assert.match(await feed.first().innerText(), /Alex Moreau tried Barolo 2019/, where)

      await page.getByRole('button', { name: /^Friends/ }).first().click()
      const lists = page.locator('.friends-list')
      await lists.first().waitFor()
      assert.deepEqual(await page.locator('.friends-name').allInnerTexts(), ['Jordan Lee', 'Sam Okafor', 'Alex Moreau'], where)

      const box = page.getByPlaceholder('friend@example.com')
      const send = page.getByRole('button', { name: 'Send request' })
      const message = page.locator('.friends-add .form-error')
      await box.fill('nobody@example.com')
      await send.click()
      await message.filter({ hasText: 'No account found with that email.' }).waitFor()

      // Scrolled only far enough to see "Send request": the reply under it brings itself into view.
      const sendSeesReply = async (words) => {
        await send.evaluate((element) => element.scrollIntoView({ block: 'end' }))
        await send.click()
        await message.filter({ hasText: words }).waitFor()
        // Past the smooth scroll.
        await page.waitForTimeout(600)
        await assertClearOfTabBar(message)
        if (process.env.HARNESS_SHOTS) await page.screenshot({ path: `${process.env.HARNESS_SHOTS}/sent-${words === LIMIT ? 'limit' : 'waiting'}-${where.replaceAll(' ', '-')}.png` })
      }
      answer = { status: 429, body: { error: LIMIT, code: 'rate_limited' } }
      await sendSeesReply(LIMIT)
      assert.equal(await message.innerText(), LIMIT, where)
      assert.equal(await box.inputValue(), 'nobody@example.com', `${where}: what was typed is kept`)
      assert.equal(lookups, 2, `${where}: not sent again by itself`)
      const readable = async (shot) => {
        await message.scrollIntoViewIfNeeded()
        const cut = await message.evaluate((element) => element.scrollWidth > element.clientWidth || element.getBoundingClientRect().right > innerWidth)
        assert.equal(cut, false, `${where}: cut off`)
        await message.evaluate((element) => element.scrollIntoView({ block: 'center' }))
        await assertClearOfTabBar(message)
        if (process.env.HARNESS_SHOTS) await page.screenshot({ path: `${process.env.HARNESS_SHOTS}/${shot}-${where.replaceAll(' ', '-')}.png` })
      }
      await readable('limit')

      tooManyWaiting = true
      answer = { status: 200, body: { profile: PEOPLE[3] } }
      await sendSeesReply(WAITING)
      assert.equal(await message.innerText(), WAITING, where)
      assert.equal(await box.inputValue(), 'nobody@example.com', `${where}: what was typed is kept`)
      await readable('waiting')
      tooManyWaiting = false

      // Two people with one name: only the address typed here tells them apart.
      const pending = page.locator('.friends-section', { hasText: 'Pending sent' }).locator('.friends-row')
      answer = { status: 200, body: { profile: PEOPLE[3] } }
      await box.fill(TYPED)
      await send.click()
      await page.getByText('Friend request sent to Sam Okafor.').waitFor()
      const second = pending.filter({ hasText: TYPED })
      await second.waitFor()
      assert.equal(await pending.count(), 2, where)
      assert.equal(await pending.locator('.friends-email').count(), 1, `${where}: the one sent elsewhere has its name alone`)
      const spills = await pending.evaluateAll((rows) => rows.some((row) => row.scrollWidth > row.clientWidth || [...row.querySelectorAll('*')].some((child) => child.getBoundingClientRect().right > row.getBoundingClientRect().right + 0.5)))
      assert.equal(spills, false, `${where}: something passes the edge of the card`)
      await second.evaluate((element) => element.scrollIntoView({ block: 'center' }))
      if (process.env.HARNESS_SHOTS) await page.screenshot({ path: `${process.env.HARNESS_SHOTS}/pending-${where.replaceAll(' ', '-')}.png` })

      const dialog = page.getByRole('alertdialog')
      const cancel = second.getByRole('button', { name: 'Cancel' })
      await cancel.click()
      await dialog.waitFor()
      assert.equal(await dialog.getByRole('heading').innerText(), 'Cancel your request to Sam Okafor?', where)
      assert.deepEqual(await dialog.getByRole('button').allInnerTexts(), ['Cancel request', 'Keep request'], where)
      if (process.env.HARNESS_SHOTS) await page.screenshot({ path: `${process.env.HARNESS_SHOTS}/cancel-${where.replaceAll(' ', '-')}.png` })
      await dialog.getByRole('button', { name: 'Keep request' }).click()
      await dialog.waitFor({ state: 'detached' })
      assert.equal(friendships.length, 4, where)
      // A cancel that fails on the lowest row says so where it can be seen.
      const stored = () => page.evaluate(() => localStorage.getItem('decanti.friend-request-addresses.v1'))
      const sentLine = page.getByText('Friend request sent to Sam Okafor.')
      const failure = page.getByRole('alert').filter({ hasText: "Couldn't cancel the request." })
      cancelFails = true
      await second.evaluate((element) => element.scrollIntoView({ block: 'center' }))
      await cancel.click()
      await dialog.getByRole('button', { name: 'Cancel request' }).click()
      await failure.waitFor()
      await dialog.waitFor({ state: 'detached' })
      // Past its way in.
      await page.waitForTimeout(400)
      const seen = await failure.evaluate((element) => {
        const box = element.getBoundingClientRect()
        return box.top >= 0 && box.bottom <= innerHeight && element.contains(document.elementFromPoint(box.left + 8, box.top + box.height / 2))
      })
      assert.equal(seen, true, `${where}: the failure is out of sight`)
      await assertClearOfTabBar(failure)
      assert.equal(await second.count(), 1, `${where}: the row stays`)
      assert.equal(await sentLine.count(), 1, `${where}: still sent`)
      assert.ok((await stored()).includes(TYPED), `${where}: still remembered`)
      if (process.env.HARNESS_SHOTS) await page.screenshot({ path: `${process.env.HARNESS_SHOTS}/cancel-failed-${where.replaceAll(' ', '-')}.png` })

      // The retry works: neither old line stays, nor the address, even if the list can't be read again.
      cancelFails = false
      reloadFails = true
      await cancel.click()
      await dialog.getByRole('button', { name: 'Cancel request' }).click()
      await second.waitFor({ state: 'detached' })
      await dialog.waitFor({ state: 'detached' })
      await failure.waitFor({ state: 'detached', timeout: 1500 })
      await sentLine.waitFor({ state: 'detached' })
      assert.equal(await stored(), null, `${where}: the address is forgotten`)
      assert.deepEqual(friendships, FRIENDSHIPS, `${where}: only that request`)
      reloadFails = false

      // Accepted on their side: forgotten when the list is next read.
      await box.fill(TYPED)
      await send.click()
      await second.waitFor()
      assert.ok((await stored()).includes(TYPED), where)
      friendships = friendships.map((row) => (row.addressee_id === OTHER_SAM ? { ...row, status: 'accepted' } : row))
      await tab(page, 'Cellar')
      await tab(page, 'Social')
      await page.getByRole('button', { name: /^Friends/ }).first().click()
      await page.getByRole('button', { name: 'View cellar' }).nth(1).waitFor()
      await page.waitForFunction(() => localStorage.getItem('decanti.friend-request-addresses.v1') === null)
      friendships = FRIENDSHIPS
      await tab(page, 'Cellar')
      await tab(page, 'Social')
      await page.getByRole('button', { name: /^Friends/ }).first().click()
      await page.getByRole('button', { name: 'View cellar' }).nth(1).waitFor({ state: 'detached' })

      // A friend is still removed with the words for a friend.
      await page.getByRole('button', { name: 'Remove or block Alex Moreau' }).click()
      await page.getByRole('menuitem', { name: 'Remove friend' }).click()
      await dialog.waitFor()
      assert.equal(await dialog.getByRole('heading').innerText(), 'Remove this friend?', where)
      await dialog.getByRole('button', { name: 'Cancel' }).click()
      await dialog.waitFor({ state: 'detached' })

      await page.getByRole('button', { name: 'View cellar' }).click()
      await page.getByText('Vietti').first().waitFor()
      if (process.env.HARNESS_SHOTS) await page.screenshot({ path: `${process.env.HARNESS_SHOTS}/cellar-${where.replaceAll(' ', '-')}.png` })
    })
    assert.deepEqual(othersRead, [], `${where}: read someone else's profile row`)
  }
}
