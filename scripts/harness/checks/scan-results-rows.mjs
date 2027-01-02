import assert from 'node:assert/strict'
import { BACKEND, NOW, USER_ID, createBackend } from '../backend.mjs'
import { looks, openResult, scanMenuPhoto, withApp } from '../check-helpers.mjs'

export const name = 'scan results: one top pick, none on a tie; a wine opens in place with all its facts and buttons; locked wines give nothing away; the quiz first when nothing ranks; a wine that can’t be matched shows the form’s guess and reason, whatever region or grape the scan read; every wine they rated has the dot; a row gives the reason its match rests on; the quiz is named only if it ranked the list; a screen reader gets each match; nothing is cut at 150% text (#1017, #959, #960)'

const ALEX = '33333333-0000-4000-8000-000000000001'
const { body: rows } = await createBackend({ account: 'pro' }).handle({ method: 'GET', url: `${BACKEND}/rest/v1/wines?select=*&user_id=eq.${USER_ID}`, headers: {}, body: null })
const model = rows.find((row) => row.status === 'tried')
const tried = (wine, n, owner = USER_ID) => ({
  ...model, id: `44444444-0000-4000-8000-${String(n).padStart(12, '0')}`, user_id: owner, winery: '', vintage: 2019, type: 'Red', region: '', photo_urls: [], pours: [], with_friend_ids: [], notes: '', rating_enjoyment: wine.rating, ...wine,
})
const CELLAR = [
  ['Old Mill Malbec', 'Malbec', 9], ['Long Field Malbec', 'Malbec', 8], ['Back Row Merlot', 'Merlot', 6], ['North Slope Syrah', 'Syrah', 7], ['Copper Lane Zinfandel', 'Zinfandel', 9.5],
].map(([title, varietal, rating], n) => tried({ name: title, varietal, rating }, n))
const FRIENDS = {
  'GET /rest/v1/friendships': [{ id: '33333333-0000-4000-8000-000000000011', requester_id: USER_ID, addressee_id: ALEX, status: 'accepted', created_at: new Date(NOW).toISOString() }],
  'POST /rest/v1/rpc/friend_profiles': [{ id: ALEX, display_name: 'Alex Moreau', avatar_url: null, taste_prior: null }],
}
const wine = (title, price, description = '') => ({ vintage: '2021', name: title, price, description })
const PICK = { ...wine('Old Mill Malbec', '$18 glass / $72 bottle', 'Plum and violets'), vintage: '2019' }
const MERLOT = wine('Stone Gate Merlot', '$48', 'Soft cherry, a little smoke')
const WIDE = wine('Hillside Cabernet Sauvignon Old Vines Limited Estate Selection', 'EUR 1,250.00 / EUR 4,850.00')
const ODD = { ...wine('House Pour', '$12', 'Ask us'), vintage: '' }
const MENU = [MERLOT, ODD, WIDE, PICK, wine('Plain Creek Syrah', '$52')]
// Two loved reds from Napa, a grape only a name gives, and a bottle not rated yet.
const NAPA = [
  ['Side Cab', 'Cabernet Sauvignon', 9.5, { region: 'Napa Valley' }], ['Side Cab Two', 'Cabernet Sauvignon', 9, { region: 'Napa Valley' }], ['Back Row Merlot', 'Merlot', 6],
  ['Quay Riesling', 'Riesling', 6.5, { type: 'White', region: 'Mosel' }], ['Old Mill Grenache', '', 9.5], ['Cellar Nine', 'Cabernet Sauvignon', 0], ['Dry Creek Cuvee', '', 9, { winery: 'Tin Gate' }],
].map(([title, varietal, rating, more], n) => tried({ name: title, varietal, rating, ...more }, n))
const SPARKLING = { ...wine('Brut Reserve', '$70'), vintage: 'NV', winery: 'Stone Gate', type: 'Sparkling', region: 'Napa Valley' }
const GRENACHE = { ...wine('Plain Creek Reserve', '$45'), varietal: 'Grenache', type: 'Rosé' }
const ESTATE = { ...wine('Proprietor Blend', '$55'), winery: 'Tin Gate' }
const AGREE = [SPARKLING, GRENACHE, ESTATE, { ...wine('Proprietor Cuvee', '$90'), region: 'Napa Valley' }, { ...wine('Cellar Nine', '$60'), vintage: '2019', type: 'Red', region: 'Napa Valley' }, wine('Hill Merlot', '$40')]
const QUIZ = {
  version: 1, target: { sweetness: 5, tannin: 75, acidity: 40, body: 80, fizz: 20 },
  types: { Red: 7.5, White: 5.5, 'Rosé': 5.5, Sparkling: 4.5, Dessert: 5.5, Fortified: 5.5, Orange: 5.5 },
  grapes: {}, adventure: 0.5, answers: { types: ['Red'], grapes: {} }, completedAt: 1,
}
const TIE = [wine('Plain Creek Malbec', '$40'), wine('Orchard Bend Malbec', '$44'), MERLOT]

const card = (page, title) => page.locator('.menu-result').filter({ hasText: title })
const opened = (page) => page.locator('.menu-open[aria-expanded=true]').count()
const texts = (locator) => locator.allInnerTexts()

/** Nothing leaves the screen or its wine, no words are cut or on top of each other, and what can be tapped is 44px high. */
async function assertFits(page, where) {
  const wrong = await page.evaluate(() => {
    const found = []
    const content = document.querySelector('.content')
    if (document.documentElement.scrollWidth > innerWidth || content.scrollWidth > content.clientWidth) found.push('it scrolls sideways')
    for (const result of document.querySelectorAll('.menu-result')) {
      const title = result.querySelector('.menu-line').innerText
      const box = result.getBoundingClientRect()
      const words = [...result.querySelectorAll('*')].filter((el) => !el.closest('.visually-hidden, [inert], svg') && [...el.childNodes].some((node) => node.nodeType === 3 && node.textContent.trim()))
      const rects = words.map((el) => {
        const range = document.createRange()
        range.selectNodeContents(el)
        return { el, rect: range.getBoundingClientRect() }
      }).filter(({ rect }) => rect.width)
      for (const { el, rect } of rects) {
        if (rect.left < box.left - 0.5 || rect.right > box.right + 0.5 || rect.top < box.top - 0.5 || rect.bottom > box.bottom + 0.5) found.push(`${title}: "${el.innerText}" leaves its wine`)
        if (el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).overflow !== 'visible') found.push(`${title}: "${el.innerText}" is cut`)
      }
      const parts = ['.menu-score', '.menu-line', '.menu-why', '.menu-price', '.menu-detail'].map((part) => [part, result.querySelector(part)?.getBoundingClientRect()]).filter(([, rect]) => rect?.width && rect.height)
      for (const [n, [a, one]] of parts.entries()) {
        for (const [b, two] of parts.slice(n + 1)) {
          if (Math.min(one.right, two.right) - Math.max(one.left, two.left) > 1 && Math.min(one.bottom, two.bottom) - Math.max(one.top, two.top) > 1) found.push(`${title}: ${a} and ${b} overlap`)
        }
      }
    }
    for (const el of document.querySelectorAll('.menu-result button:not([disabled]), .menu-result a, .menu-results-header button, .menu-quiz-offer button')) {
      if (el.closest('[inert]')) continue
      el.scrollIntoView({ block: 'center', behavior: 'instant' })
      const { left, top, width, height } = el.getBoundingClientRect()
      const hit = (y) => document.elementFromPoint(left + width / 2, y)?.closest('button, a') === el
      let [up, down] = [0, 0]
      const middle = top + height / 2
      while (up < 60 && hit(middle - up - 1)) up += 1
      while (down < 60 && hit(middle + down + 1)) down += 1
      if (up + down + 1 < 44) found.push(`"${el.innerText}" can be tapped over ${up + down + 1}px`)
    }
    return found
  })
  assert.deepEqual(wrong, [], where)
}

/** Opens a wine by a tap: nothing above it moves, and only it opens. */
async function opensInPlace(page, title, where) {
  const result = card(page, title)
  await result.locator('.menu-open').evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }))
  const at = () => page.evaluate(() => [document.querySelector('.content').scrollTop, ...[...document.querySelectorAll('.menu-open')].map((el) => el.getBoundingClientRect().top)])
  const index = (await texts(page.locator('.menu-line'))).findIndex((line) => line.includes(title))
  const before = await at()
  await result.locator('.menu-open').click()
  await result.locator('.menu-detail').waitFor()
  await page.waitForTimeout(350)
  assert.deepEqual((await at()).slice(0, index + 2), before.slice(0, index + 2), `${where}: the page moved as ${title} opened`)
  assert.equal(await page.getByRole('dialog').count(), 0, `${where}: a sheet opened`)
  return result
}

export const check = async () => {
  const pro = (look, wines, routes = {}) => ({
    account: 'pro', tabBar: 'ios', ...look,
    routes: {
      ...FRIENDS,
      'GET /rest/v1/wines': ({ url }) => ({ status: 200, body: url.searchParams.get('user_id')?.includes(ALEX) ? [tried({ name: 'Stone Gate Merlot', varietal: 'Merlot', rating: 9 }, 90, ALEX)] : CELLAR }),
      'POST /functions/v1/scan-menu': { wines, remaining: 40 },
      ...routes,
    },
  })
  const scan = async (page, mode = 'menu') => {
    await scanMenuPhoto(page, mode)
    await page.locator('.menu-result').first().waitFor()
  }

  for (const look of looks) {
    const where = Object.values(look).join(' ')
    await withApp(pro(look, MENU), async (page) => {
      await scan(page)
      await page.locator('.friend-ratings').first().waitFor()
      // 2B: the best wine is the only large card, and the line above says what a match is.
      assert.equal(await page.locator('.menu-result.is-pick').count(), 1, where)
      const pick = page.locator('.menu-result').first()
      assert.match(await pick.innerText(), /Top pick[^]*2019 Old Mill Malbec/i, where)
      assert.equal(await page.locator('.best-pick').count(), 1, where)
      assert.match((await texts(page.locator('.menu-results-note'))).join(' '), /^Match is how well a wine fits the 5 wines you’ve rated\.$/, where)
      const sizes = await page.locator('.menu-score > span:first-child').evaluateAll((els) => els.map((el) => parseFloat(getComputedStyle(el).fontSize)))
      assert.ok(sizes.slice(1).every((size) => size < sizes[0]), `${where}: the top pick's match must be the largest`)
      // The facts to choose by are on the row: match, reason, a friend's score for this very wine, and the whole price.
      assert.match(await pick.innerText(), /You rated it 9\/10|You rated it 9\.0\/10/, where)
      // The match is words for a screen reader, not a label on a plain box, which it drops.
      for (const result of await page.locator('.menu-result:has(.menu-score)').all()) {
        const shown = await result.locator('.menu-score > span:first-child').innerText()
        assert.match(await result.ariaSnapshot(), new RegExp(`${shown} match`), `${where}: the match isn't read`)
      }
      assert.equal(await pick.locator('.score-given-mark').count(), 1, `${where}: the dot of a wine they rated`)
      assert.equal(await page.locator('.score-given-mark').count(), 1, where)
      assert.deepEqual(await texts(pick.locator('.menu-price-value')), ['$18 glass', '$72 bottle'], where)
      assert.match(await card(page, 'Stone Gate Merlot').innerText(), /Alex[^]*9/, where)
      assert.deepEqual(await texts(card(page, 'Hillside Cabernet').locator('.menu-price-value')), [WIDE.price], where)
      assert.equal(await opened(page), 0, `${where}: every wine starts closed`)
      await assertFits(page, `${where}, closed`)

      // 3C and 4B: a row opens where it is, with what the menu says and the likely score.
      const merlot = await opensInPlace(page, 'Stone Gate Merlot', where)
      assert.equal(await opened(page), 1, where)
      const said = await merlot.innerText()
      assert.match(said, /The menu says: Soft cherry, a little smoke/, where)
      assert.match(said, /Your likely score\s+Based on (that|[^\n]+) and your overall average/, where)
      assert.equal(await merlot.locator('.score-likely-mark').count(), 1, `${where}: the hollow dot of a guess`)
      for (const label of ['Add to cellar', 'Save to try', 'Find a bottle']) assert.equal(await merlot.getByText(label, { exact: true }).count(), 1, `${where}: ${label}`)
      // Saving to try is a bookmark; the heart means Favorite (DESIGN.md, #1104).
      assert.match(await merlot.getByRole('button', { name: 'Save to try' }).locator('svg path').getAttribute('d'), /^M6\.5 3\.5h11/, `${where}: the bookmark on Save to try`)
      await merlot.locator('.menu-taste-toggle').click()
      assert.equal(await merlot.locator('.menu-taste-toggle').getAttribute('aria-expanded'), 'true', where)

      // 5C: not enough to match, said once, with the guess the form gives.
      const odd = await opensInPlace(page, 'House Pour', where)
      const oddWords = await odd.innerText()
      assert.match(oddWords, /Not enough to match this one/, where)
      assert.doesNotMatch(oddWords, /%|Share this pick/, where)
      assert.match(oddWords, /Your likely score\s+Based on your average across 5 wines/, where)
      const guess = await odd.locator('.predicted-score-value').innerText()
      await openResult(pick)
      // Only the first wine can be shared, as before.
      assert.deepEqual([await pick.getByText('Share this pick').count(), await page.getByText('Share this pick').count()], [1, 1], where)
      await openResult(card(page, 'Hillside Cabernet'))
      assert.equal(await opened(page), 4, `${where}: an open wine stays open`)
      await page.waitForTimeout(350)
      await assertFits(page, `${where}, open`)
      await pick.locator('.menu-open').click()
      assert.equal(await pick.locator('.menu-detail').count(), 0, `${where}: a second tap closes it`)
      await odd.getByRole('button', { name: 'Add to cellar' }).click()
      assert.match(await page.locator('.wine-form-modal .predicted-score').innerText(), new RegExp(`Likely score ${guess.replace('.', '\\.')}, based on your average across 5 wines`), `${where}: the form and the scan must agree`)
    })
  }

  for (const look of looks) {
    const where = Object.values(look).join(' ')
    await withApp(pro(look, TIE), async (page) => {
      await scan(page)
      // On a tie no wine is set above the other.
      const matches = await page.locator('.menu-score .visually-hidden').allTextContents()
      assert.equal(matches[0], matches[1], 'the walk needs a tie')
      assert.equal(await page.locator('.is-pick, .best-pick').count(), 0, `${where}: a tie has no top pick`)
      assert.match((await texts(page.locator('.menu-results-note'))).join(' '), /The first 2 tie\./, where)
      const faces = await page.locator('.menu-result').evaluateAll((els) => els.slice(0, 2).map((el) => {
        const { backgroundColor, boxShadow, fontSize } = getComputedStyle(el)
        return [backgroundColor, boxShadow, fontSize, el.getBoundingClientRect().width].join()
      }))
      assert.equal(faces[0], faces[1], `${where}: one of the two stands out`)
      await assertFits(page, `${where}, tie`)
    })

    // Free, with no scans left: the order, the match, the name and the price, and nothing else, in the page or for a screen reader.
    await withApp({ ...pro(look, MENU, { 'POST /functions/v1/scan-menu': { wines: MENU, remaining: 0 }, 'HEAD /rest/v1/menu_scan_usage': () => ({ headers: { 'content-range': '*/0' }, body: '' }) }), account: 'free' }, async (page) => {
      await scan(page)
      assert.equal(await page.locator('.menu-result.is-locked').count(), MENU.length, where)
      const list = await page.locator('.menu-results').evaluate((el) => `${el.textContent} ${el.outerHTML}`)
      assert.doesNotMatch(list, /You rated|average|likely|cherry|violets|Typical|Usually|Save|Add to cellar|Share this|menu-detail|menu-taste|menu-reason|score-given/i, `${where}: a locked wine gives something away`)
      assert.equal(await page.locator('.menu-open, [aria-expanded]:is(.menu-result *)').count(), 0, `${where}: a locked wine opens`)
      await page.locator('.menu-line').nth(1).click()
      assert.equal(await page.locator('.menu-detail').count(), 0, where)
      assert.equal(await page.locator('.menu-score').count(), MENU.length - 1, where)
      await assertFits(page, `${where}, locked`)
    })

    // Nothing to rank by: the quiz first, the list as it was read, and no match or pick.
    await withApp({ ...pro(look, MENU, { 'GET /rest/v1/wines': [] }) }, async (page) => {
      await scan(page)
      assert.equal(await page.locator('.menu-score, .is-pick, .best-pick, .predicted-score').count(), 0, where)
      assert.deepEqual(await page.locator('.menu-line').evaluateAll((els) => els.map((el) => el.textContent.replace(/^(2021|2019) /, ''))), MENU.map((w) => w.name), `${where}: in the order they were read`)
      const quiz = await page.locator('.menu-quiz-offer').boundingBox()
      const first = await page.locator('.menu-results').boundingBox()
      assert.ok(quiz.y + quiz.height <= first.y, `${where}: the quiz stands first`)
      assert.equal(await page.getByText(/Match is how/).count(), 0, `${where}: no match to explain`)
      await openResult(card(page, 'Stone Gate Merlot'))
      assert.match(await card(page, 'Stone Gate Merlot').innerText(), /The menu says: Soft cherry/, where)
      assert.equal(await card(page, 'Stone Gate Merlot').getByText('Share this pick').count(), 0, `${where}: no match to share`)
      await assertFits(page, `${where}, unranked`)
    })
  }

  // A wine with no other to compare it with is open from the start, and a shelf has no menu to quote.
  await withApp(pro({ size: '375x667', theme: 'red', textScale: 100 }, [MERLOT]), async (page) => {
    await scan(page, 'shelf')
    assert.equal(await opened(page), 1)
    assert.match(await page.locator('.menu-results-title').innerText(), /^1 wine on this shelf$/)
    assert.doesNotMatch(await page.locator('.menu-results').innerText(), /The menu says/)
    assert.match(await page.locator('.menu-results').innerText(), /Soft cherry, a little smoke/)
  })

  // That doesn't open it for a free account with no scans left.
  const locked = { 'POST /functions/v1/scan-menu': { wines: [MERLOT], remaining: 0 }, 'HEAD /rest/v1/menu_scan_usage': () => ({ headers: { 'content-range': '*/0' }, body: '' }) }
  await withApp({ ...pro({ size: '375x667', theme: 'red', textScale: 100 }, [MERLOT], locked), account: 'free' }, async (page) => {
    await scan(page)
    assert.equal(await page.locator('.menu-result.is-locked').count(), 1)
    assert.equal(await page.locator('.menu-detail, .menu-save-btn, .menu-desc').count(), 0, 'a locked wine alone on the list is open')
  })

  // Free with scans left: the locked line on the top pick, and on another wine after a tap.
  const LOCK = /See how much you'd like it/
  await withApp({ ...pro({ size: '375x667', theme: 'red', textScale: 100 }, MENU, { 'HEAD /rest/v1/menu_scan_usage': () => ({ headers: { 'content-range': '*/0' }, body: '' }), 'POST /functions/v1/scan-menu': { wines: MENU, remaining: 3 } }), account: 'free' }, async (page) => {
    await scan(page)
    assert.equal(await page.getByText(LOCK).count(), 1)
    assert.match(await page.locator('.is-pick').innerText(), LOCK)
    await openResult(card(page, 'Stone Gate Merlot'))
    assert.match(await card(page, 'Stone Gate Merlot').innerText(), LOCK)
    assert.equal(await page.locator('.predicted-score-value').count(), 0, 'a free account must not read a likely score from their ratings')
  })

  const one = { size: '375x667', theme: 'red', textScale: 100 }
  const rows = (cellar, wines, routes) => pro(one, wines, { 'GET /rest/v1/wines': cellar, ...routes })

  // A wine that can't be matched says what the add form says, though the form is given neither the scan's region nor its grape (#960).
  await withApp(rows(NAPA, AGREE), async (page) => {
    await scan(page)
    for (const title of ['Brut Reserve', 'Plain Creek Reserve', 'Proprietor Blend']) {
      await openResult(card(page, title))
      assert.match(await card(page, title).innerText(), /Not enough to match this one/, title)
      const guess = await card(page, title).locator('.predicted-score-value').innerText()
      const reason = await card(page, title).locator('.predicted-score-basis').innerText()
      await card(page, title).getByRole('button', { name: 'Add to cellar' }).click()
      const form = page.locator('.wine-form-modal .predicted-score')
      assert.equal(await form.innerText(), `Likely score ${guess}, b${reason.slice(1)}.`, `${title}: the form and the scan must agree`)
      await page.keyboard.press('Escape')
      await page.getByRole('alertdialog').getByRole('button', { name: 'Discard' }).click()
      await page.locator('.wine-form-modal').waitFor({ state: 'detached' })
    }
    // The row gives what the match rests on; "nothing to go on" and "not rated yet" wait under it.
    for (const title of ['Proprietor Cuvee', 'Cellar Nine']) {
      assert.doesNotMatch(await card(page, title).locator('.menu-why .menu-reason').innerText(), /New territory|not rated yet/, title)
      await openResult(card(page, title))
      assert.match(await card(page, title).locator('.menu-reasons').innerText(), /New territory|not rated yet/, title)
    }
    assert.match(await card(page, 'Proprietor Cuvee').locator('.menu-why .menu-reason').innerText(), /^You loved Side Cab/)
  })

  // Their own score has its dot with too few ratings for a likely score, and no quiz.
  await withApp(rows(CELLAR.slice(0, 2), [PICK, MERLOT]), async (page) => {
    await scan(page)
    assert.match(await page.locator('.is-pick').innerText(), /You rated it/)
    assert.equal(await page.locator('.is-pick .score-given-mark').count(), 1, 'a wine they rated, 2 ratings in all')
    assert.equal(await page.locator('.score-given-mark').count(), 1)
  })

  // A quiz that arrives after a list was ranked without it isn't named over that list.
  const held = Promise.withResolvers()
  let holding = false
  const profile = ({ url }) => {
    if (url.searchParams.get('select') !== 'taste_prior') return undefined
    return holding ? held.promise.then(() => ({ status: 200, body: { taste_prior: QUIZ } })) : { status: 200, body: { taste_prior: null } }
  }
  await withApp(rows(CELLAR, MENU, { 'GET /rest/v1/profiles': profile }), async (page) => {
    // Opening waits for the quiz's answer, so hold it back from the next launch, which has the cellar on the phone.
    holding = true
    await page.reload()
    await scan(page)
    const note = page.locator('.menu-results-note').filter({ hasText: 'Match is' })
    const ratings = await note.innerText()
    assert.doesNotMatch(ratings, /quiz/)
    held.resolve()
    await page.waitForTimeout(1500)
    assert.equal(await note.innerText(), ratings, 'the quiz didn’t rank the list on screen')
    await scan(page)
    await note.filter({ hasText: 'and your taste quiz' }).waitFor()
  })
}
