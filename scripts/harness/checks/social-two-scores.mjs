import assert from 'node:assert/strict'
import { NOW, USER_ID } from '../backend.mjs'
import { looks, tab, withApp } from '../check-helpers.mjs'

export const name = "social: a friend's score and yours on one line, only when both of you gave one; a big disagreement never folded away; no friends, the Friends tab, and a friend's cellar with none, one and several wines in common (#1018, #928, #835)"

const id = (n) => `33333333-0000-4000-8000-${String(n).padStart(12, '0')}`
const [MAYA, THEO, LONG, TAGGED] = [1, 2, 3, 4].map(id)
const LONG_NAME = 'Bartholomewfeatherstonehaugh'
const PEOPLE = [[MAYA, 'Maya Chen'], [THEO, 'Theo Hughes'], [LONG, LONG_NAME], [TAGGED, 'Priya Raman']].map(([person, display_name]) => ({ id: person, display_name, avatar_url: null, taste_prior: null }))
const DAY = 86_400_000
let made = 100
// Each has a price and a place, which no list of Social may show.
const wine = (user_id, title, winery, vintage, rating, daysAgo, extra = {}) => ({
  id: id(made++), user_id, name: title, winery, vintage, type: 'Red', varietal: 'Nebbiolo', region: 'Piedmont, Italy', price: 777, glass_price: null, bottle_price: 777,
  rating, rating_enjoyment: rating, rating_value: null, rating_buy_again: null, rating_scale: 10, notes: '', tasting_tags: [], with_friend_ids: [], compared_with_ids: [],
  purchased_at: 'Secret Shop', tried_on: null, pours: [], photo_urls: [], taste: {}, taste_source: 'typical', status: 'tried', added_at: NOW - daysAgo * DAY, ...extra,
})
// In the harness cellar: Barolo Riserva 2016 (9.5), Whispering Angel 2023 (8), Cloudy Bay Sauvignon Blanc 2022 (8.5).
const THEIR_BAROLO = ['Barolo Riserva', 'Marchesi di Barolo', 2016]
const MAYAS = [
  wine(MAYA, 'Morgon', 'Jean Foillard', 2021, 9.75, 1, { notes: 'The one I keep telling everyone about.', rating_buy_again: 5 }),
  wine(MAYA, 'Etna Rosso', 'Terre Nere', 2020, 9, 2),
  wine(MAYA, 'Volnay', "Marquis d'Angerville", 2017, 0, 3, { status: 'wishlist', notes: "Saved from Theo Hughes's cellar" }),
  wine(MAYA, 'Gattinara', 'Travaglini', 2018, 8.5, 4),
  wine(MAYA, ...THEIR_BAROLO, 9.25, 5),
  wine(MAYA, 'Whispering Angel', "Château d'Esclans", 2023, 4.5, 6, { type: 'Rosé', varietal: 'Grenache', region: 'Provence, France' }),
  wine(MAYA, 'Cloudy Bay Sauvignon Blanc', 'Cloudy Bay', 2022, 8, 7, { type: 'White', varietal: 'Sauvignon Blanc', region: 'Marlborough, New Zealand' }),
  wine(MAYA, 'Roero', 'Malvirà', 2019, 7.5, 8),
]
const THEOS = [wine(THEO, ...THEIR_BAROLO, 9.5, 0.1), wine(THEO, 'Chinon', 'Olga Raffault', 2019, 7, 9)]
const LONGS = [wine(LONG, 'Chinon', 'Olga Raffault', 2019, 7, 9), wine(LONG, 'Morgon', 'Jean Foillard', 2021, 0, 10)]
const TAGGEDS = [wine(TAGGED, 'Barbaresco', 'Produttori', 2018, 8.25, 0.2, { with_friend_ids: [USER_ID] })]
const WINES = [...MAYAS, ...THEOS, ...LONGS, ...TAGGEDS]
const BADGE = {
  id: id(900), user_id: THEO, event_type: 'badge_unlock', created_at: new Date(NOW - 0.5 * DAY).toISOString(),
  payload: { badge_id: 'explorer', badge_title: 'Grape Explorer', badge_icon: '🍇', tier: 'silver', previous_tier: 'bronze' },
}

const wanted = (url) => (url.searchParams.get('user_id') ?? '').match(/[0-9a-f-]{36}/g) ?? []
const routes = (friends, more = {}) => ({
  'GET /rest/v1/friendships': friends.map((friend, n) => ({ id: id(800 + n), requester_id: USER_ID, addressee_id: friend, status: 'accepted', created_at: new Date(NOW - 20 * DAY).toISOString() })),
  'POST /rest/v1/rpc/friend_profiles': ({ body }) => ({ status: 200, body: PEOPLE.filter((person) => body.ids.includes(person.id)) }),
  'GET /rest/v1/wines': ({ url }) => {
    const ids = wanted(url)
    if (ids.length === 0 || ids.includes(USER_ID)) return undefined
    return { status: 200, body: WINES.filter((row) => ids.includes(row.user_id)).sort((a, b) => b.added_at - a.added_at) }
  },
  'GET /rest/v1/activity_events': ({ url }) => (wanted(url).includes(USER_ID) ? undefined : { status: 200, body: [BADGE].filter((row) => wanted(url).includes(row.user_id)) }),
  ...more,
})
/** An account that has logged nothing. */
const nothingLogged = (friends) => {
  const base = routes(friends)
  return {
    ...base,
    'HEAD /rest/v1/wines': () => ({ headers: { 'content-range': '*/0' }, body: '' }),
    'GET /rest/v1/wines': (request) => base['GET /rest/v1/wines'](request) ?? { status: 200, body: [] },
  }
}

const post = (page, title) => page.locator('.activity-item', { hasText: title })
const lines = (scope) => scope.locator('.score-line').evaluateAll((all) => all.map((line) => line.getAttribute('aria-label')))
/** The line as drawn, not as read aloud: each score with the name beside it, in its person's place, where it falls from 0 to 10. */
const drawn = (scope) => scope.locator('.score-line').first().evaluate((line) => {
  const rule = line.querySelector('.score-line-rule').getBoundingClientRect()
  return [...line.querySelectorAll('.score-line-mark')].map((mark) => {
    const face = mark.querySelector('.score-line-face').getBoundingClientRect()
    return [
      face.top < rule.top ? 'above' : 'below', mark.querySelector('.score-line-who').innerText, mark.querySelector('.score-line-score').innerText,
      Math.round(((face.left + face.width / 2 - rule.left) / rule.width) * 20) / 2,
    ]
  })
})
const ANGEL = [['above', 'Maya Chen', '4.5', 4.5], ['below', 'You', '8', 8]]
const manage = async (page) => {
  await page.locator('.friends-tab', { hasText: 'Friends' }).click()
  await page.locator('.friends-add').waitFor()
}
const openCellar = async (page, who) => {
  await manage(page)
  await page.getByRole('button', { name: new RegExp(`^${who}.*View cellar`) }).click()
  await page.locator('.friend-cellar-title').first().waitFor()
}

export const check = async () => {
  const walk = async (look) => {
    const where = Object.values(look).join(' ')
    const open = (options, run) => withApp({ ...look, account: 'pro', tabBar: 'ios', ...options }, async (page) => {
      await tab(page, 'Social')
      await run(page)
    })
    const shot = async (page, what) => {
      if (process.env.HARNESS_SHOTS) await page.screenshot({ path: `${process.env.HARNESS_SHOTS}/${what}-${where.replaceAll(' ', '-')}.png` })
    }
    /** Nothing runs off the side, and no price or place is in the page. */
    const sound = async (page, what) => {
      const past = await page.evaluate(() => [...document.querySelectorAll('.content *')].filter((el) => {
        const box = el.getBoundingClientRect()
        return box.width > 0 && (box.right > innerWidth + 1 || box.left < -1) && !el.closest('.visually-hidden')
      }).map((el) => String(el.className?.baseVal ?? el.className) || el.tagName))
      assert.deepEqual(past, [], `${where}, ${what}: runs off the side`)
      assert.doesNotMatch(await page.locator('.content').innerText(), /777|Secret Shop/, `${where}, ${what}: a price or a place`)
    }

    await open({ routes: routes([MAYA, THEO, TAGGED]) }, async (page) => {
      const feed = page.locator('.activity-feed')
      // You both scored it: one line, each score with its person's name.
      const barolo = post(page, 'Barolo Riserva')
      await barolo.first().waitFor()
      assert.deepEqual(await lines(barolo.first()), ['Theo Hughes gave it 9.5 out of 10, you gave it 9.5.'], where)
      assert.match(await barolo.first().locator('.score-line').innerText(), /9\.5\s+Theo Hughes[\s\S]*9\.5\s+You/, where)
      assert.equal(await barolo.first().locator('.post-score').count(), 0, `${where}: each score once`)
      // You never had it: their score alone, and no "You" anywhere on it.
      const morgon = post(page, 'Morgon')
      assert.equal(await morgon.locator('.post-score').innerText(), '9.75', where)
      assert.deepEqual(await lines(morgon), [], where)
      assert.doesNotMatch(await morgon.innerText(), /You\b/, where)
      assert.match(await morgon.innerText(), /The one I keep telling everyone about/, where)
      // On their list: no score, a way to save it, and not the line Decanti writes in its note.
      const volnay = post(page, 'Volnay')
      assert.match(await volnay.innerText(), /wants to try/, where)
      assert.equal(await volnay.locator('.score-text').count(), 0, where)
      assert.equal(await volnay.getByRole('button', { name: /^Save to try/ }).count(), 1, where)
      assert.doesNotMatch(await volnay.innerText(), /Saved from/, where)

      // Maya's eight in a row: three, then the one you are 3.5 apart on, and a button for the other four.
      const mayas = feed.locator('.activity-item', { hasText: 'Maya Chen' })
      const titles = () => mayas.locator('.post-title').allInnerTexts()
      assert.deepEqual(await titles(), ['Morgon 2021', 'Etna Rosso 2020', 'Volnay 2017', 'Whispering Angel 2023'], where)
      assert.deepEqual(await lines(post(page, 'Whispering Angel')), ['Maya Chen gave it 4.5 out of 10, you gave it 8.'], where)
      assert.deepEqual(await drawn(post(page, 'Whispering Angel')), ANGEL, `${where}: the line in the feed`)
      await sound(page, 'feed')
      await shot(page, '1-feed')
      await page.getByRole('button', { name: 'Show 4 more from Maya Chen' }).click()
      assert.deepEqual(await titles(), ['Morgon 2021', 'Etna Rosso 2020', 'Volnay 2017', 'Gattinara 2018', 'Barolo Riserva 2016', 'Whispering Angel 2023', 'Cloudy Bay Sauvignon Blanc 2022', 'Roero 2019'], `${where}: in order again`)

      // Three actions, and "…" still beside the first of them.
      const tagged = post(page, 'Barbaresco')
      assert.deepEqual((await tagged.locator('.post-action').allInnerTexts()).map((words) => words.trim()), ['Save', 'Add to cellar', 'React'], where)
      const [first, dots] = await Promise.all(['.post-action', '.more-menu-trigger'].map((part) => tagged.locator(part).first().boundingBox()))
      assert.ok(Math.abs(first.y - dots.y) < 2, `${where}: the dots dropped to a row of their own`)
      // A badge keeps React on the row and its friend's cellar a tap away.
      const badge = post(page, 'Grape Explorer')
      assert.equal(await badge.getByRole('button', { name: 'React' }).count(), 1, where)
      await badge.locator('.more-menu-trigger').click()
      assert.deepEqual(await page.getByRole('menuitem').allInnerTexts(), ['View cellar', 'Report Theo Hughes'], where)
      await page.keyboard.press('Escape')

      // A post opens that wine in their cellar, marked.
      await post(page, 'Whispering Angel').locator('.post-open').click()
      await page.locator('.cellar-row.wine-card-highlight', { hasText: 'Whispering Angel' }).waitFor()
    })

    await open({ routes: routes([MAYA, THEO, TAGGED]) }, async (page) => {
      await post(page, 'Barolo Riserva').first().waitFor()
      await manage(page)
      const maya = page.locator('.friends-row', { hasText: 'Maya Chen' })
      // The score stands with the wine, under words that say what it is.
      assert.equal((await maya.locator('.friends-best').innerText()).replace(/\s+/g, ' ').replace(' out of 10, ', ' '), 'Their number one 9.75 Morgon 2021', where)
      assert.equal(await maya.locator('.score-text').count(), 1, where)
      assert.equal(await maya.locator('.friends-best-wine .score-text').count(), 1, where)
      assert.match(await maya.innerText(), /3 wines you both rated/, where)
      assert.doesNotMatch(await page.locator('.friends-row', { hasText: 'Priya Raman' }).innerText(), /both rated/, `${where}: none, so nothing is said`)
      assert.equal(await page.locator('.friends-panel .btn.primary').count(), 1, `${where}: one red button`)
      await sound(page, 'Friends tab')
      await shot(page, '2-friends')
      await maya.getByRole('button', { name: 'Remove or block Maya Chen' }).click()
      assert.deepEqual(await page.getByRole('menuitem').allInnerTexts(), ['Remove friend', 'Block Maya Chen'], where)
      await page.keyboard.press('Escape')

      // Several in common: the widest apart on the line, the others short, each score with its owner.
      await maya.getByRole('button', { name: /View cellar/ }).click()
      const shared = page.locator('.cellar-shared')
      await shared.waitFor()
      assert.match(await page.locator('.cellar-best').innerText(), /^Maya Chen's number one\s+9\.75\s+Morgon 2021/, where)
      assert.match(await shared.innerText(), /^You differ most on Whispering Angel 2023\s+3 wines you both rated/, where)
      assert.deepEqual(await lines(shared), ['Maya Chen gave it 4.5 out of 10, you gave it 8.'], where)
      assert.deepEqual(await drawn(shared), ANGEL, `${where}: the line in their cellar`)
      assert.deepEqual((await shared.locator('li').allInnerTexts()).map((words) => words.replace(/\s+/g, ' ')), [
        'Cloudy Bay Sauvignon Blanc 2022 Maya Chen 8 You 8.5',
        'Barolo Riserva 2016 Maya Chen 9.25 You 9.5',
      ], where)
      assert.match(await page.locator('.friend-favorites').innerText(), /Favorites[\s\S]*Morgon 2021/, where)
      // Their list shows though they have tried wines too (#928).
      assert.match(await page.locator('.cellar-group').last().innerText(), /^Want to try\s+Volnay 2017/, where)
      await sound(page, 'several in common')
      await shot(page, '3-cellar')
      await page.locator('.friend-cellar-safety button').click()
      assert.deepEqual(await page.getByRole('menuitem').allInnerTexts(), ['Report Maya Chen', 'Block Maya Chen'], where)
    })

    // One in common, the same score; then none, under a name with no room to break (#835).
    await open({ routes: routes([THEO]) }, async (page) => {
      await openCellar(page, 'Theo Hughes')
      assert.match(await page.locator('.cellar-shared').innerText(), /^You gave it the same score\s+1 wine you both rated/, where)
      // It is their number one, right above: its name and your score are there once.
      assert.doesNotMatch(await page.locator('.cellar-shared').innerText(), /Barolo/, where)
      assert.doesNotMatch(await page.locator('.cellar-best').innerText(), /You/, where)
      assert.equal(await page.locator('.cellar-shared li').count(), 0, where)
      assert.equal(await page.locator('.header-page-title').innerText(), "Theo Hughes's cellar", where)
      assert.match(await page.locator('.cellar-best').innerText(), /^Theo Hughes's number one/, where)
      await sound(page, 'one in common')
    })
    await open({ routes: routes([LONG]) }, async (page) => {
      await openCellar(page, LONG_NAME)
      assert.equal(await page.locator('.score-line, .cellar-shared').count(), 0, where)
      assert.doesNotMatch(await page.locator('.content').innerText(), /\bYou\b|both rated/, where)
      await sound(page, 'none in common')
    })

    // No friends: your own best, and nobody else's score.
    await open({ routes: routes([]) }, async (page) => {
      const start = page.locator('.feed-invite')
      await start.waitFor()
      assert.match(await start.innerText(), /^What would your friends give it\?\s+Your number one\s+Barolo Riserva 2016/, where)
      assert.deepEqual(await lines(start), ['You gave it 9.5 out of 10. No friend has scored it yet.'], where)
      assert.deepEqual(await start.locator('.score-line-score').allInnerTexts(), ['9.5'], where)
      await sound(page, 'no friends')
      await shot(page, '4-no-friends')
    })
    // Nothing scored either: an example that says so, with no score beside "You" or the person's picture.
    await open({ routes: nothingLogged([]) }, async (page) => {
      const start = page.locator('.feed-invite')
      await start.waitFor()
      const example = start.locator('.feed-invite-wine')
      assert.match(await example.innerText(), /^An example, not real scores/, where)
      assert.deepEqual(await lines(start), ['Example: one friend gives it 9 out of 10, another 6.5.'], where)
      assert.doesNotMatch(await example.innerText(), /\byou/i, where)
      assert.equal(await example.locator('.avatar, .score-text').count(), 0, `${where}: a face or a real score's colour`)
      await sound(page, 'no friends, nothing scored')
      await shot(page, '5-example')
    })

    // What moved behind a menu still goes all the way to the account, for the right person and wine.
    const sent = []
    const noted = (what, answer = { status: 201, body: '' }) => ({ url, body }) => {
      sent.push([what, body && (Array.isArray(body) ? body[0] : body), url.searchParams.get('id')])
      return answer
    }
    const people = routes([MAYA, THEO])
    people['GET /rest/v1/friendships'].push({ id: id(899), requester_id: TAGGED, addressee_id: USER_ID, status: 'pending', created_at: new Date(NOW - DAY).toISOString() })
    await open({
      routes: {
        ...people,
        'POST /rest/v1/activity_reactions': noted('react'),
        'POST /rest/v1/activity_milestone_reactions': noted('react to badge'),
        'POST /rest/v1/user_reports': noted('report'),
        'POST /rest/v1/user_blocks': noted('block'),
        'PATCH /rest/v1/friendships': noted('answer', { status: 204, body: '' }),
        'DELETE /rest/v1/friendships': noted('remove', { status: 204, body: '' }),
      },
    }, async (page) => {
      const until = async (what) => {
        for (let tries = 0; tries < 100 && !sent.some(([kind]) => kind === what); tries++) await page.waitForTimeout(50)
        return sent.find(([kind]) => kind === what) ?? assert.fail(`${where}: nothing sent for "${what}"`)
      }
      const choose = (item) => page.getByRole('menuitem', { name: item }).click()
      const dialog = page.getByRole('alertdialog').or(page.getByRole('dialog'))
      const morgon = post(page, 'Morgon')
      await morgon.getByRole('button', { name: 'React' }).click()
      await morgon.locator('.post-reaction').first().click()
      const [, reaction] = await until('react')
      assert.deepEqual([reaction.target_user_id, reaction.target_wine_id], [MAYA, MAYAS[0].id], where)
      await morgon.locator('.post-reaction.is-mine').waitFor()
      const badge = post(page, 'Grape Explorer')
      await badge.getByRole('button', { name: 'React' }).click()
      await badge.locator('.post-reaction').first().click()
      await until('react to badge')

      await morgon.getByRole('button', { name: /^Save to try/ }).click()
      await morgon.getByText('Saved to try', { exact: true }).waitFor()

      await morgon.locator('.more-menu-trigger').click()
      await choose('Report Maya Chen')
      await dialog.getByText('Spam').click()
      await dialog.getByRole('button', { name: 'Submit report' }).click()
      const [, report] = await until('report')
      assert.deepEqual([report.target_user_id, report.wine_id, report.reason], [MAYA, MAYAS[0].id, 'spam'], where)
      await dialog.locator('.btn.primary').click()
      await dialog.waitFor({ state: 'detached' })

      await manage(page)
      await page.getByRole('button', { name: 'Accept' }).click()
      const [, answer, request] = await until('answer')
      assert.deepEqual([answer.status, request], ['accepted', `eq.${id(899)}`], where)
      await page.getByRole('button', { name: 'Remove or block Theo Hughes' }).click()
      await choose('Remove friend')
      await dialog.getByRole('button', { name: 'Remove' }).click()
      assert.equal((await until('remove'))[2], `eq.${id(801)}`, where)
      await dialog.waitFor({ state: 'detached' })
      await page.getByRole('button', { name: 'Remove or block Maya Chen' }).click()
      await choose('Block Maya Chen')
      await dialog.getByRole('button', { name: 'Block' }).click()
      assert.equal((await until('block'))[1].blocked_id, MAYA, where)
    })

    // Block from a friend's cellar reaches the account too, and their cellar closes.
    const blocked = []
    await open({
      routes: { ...routes([MAYA, THEO]), 'POST /rest/v1/user_blocks': ({ body }) => (blocked.push(Array.isArray(body) ? body[0] : body), { status: 201, body: '' }) },
    }, async (page) => {
      await openCellar(page, 'Theo Hughes')
      await page.getByRole('button', { name: 'Report or block Theo Hughes' }).click()
      await page.getByRole('menuitem', { name: 'Block Theo Hughes' }).click()
      await page.getByRole('alertdialog').or(page.getByRole('dialog')).getByRole('button', { name: 'Block' }).click()
      await page.locator('.friends-panel').waitFor()
      assert.deepEqual(blocked.map((row) => row.blocked_id), [THEO], `${where}: Block in their cellar`)
    })
  }
  const shows = [...looks]
  await Promise.all([0, 1].map(async () => {
    for (let look; (look = shows.shift()); ) await walk(look)
  }))
}
