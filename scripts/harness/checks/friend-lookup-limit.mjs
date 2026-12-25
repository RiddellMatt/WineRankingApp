import assert from 'node:assert/strict'
import { NOW, USER_ID } from '../backend.mjs'
import { assertClearOfTabBar } from '../index.mjs'
import { looks, tab, withApp } from '../check-helpers.mjs'

export const name = 'friends: names, feed, requests, a friend cellar and the lookup limit message, with only shared profile fields asked for (#593)'

const person = (n) => `33333333-0000-4000-8000-${String(n).padStart(12, '0')}`
const [ALEX, JORDAN, SAM] = [1, 2, 3].map(person)
const PEOPLE = [
  { id: ALEX, display_name: 'Alex Moreau', avatar_url: null, taste_prior: null },
  { id: JORDAN, display_name: 'Jordan Lee', avatar_url: null, taste_prior: null },
  { id: SAM, display_name: 'Sam Okafor', avatar_url: null, taste_prior: null },
]
const friendship = (n, from, to, status) => ({ id: person(10 + n), requester_id: from, addressee_id: to, status, created_at: new Date(NOW).toISOString() })
const FRIENDSHIPS = [friendship(1, USER_ID, ALEX, 'accepted'), friendship(2, JORDAN, USER_ID, 'pending'), friendship(3, USER_ID, SAM, 'pending')]
const WINE = {
  id: person(20), user_id: ALEX, name: 'Barolo', winery: 'Vietti', vintage: 2019, type: 'Red', varietal: 'Nebbiolo', region: 'Piedmont, Italy',
  price: 55, rating: 9, rating_enjoyment: 9, rating_scale: 10, notes: '', tasting_tags: [], with_friend_ids: [], compared_with_ids: [], purchased_at: '',
  tried_on: '2026-06-15', pours: [], photo_urls: [], taste: {}, taste_source: 'typical', status: 'tried', added_at: NOW - 86_400_000,
}
const LIMIT = 'Too many tries. Try again tomorrow.'

export const check = async () => {
  for (const look of looks) {
    const where = Object.values(look).join(' ')
    const othersRead = []
    let lookups = 0
    let answer = { status: 200, body: [] }
    const routes = {
      'GET /rest/v1/friendships': FRIENDSHIPS,
      'POST /rest/v1/rpc/friend_profiles': ({ body }) => ({ status: 200, body: PEOPLE.filter(({ id }) => body.ids.includes(id)) }),
      'POST /rest/v1/rpc/find_profile_by_email': () => (lookups++, answer),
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

      answer = { status: 429, body: { code: 'PT429', message: LIMIT, details: null, hint: null } }
      await send.click()
      await message.filter({ hasText: LIMIT }).waitFor()
      assert.equal(await message.innerText(), LIMIT, where)
      assert.equal(await box.inputValue(), 'nobody@example.com', `${where}: what was typed is kept`)
      assert.equal(lookups, 2, `${where}: not sent again by itself`)
      await message.scrollIntoViewIfNeeded()
      const cut = await message.evaluate((element) => element.scrollWidth > element.clientWidth || element.getBoundingClientRect().right > innerWidth)
      assert.equal(cut, false, `${where}: cut off`)
      await message.evaluate((element) => element.scrollIntoView({ block: 'center' }))
      await assertClearOfTabBar(message)
      if (process.env.HARNESS_SHOTS) await page.screenshot({ path: `${process.env.HARNESS_SHOTS}/limit-${where.replaceAll(' ', '-')}.png` })

      await page.getByRole('button', { name: 'View cellar' }).click()
      await page.getByText('Vietti').first().waitFor()
      if (process.env.HARNESS_SHOTS) await page.screenshot({ path: `${process.env.HARNESS_SHOTS}/cellar-${where.replaceAll(' ', '-')}.png` })
    })
    assert.deepEqual(othersRead, [], `${where}: read someone else's profile row`)
  }
}
