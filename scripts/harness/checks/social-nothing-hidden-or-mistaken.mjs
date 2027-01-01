import assert from 'node:assert/strict'
import { NOW, USER_ID } from '../backend.mjs'
import { looks, tab, withApp } from '../check-helpers.mjs'

export const name = "social: a post you are tagged in or notified about never folds; two wines that only share a name are never compared; Decanti's own 'Saved from' line is no longer shown as a friend's words; menus, reactions, saving and the marked wine (#1018)"

const id = (n) => `44444444-0000-4000-8000-${String(n).padStart(12, '0')}`
const [MAYA, THEO, LONG] = [1, 2, 3].map(id)
const LONG_NAME = 'Alexandria Montgomery-Vanterpool'
const PEOPLE = [[MAYA, 'Maya Chen'], [THEO, 'Theo Hughes'], [LONG, LONG_NAME]].map(([person, display_name]) => ({ id: person, display_name, avatar_url: null, taste_prior: null }))
const DAY = 86_400_000
let made = 100
const wine = (user_id, title, winery, vintage, rating, daysAgo, extra = {}) => ({
  id: id(made++), user_id, name: title, winery, vintage, type: 'Red', varietal: '', region: '', price: null, glass_price: null, bottle_price: null,
  rating, rating_enjoyment: rating, rating_value: null, rating_buy_again: null, rating_scale: 10, notes: '', tasting_tags: [], with_friend_ids: [], compared_with_ids: [],
  purchased_at: '', tried_on: null, pours: [], photo_urls: [], taste: {}, taste_source: 'typical', status: 'tried', added_at: NOW - daysAgo * DAY, ...extra,
})
const YOURS = [
  wine(USER_ID, 'House Red', '', null, 8.5, 30),
  wine(USER_ID, 'Pinot Noir Reserve', '', 2020, 9, 31),
  wine(USER_ID, 'Cabernet Sauvignon', 'Exemple Oak', 2018, 9, 32, { region: 'Napa Valley' }),
  wine(USER_ID, 'Chateau Exemple', 'Chateau Exemple', 2016, 9, 33, { region: 'Bordeaux' }),
  wine(USER_ID, 'Cuvée Lanterne', 'Domaine Exemple', 2019, 0, 34),
  wine(USER_ID, 'Cuvée Boussole', 'Domaine Exemple', 2019, 0, 35),
]
const LINE = "Saved from Theo Hughes's cellar"
const tagged = { with_friend_ids: [USER_ID] }
// One dinner, then a badge and a journey from the same friend: eleven posts in a row.
const DINNER = [
  ...['Rosso Uno', 'Rosso Due', 'Rosso Tre', 'Rosso Quattro'].map((title, n) => wine(THEO, title, 'Cantina Esempio', 2020, 7, 1 + n / 100)),
  ...['Faye Rosso', 'Faye Bianco', 'Faye Rosato'].map((title, n) => wine(THEO, title, 'Cantina Esempio', 2020, 7, 1.1 + n / 100, tagged)),
  ...['Rosso Cinque', 'Rosso Sei'].map((title, n) => wine(THEO, title, 'Cantina Esempio', 2020, 7, 1.3 + n / 100)),
]
const EVENTS = [
  { id: id(900), user_id: THEO, event_type: 'badge_unlock', created_at: new Date(NOW - 1.2 * DAY).toISOString(), payload: { badge_id: 'explorer', badge_title: 'Grape Explorer', badge_icon: '🍇', tier: 'silver', previous_tier: 'bronze' } },
  { id: id(901), user_id: THEO, event_type: 'journey_complete', created_at: new Date(NOW - 1.25 * DAY).toISOString(), payload: { journey_id: 'italy', journey_title: 'Italian Journey', journey_icon: '🇮🇹' } },
]
const notice = (n, type, payload) => ({ id: id(950 + n), recipient_id: USER_ID, actor_id: THEO, type, payload, read_at: null, created_at: new Date(NOW - DAY).toISOString() })
const NOTICES = [
  notice(1, 'wine_with_friend', { wine_id: DINNER[6].id, wine_name: 'Faye Rosato', winery: 'Cantina Esempio' }),
  notice(2, 'friend_badge_unlock', EVENTS[0].payload),
  notice(3, 'friend_journey_complete', EVENTS[1].payload),
]
const MAYAS = [
  wine(MAYA, 'Cuvée Phare', 'Domaine Exemple', 2021, 9.5, 0.1, { notes: `${LINE}\nThe one I keep telling everyone about.` }),
  wine(MAYA, 'House Red', '', null, 3, 0.2),
  wine(MAYA, 'Pinot Noir Reserve', '', 2020, 3.25, 0.3),
]
const MORE_OF_MAYAS = [
  wine(MAYA, 'Cabernet Sauvignon', 'Exemple Oak', 2018, 4, 2, { region: 'Alexander Valley' }),
  wine(MAYA, 'Château Exemple', 'Château Exemple', 2016, 5, 2.1, { region: 'Bordeaux, France' }),
  wine(MAYA, 'Cuvée Lanterne', 'Domaine Exemple', 2019, 7, 2.2, { notes: `Smoky.\n\n${LINE}` }),
  wine(MAYA, 'Cuvée Boussole', 'Domaine Exemple', null, 7, 2.3, { notes: LINE }),
  wine(MAYA, 'Cuvée Ancre', 'Domaine Exemple', 2019, 0, 2.4, { status: 'wishlist', notes: LINE }),
]
const LONGS = [wine(LONG, 'Château Exemple', 'Château Exemple', 2016, 5, 1, { region: 'Bordeaux' })]
const WINES = [...DINNER, ...MAYAS, ...MORE_OF_MAYAS, ...LONGS]

const wanted = (url) => (url.searchParams.get('user_id') ?? '').match(/[0-9a-f-]{36}/g) ?? []
const routes = (friends, more = {}) => ({
  'GET /rest/v1/friendships': friends.map((friend, n) => ({ id: id(800 + n), requester_id: USER_ID, addressee_id: friend, status: 'accepted', created_at: new Date(NOW - 20 * DAY).toISOString() })),
  'POST /rest/v1/rpc/friend_profiles': ({ body }) => ({ status: 200, body: PEOPLE.filter((person) => body.ids.includes(person.id)) }),
  'HEAD /rest/v1/wines': () => ({ headers: { 'content-range': `*/${YOURS.length}` }, body: '' }),
  'GET /rest/v1/wines': ({ url }) => {
    const ids = wanted(url)
    const rows = ids.length === 0 || ids.includes(USER_ID) ? YOURS : WINES.filter((row) => ids.includes(row.user_id))
    return { status: 200, body: [...rows].sort((a, b) => b.added_at - a.added_at) }
  },
  'GET /rest/v1/activity_events': ({ url }) => ({ status: 200, body: EVENTS.filter((row) => wanted(url).includes(row.user_id)) }),
  ...more,
})
const post = (page, title) => page.locator('.activity-item', { hasText: title })
const openedCellar = (page) => page.locator('.friend-cellar-header').waitFor()

export const check = async () => {
  const walk = async (look) => {
    const where = Object.values(look).join(' ')
    const open = (options, run) => withApp({ ...look, account: 'pro', tabBar: 'ios', ...options }, async (page) => {
      await tab(page, 'Social')
      await page.locator('.post').first().waitFor()
      await run(page)
    })
    const shot = async (page, what) => {
      if (process.env.HARNESS_SHOTS) await page.screenshot({ path: `${process.env.HARNESS_SHOTS}/${what}-${where.replaceAll(' ', '-')}.png` })
    }

    // Each kind of notification that opens the feed: its post is there, and so is what it asks for.
    await open({ routes: routes([THEO], { 'GET /rest/v1/notifications': ({ method }) => (method === 'GET' ? { status: 200, body: NOTICES, headers: { 'content-range': '0-2/3' } } : undefined) }) }, async (page) => {
      for (const [says, title] of [[/tried Faye Rosato with you/, 'Faye Rosato'], [/Grape Explorer/, 'Grape Explorer'], [/Italian Journey/, 'Italian Journey']]) {
        await page.locator('.notifications-trigger').click()
        await page.locator('.notifications-item', { hasText: says }).click()
        await page.locator('.notifications-panel').waitFor({ state: 'detached' })
        assert.equal(await post(page, title).count(), 1, `${where}: a notification opened the feed and "${title}" is in a fold`)
      }
      for (const title of ['Faye Rosso', 'Faye Bianco', 'Faye Rosato']) {
        assert.equal(await post(page, title).getByRole('button', { name: 'Add to cellar' }).count(), 1, `${where}: tagged in ${title}`)
      }
      // The rest still fold, and stay open after a look at a friend's cellar.
      assert.equal(await post(page, 'Rosso Sei').count(), 0, where)
      await page.getByRole('button', { name: 'Show 3 more from Theo Hughes' }).click()
      await post(page, 'Rosso Sei').locator('.post-open').click()
      await openedCellar(page)
      await page.getByRole('button', { name: 'Friends' }).first().click()
      await post(page, 'Rosso Sei').waitFor()
      assert.equal(await page.locator('.post-fold').count(), 0, `${where}: folded again after Back`)
    })

    const sent = []
    await open({ routes: routes([MAYA], { 'POST /rest/v1/activity_reactions': ({ body }) => (sent.push((Array.isArray(body) ? body[0] : body).reaction_type), { status: 201, body: '' }) }) }, async (page) => {
      // Only a name in common: their score alone, and no "You".
      for (const title of ['House Red', 'Pinot Noir Reserve', 'Cabernet Sauvignon']) {
        const shown = page.getByRole('button', { name: /^Show .* more/ })
        if (await shown.count()) await shown.click()
        assert.equal(await post(page, title).locator('.score-line').count(), 0, `${where}: ${title} compared`)
        assert.doesNotMatch(await post(page, title).innerText(), title.startsWith('Cab') ? /You\b/ : /You\b|In your cellar/, `${where}: ${title}`)
      }
      // An accent more or less is the same wine.
      assert.equal(await post(page, 'Château Exemple').locator('.score-line').getAttribute('aria-label'), 'Maya Chen gave it 5 out of 10, you gave it 9.', where)
      assert.match((await post(page, 'Cuvée Phare').locator('.post-place').innerText()).replace(/\s+/g, ' '), /^No\. 1 of 7 in their cellar$/, where)

      // The note is their own words.
      assert.equal(await post(page, 'Cuvée Phare').locator('.post-note').innerText(), '“The one I keep telling everyone about.”', where)
      assert.doesNotMatch(await page.locator('.content').innerText(), /Saved from/, `${where}: feed`)

      // A wine you have can still be saved; the year has to be the same to say you have it.
      const lanterne = post(page, 'Cuvée Lanterne')
      assert.match(await lanterne.innerText(), /In your cellar/, where)
      assert.doesNotMatch(await post(page, 'Cuvée Boussole').innerText(), /In your cellar/, `${where}: no year on theirs`)
      for (const title of ['Cuvée Lanterne', 'Château Exemple', 'Cuvée Boussole']) {
        assert.equal(await post(page, title).getByRole('button', { name: /^Save to try/ }).count(), 1, `${where}: ${title} can't be saved`)
      }

      // Nor is the line in a card made to share: with nothing of their own, there is no note to speak of.
      await post(page, 'Cuvée Boussole').locator('.more-menu-trigger').click()
      await page.getByRole('menuitem', { name: 'Share wine card' }).click()
      await page.getByText('Anyone with the link can see this card.', { exact: true }).waitFor()
      await page.keyboard.press('Escape')
      await page.mouse.click(5, 5)
      await page.getByText('Anyone with the link can see this card.', { exact: true }).waitFor({ state: 'detached' })

      // A tap outside an open menu closes it and nothing else; the next tap is its own.
      const house = post(page, 'House Red')
      const dots = house.locator('.more-menu-trigger')
      await dots.scrollIntoViewIfNeeded()
      await dots.click()
      await page.getByRole('menuitem').first().waitFor()
      const spot = await page.evaluate(() => {
        const menu = document.querySelector('.more-menu-list').getBoundingClientRect()
        for (const opener of document.querySelectorAll('.post-open[role="button"]')) {
          const box = opener.getBoundingClientRect()
          const [x, y] = [box.left + 12, box.top + box.height / 2]
          if ((y < menu.top - 4 || y > menu.bottom + 4) && opener.contains(document.elementFromPoint(x, y))) return { x, y }
        }
      })
      assert.ok(spot, `${where}: no post to tap`)
      await page.mouse.click(spot.x, spot.y)
      await page.getByRole('menuitem').first().waitFor({ state: 'detached' })
      await page.waitForTimeout(400)
      assert.equal(await page.locator('.friend-cellar-header').count(), 0, `${where}: the tap that closed the menu opened a cellar`)

      // React, then another one: two taps to change it.
      const phare = post(page, 'Cuvée Phare')
      const until = async (count) => {
        for (let tries = 0; tries < 100 && sent.length < count; tries++) await page.waitForTimeout(50)
        await phare.locator('.post-reaction.is-mine:enabled').waitFor()
      }
      await phare.getByRole('button', { name: 'React' }).click()
      await phare.getByRole('button', { name: /^Cheers/ }).click()
      await until(1)
      await phare.getByRole('button', { name: 'Change your reaction' }).click()
      await phare.getByRole('button', { name: /^Fire/ }).click()
      await until(2)
      assert.deepEqual(sent, ['cheers', 'fire'], where)
      assert.equal(await phare.locator('.post-reaction').count(), 1, where)
      await shot(page, 'reacted')

      // Their number one, marked: the mark holds its heading, its score and every word of it.
      await phare.locator('.post-open').click()
      await openedCellar(page)
      await page.locator('.cellar-row.wine-card-highlight').waitFor()
      await page.waitForTimeout(500)
      await shot(page, 'marked')
      const outside = await page.locator('.cellar-best').evaluate((box) => {
        const edge = box.getBoundingClientRect()
        const inside = [...box.querySelectorAll('h2, .cellar-best-score, .wine-name, .wine-type-dot, .post-note, .post-action, .btn')]
        return getComputedStyle(box).boxShadow === 'none' ? ['no mark'] : inside.filter((el) => {
          const part = el.getBoundingClientRect()
          return part.left < edge.left + 4 || part.right > edge.right - 4 || part.top < edge.top || part.bottom > edge.bottom
        }).map((el) => el.className)
      })
      assert.deepEqual(outside, [], `${where}: the mark`)

      assert.equal(await page.locator('.cellar-best .post-note').innerText(), '“The one I keep telling everyone about.”', where)
      assert.doesNotMatch(await page.locator('.cellar-shared').innerText(), /House|Cabernet|Pinot/, where)
      // The details sheet too, for a wine they tried and one on their list.
      for (const [title, note] of [['Cuvée Phare', ['The one I keep telling everyone about.']], ['Cuvée Lanterne', ['Smoky.']], ['Cuvée Ancre', []]]) {
        await page.locator('.cellar-row', { hasText: title }).locator('.cellar-row-open').click()
        const sheet = page.locator('.wine-detail-sheet')
        await sheet.waitFor()
        assert.deepEqual(await sheet.locator('.wine-notes').allInnerTexts(), note, `${where}: ${title}, details`)
        assert.doesNotMatch(await sheet.innerText(), /Saved from/, `${where}: ${title}, details`)
        assert.equal(await sheet.getByRole('button', { name: 'Save to try' }).count(), 1, `${where}: ${title}, details`)
        await page.keyboard.press('Escape')
        await sheet.waitFor({ state: 'detached' })
      }
      assert.doesNotMatch(await page.locator('.content').innerText(), /Saved from/, `${where}: cellar`)
    })

    // A long name is whole on the line, and the one wine you share is named once.
    await open({ routes: routes([LONG]) }, async (page) => {
      const whole = async (scope, what) => assert.ok(await scope.locator('.score-line-who').first().evaluate((el) => {
        const words = document.createRange()
        words.selectNodeContents(el)
        const [box, text] = [el.getBoundingClientRect(), words.getBoundingClientRect()]
        return text.bottom <= box.bottom + 1 && text.right <= box.right + 1 && getComputedStyle(el).webkitLineClamp === 'none'
      }), `${where}: ${what}: the name is cut`)
      await whole(post(page, 'Château Exemple'), 'feed')
      await shot(page, 'long-name')
      await page.locator('.friends-tab', { hasText: 'Friends' }).click()
      const row = page.locator('.friends-row.is-friend')
      await row.waitFor()
      if (look.textScale === 150) {
        const [picture, words] = await Promise.all(['.avatar', '.friends-best'].map((part) => row.locator(part).boundingBox()))
        assert.ok(Math.abs(words.x - picture.x) < 2, `${where}: the wine doesn't use the width under the picture`)
      }
      await shot(page, 'friends')
      await row.locator('.friends-open').click()
      await openedCellar(page)
      const shared = page.locator('.cellar-shared')
      assert.match(await shared.innerText(), /^4 apart on their number one\s+1 wine you both rated/, where)
      assert.doesNotMatch(await page.locator('.cellar-best').innerText(), /You/, where)
      await whole(shared, 'cellar')
      await shot(page, 'only-one')
    })
  }
  const shows = [...looks]
  await Promise.all([0, 1].map(async () => {
    for (let look; (look = shows.shift()); ) await walk(look)
  }))
}
