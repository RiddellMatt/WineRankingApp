/**
 * Walks a first scan by someone with no ratings and no taste quiz (#493) in the
 * real app: nothing is ranked, closing the quiz changes nothing, finishing it
 * ranks the same wines without another scan. Then ranked lists with wines
 * nothing is known about, and with a shared top percentage (#565). Screenshots at both sizes, both
 * themes and large text. Run by hand, not by `npm test`: it uses the render
 * harness (docs/RENDER_HARNESS.md), which needs Playwright.
 *
 *   node scripts/render-quiz-on-results.mjs <screenshot folder>
 *   ONLY=slow-account runs one walk
 */
import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { BACKEND, USER_ID, createBackend } from './harness/backend.mjs'
import { assertClearOfTabBar, openApp } from './harness/index.mjs'

const [out = join(tmpdir(), 'quiz-on-results')] = process.argv.slice(2)
mkdirSync(out, { recursive: true })

const scanned = [
  { vintage: '2021', name: 'Plain Creek Pinot Noir', price: '$48' },
  { vintage: '2023', name: 'Hill House Sancerre', price: '$118 / $1,250', description: 'Sauvignon Blanc, citrus and chalk' },
  { vintage: '2020', name: 'Orchard Bend Malbec', price: '$39' },
  { vintage: '2018', name: 'Casa Vieja Rioja Gran Reserva', price: null, description: 'Tempranillo' },
]
const second = [{ vintage: '2019', name: 'Second Photo Malbec', price: '$20' }, scanned[0]]
// Smallest valid photo the canvas resize can read.
const photo = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')
const LINE = 'Answer a few questions to see your matches'
const NO_MATCH = 'We couldn’t rank these wines for you yet.'
const named = (...names) => names.map((name) => ({ vintage: '2020', name, price: '$48' }))
// Lists of places that make both colours (not even the type is known), or of a grape the answers say nothing about.
const REGIONAL = named('Rioja Reserva', 'Napa Valley Estate', 'Hermitage', 'Côtes du Rhône', 'Bourgogne')
// The same for the harness's rated cellar, which has ratings and a loved bottle from some of those.
const UNRATED = named('Côtes du Rhône', 'Hermitage', 'Vin de Pays', 'Collines Rhodaniennes', 'House Selection')
const BEGINNER = named('Pinot Noir', 'Sancerre', 'Malbec', 'Chardonnay')
const DINNER = ['Remember wines I\'ve liked', 'Red', 'Dry', 'Smooth', 'Strong and black', 'Cream', 'Rarely', 'skip', 'Mix it up', '$15–30']
const UNSURE = ['Learn more about wine', "I'm just starting out", 'Not sure', 'Not sure', "I don't drink either", 'Not sure', 'Now and then', 'skip', 'Mix it up', '$15–30']

async function assertNoMatch(page, count) {
  await page.getByText(NO_MATCH).waitFor()
  assert.equal(await page.locator('.menu-result').count(), count)
  assert.equal(await page.locator('.menu-score, .best-pick').count(), 0, 'a match or a top pick shows')
  assert.equal(await offer(page).count(), 0, 'the quiz is offered')
  await openAll(page)
  const text = await page.locator('.menu-scan').innerText()
  assert.doesNotMatch(text, /% match|\d%|Top pick|Rate a few wines first|Rankings are in|Share this pick/i)
}

const offer = (page) => page.locator('.menu-quiz-offer')
/** What a wine has to say is in the part a tap opens (#1017). A locked wine has none. */
const openAll = (page) => page.evaluate(() => document.querySelectorAll('.menu-open[aria-expanded=false]').forEach((button) => button.click()))
const lines = (page) => page.locator('.menu-line').allInnerTexts()
const addTab = (page) => page.getByRole('navigation', { name: 'Tab bar' }).getByRole('button', { name: 'Add' }).click()
const choosePhoto = (page, mode) => page.locator('.menu-scan input[type=file]').nth(mode === 'shelf' ? 1 : 0).setInputFiles({ name: 'menu.png', mimeType: 'image/png', buffer: photo })

async function assertUnranked(page, count) {
  await offer(page).waitFor()
  assert.equal(await page.locator('.menu-result').count(), count)
  assert.equal(await page.locator('.menu-score, .best-pick').count(), 0, 'a match or a top pick shows')
  await openAll(page)
  const text = await page.locator('.menu-scan').innerText()
  assert.doesNotMatch(text, /%|Top pick|Rate a few wines first|Rankings are in|Share this pick/i)
  assert.equal(await offer(page).locator('.menu-quiz-offer-text').innerText(), LINE)
  assert.equal(await offer(page).locator('button').count(), 1)
}

async function assertFits(page) {
  const problems = await page.evaluate(() => {
    const bad = []
    if (document.documentElement.scrollWidth > innerWidth) bad.push('sideways scroll')
    for (const el of document.querySelectorAll('.menu-quiz-offer *, .menu-line, .menu-unscored, .menu-reason, .menu-desc, .menu-price, .predicted-score, .menu-save-btn')) {
      const box = el.closest('.menu-quiz-offer, .menu-result').getBoundingClientRect()
      const r = el.getBoundingClientRect()
      if (r.left < box.left || r.right > box.right + 0.5 || el.scrollWidth > el.clientWidth + 1) bad.push(`${el.className} leaves its card`)
    }
    const button = document.querySelector('.menu-quiz-offer button')?.getBoundingClientRect()
    if (button && button.height < 44) bad.push('the quiz button is under 44px')
    return bad
  })
  assert.deepEqual(problems, [])
}

const LOVES_MALBEC = ["Remember wines I've liked", 'Red', 'Dry', 'Smooth', 'Strong and black', 'Cream', 'Rarely', 'grapes', 'Mix it up', '$15–30']

async function takeQuiz(page, answers = LOVES_MALBEC) {
  const dialog = page.locator('.taste-quiz')
  for (const [i, answer] of answers.entries()) {
    await dialog.getByText(`${i + 1} of `).waitFor()
    if (answer === 'skip') await dialog.getByRole('button', { name: 'Skip this question' }).click()
    else if (answer === 'grapes') await dialog.locator('li', { hasText: 'Malbec' }).getByRole('button', { name: 'Love' }).click()
    else await dialog.locator('.taste-quiz-option').filter({ has: page.getByText(answer, { exact: true }) }).click()
    if (answer === 'Red' || answer === 'grapes' || answer === "I'm just starting out") await dialog.getByRole('button', { name: 'Continue' }).click()
  }
  await dialog.getByText('Your taste', { exact: true }).waitFor()
}

let failed = 0
async function run(name, options, walk) {
  if (process.env.ONLY && process.env.ONLY !== name) return
  let scans = 0
  let page
  try {
    page = await openApp({
      tabBar: 'ios', account: 'guest', ...app(options),
      routes: {
        'GET /rest/v1/wines': [],
        'POST /functions/v1/scan-menu': () => ({ status: 200, body: { wines: options.list ?? (scans++ ? second : scanned), remaining: options.remaining ?? 1 } }),
        ...options.routes,
      },
    })
    const shot = (step) => page.screenshot({ path: join(out, `${name}-${step}.png`) })
    await walk(page, shot, () => scans)
    console.log(`ok   ${name}`)
  } catch (error) {
    failed++
    await page?.screenshot({ path: join(out, `${name}-FAILED.png`) }).catch(() => {})
    console.log(`FAIL ${name}\n     ${error.message}`)
  } finally {
    await page?.close()
  }
}
const app = ({ remaining: _, list: __, ...options }) => options

for (const size of ['375x667', '430x932']) {
  for (const theme of ['red', 'white']) {
    for (const textScale of [100, 150]) {
      const name = `${size}-${theme}-${textScale}`
      await run(name, app({ size, theme, textScale }), async (page, shot, scans) => {
        await addTab(page)
        // Said for a menu or a shelf; the tab may open on Label (#1016).
        await page.locator('.finder-modes').getByText('Menu', { exact: true }).click()
        await page.getByText('Rate a few wines first').waitFor()
        await choosePhoto(page, 'menu')
        await assertUnranked(page, 4)
        await page.waitForTimeout(300)
        await assertFits(page)
        await assertClearOfTabBar(offer(page).locator('button'))
        await shot('1-unranked')
        const before = await lines(page)
        const headerBefore = (await page.locator('.menu-results-header').boundingBox()).y
        const status = await page.locator('.menu-scan-quota').innerText()

        await offer(page).getByRole('button').click()
        await page.locator('.taste-quiz').getByRole('button', { name: 'Close quiz' }).click()
        await page.locator('.taste-quiz').waitFor({ state: 'detached' })
        await assertUnranked(page, 4)
        assert.deepEqual(await lines(page), before, 'closing the quiz changed the results')

        await offer(page).getByRole('button').click()
        await takeQuiz(page)
        assert.equal(await page.getByRole('button', { name: 'Scan a wine list' }).count(), 0)
        await shot('2-quiz-end')
        await page.getByRole('button', { name: 'See your matches' }).click()
        await page.locator('.taste-quiz').waitFor({ state: 'detached' })
        await page.waitForTimeout(300)
        const header = await page.locator('.menu-results-header').boundingBox()
        // At the top, or where it was before the quiz when a short list left the page no room to bring it there.
        assert.ok(header.y >= 0 && (header.y < 200 || header.y === headerBefore), `the results header is at ${header.y}px, from ${headerBefore}px`)
        assert.ok(header.y + header.height < Number(size.split('x')[1]) / 2, 'the results are below the middle of the screen')
        const after = await lines(page)
        assert.equal(after[0], '2020 Orchard Bend Malbec')
        assert.match(await page.locator('.menu-result').first().innerText(), /^Top pick/i)
        assert.deepEqual([...after].sort(), [...before].sort())
        assert.equal(await page.locator('.menu-score').count(), 4)
        assert.equal(await offer(page).count(), 0)
        assert.equal(await page.getByText('Rate a few wines first').count(), 0)
        assert.equal(await page.locator('.menu-scan-quota').innerText(), status, 'the free scans left changed')
        assert.equal(scans(), 1, 'the quiz sent another scan')
        await assertFits(page)
        await shot('3-ranked')
      })
    }
  }
}

await run('shelf-two-photos', {}, async (page, shot, scans) => {
  await addTab(page)
  await choosePhoto(page, 'shelf')
  await assertUnranked(page, 4)
  await choosePhoto(page, 'shelf') // a new shelf, not an added photo
  await assertUnranked(page, 2)
  const picker = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Add another photo' }).click()
  await (await picker).setFiles({ name: 'shelf.png', mimeType: 'image/png', buffer: photo })
  await page.waitForTimeout(800)
  await assertUnranked(page, 2)
  await offer(page).getByRole('button').click()
  await takeQuiz(page)
  await page.getByRole('button', { name: 'See your matches' }).click()
  assert.match((await lines(page))[0], /Second Photo Malbec/)
  assert.equal(scans(), 3)
  await shot('ranked')
})

await run('last-free-scan', { remaining: 0, theme: 'white' }, async (page, shot) => {
  // The Upgrade line starts where the card above it does, with room below it.
  const spaced = async () => {
    const note = await page.locator('.menu-results-note').last().boundingBox()
    const header = await page.locator('.menu-results-header').boundingBox()
    const list = await page.locator('.menu-results').boundingBox()
    assert.ok(note.x - header.x <= 4, `the line is indented ${note.x - header.x}px`)
    assert.ok(list.y - (note.y + note.height) >= 10, `the line is ${list.y - (note.y + note.height)}px from the first card`)
  }
  await addTab(page)
  await choosePhoto(page, 'menu')
  await assertUnranked(page, 4)
  const locked = async () => {
    assert.equal(await page.locator('.menu-reason, .menu-taste, .menu-save-btn, .menu-desc').count(), 0, 'a Pro detail shows')
    await page.getByText('for the reasons and to save a bottle.').waitFor()
  }
  await locked()
  await spaced()
  await shot('1-unranked')
  await offer(page).getByRole('button').click()
  await takeQuiz(page)
  await page.getByRole('button', { name: 'See your matches' }).click()
  assert.equal(await page.locator('.menu-score').count(), 4)
  await page.getByText('Rankings are in.').waitFor()
  await locked()
  await spaced()
  await shot('2-ranked')
})

// The account answers "no quiz" only after the quiz was taken here: the answers stay.
let release
const held = new Promise((resolve) => { release = resolve })
let holding = false
let answeredLate = false
await run('slow-account', {
  tabBar: null, // the drawn iOS bar doesn't survive a reload
  routes: {
    'GET /rest/v1/profiles': (request) => {
      if (!holding || request.url.searchParams.get('select') !== 'taste_prior') return undefined
      return held.then(() => {
        answeredLate = true
        return { status: 200, body: { taste_prior: null } }
      })
    },
  },
}, async (page) => {
  holding = true
  await page.reload()
  await page.locator('.tabs-dock').getByRole('button', { name: 'Add' }).click()
  await choosePhoto(page, 'menu')
  await assertUnranked(page, 4)
  await offer(page).getByRole('button').click()
  await takeQuiz(page)
  release()
  await page.waitForTimeout(500)
  assert.ok(answeredLate)
  await page.getByRole('button', { name: 'See your matches' }).click()
  assert.equal(await page.locator('.menu-score').count(), 4)
  const kept = await page.evaluate(() => Object.keys(localStorage).some((key) => key.startsWith('decanti.taste-prior.v1.')))
  assert.ok(kept, 'the late answer wiped the quiz')
})

// The quiz says nothing about these lists (criterion 9): no percentages, one plain line.
for (const [name, list, answers] of [['regional-after-quiz', REGIONAL, DINNER], ['beginner-not-sure', BEGINNER, UNSURE]]) {
  for (const size of ['375x667', '430x932']) {
    for (const theme of ['red', 'white']) {
      for (const textScale of [100, 150]) {
        await run(`${name}-${size}-${theme}-${textScale}`, { list, size, theme, textScale, tabBar: null }, async (page, shot) => {
          await page.locator('.tabs-dock').getByRole('button', { name: 'Add' }).click()
          await choosePhoto(page, 'menu')
          await assertUnranked(page, list.length)
          const before = await lines(page)
          await offer(page).getByRole('button').click()
          await takeQuiz(page, answers)
          await page.getByRole('button', { name: 'See your matches' }).click()
          await page.locator('.taste-quiz').waitFor({ state: 'detached' })
          await assertNoMatch(page, list.length)
          assert.deepEqual(await lines(page), before, 'the list moved')
          await page.waitForTimeout(300)
          await assertFits(page)
          await shot('no-match')
          // Scanned again with the quiz taken: still unmatched, still no offer.
          await choosePhoto(page, 'menu')
          await page.waitForTimeout(500)
          await assertNoMatch(page, list.length)
        })
      }
    }
  }
}

// Rated wines, but nothing on this list they say anything about.
for (const [theme, textScale, remaining] of [['red', 100, 1], ['white', 150, 0]]) {
  await run(`rated-no-match-${theme}-${textScale}`, {
    list: UNRATED, theme, textScale, remaining, routes: { 'GET /rest/v1/wines': () => undefined },
  }, async (page, shot) => {
    await addTab(page)
    await choosePhoto(page, 'menu')
    await assertNoMatch(page, UNRATED.length)
    await assertFits(page)
    await shot('no-match')
  })
}

// The cellar answers only after the scan: nothing moves until the update is tapped (#569).
const { body: rated } = await createBackend({ account: 'pro' }).handle({ method: 'GET', url: `${BACKEND}/rest/v1/wines?select=*&user_id=eq.${USER_ID}`, headers: {}, body: null })
let sendCellar
const cellarHeld = new Promise((resolve) => { sendCellar = resolve })
let holdCellar = false
await run('slow-cellar', {
  tabBar: null,
  routes: { 'GET /rest/v1/wines': () => (holdCellar ? cellarHeld.then(() => ({ status: 200, body: rated })) : { status: 200, body: [] }) },
}, async (page, shot, scans) => {
  holdCellar = true
  await page.reload()
  await page.locator('.tabs-dock').getByRole('button', { name: 'Add' }).click()
  await choosePhoto(page, 'menu')
  await assertUnranked(page, 4)
  sendCellar()
  const update = page.getByRole('button', { name: 'Update list' })
  await update.waitFor()
  await assertUnranked(page, 4)
  await page.waitForTimeout(800) // a tap in the first moments does nothing
  await update.click()
  await page.locator('.menu-score').first().waitFor()
  assert.equal(await page.locator('.menu-score').count(), 4)
  assert.equal(await page.locator('.best-pick').count(), 1)
  assert.equal(await offer(page).count(), 0)
  assert.equal(scans(), 1)
  await shot('ranked')
})

await run('with-ratings', { routes: { 'GET /rest/v1/wines': () => undefined } }, async (page, shot) => {
  await addTab(page)
  await choosePhoto(page, 'menu')
  await page.locator('.menu-result').first().waitFor()
  assert.equal(await offer(page).count(), 0)
  // The rated wines, all red, say nothing about the white.
  assert.equal(await page.locator('.menu-score').count(), 3)
  assert.equal(await page.locator('.menu-unscored').count(), 1)
  assert.equal(await page.locator('.best-pick').count(), 0, 'the three share 75%')
  await shot('results')
})

// A ranked list with wines nothing is known about, and one with a shared top percentage (#565).
const UNSCORED = 'Not enough to match this one'
const WITH_UNKNOWNS = [
  { vintage: '2016', name: 'Collines Rhodaniennes Grande Selection', price: '$118 / $1,250', description: 'Cellar selection' },
  { vintage: '2020', name: 'Orchard Bend Malbec', price: '$39' },
  { vintage: '2021', name: 'House Selection', price: '$48' },
  { vintage: '2022', name: 'Hill House Merlot', price: '$52' },
  { vintage: 'NV', name: 'Vin de Pays', price: null },
]
const TIED = [WITH_UNKNOWNS[1], { vintage: '2019', name: 'Second Row Malbec', price: '$64' }, ...WITH_UNKNOWNS.slice(2)]

/** `scored` cards with a percentage come first, then the unknown ones in the order they were read. `guess`: the cellar gives those a likely score too, as the form would (#960). */
async function assertRanked(page, { list, scored, topPick, locked = false, guess = false }) {
  await page.locator('.menu-score').first().waitFor()
  await openAll(page)
  const cards = await page.locator('.menu-result').evaluateAll((els) => els.map((el) => {
    const line = el.querySelector('.menu-line')
    const quiet = el.querySelector('.menu-unscored')?.getBoundingClientRect()
    return {
      text: el.innerText, match: el.querySelector('.menu-score')?.getAttribute('aria-label') ?? null,
      labels: el.querySelectorAll('[aria-label*="match"]').length, likely: el.querySelectorAll('.predicted-score').length,
      badge: el.querySelectorAll('.best-pick').length, name: line.innerText,
      left: line.getBoundingClientRect().left,
      lineGap: quiet ? quiet.top - line.getBoundingClientRect().bottom : null,
    }
  }))
  assert.equal(cards.length, list.length)
  assert.deepEqual(cards.map((c) => c.match !== null), cards.map((_, i) => i < scored), 'which cards show a percentage')
  assert.deepEqual(cards.map((c) => c.badge), cards.map((_, i) => (topPick && i === 0 ? 1 : 0)), 'which card is the top pick')
  assert.deepEqual(cards.map((c) => /Share this pick/.test(c.text)), cards.map((_, i) => !locked && i === 0), 'which card can be shared')
  const unknown = cards.slice(scored)
  // The top pick is a card of its own; every row keeps one edge, with a match or without.
  const edge = cards[topPick ? 1 : 0].left
  const read = list.map((w) => w.name).filter((name) => unknown.some((c) => c.name.includes(name)))
  unknown.forEach((c, i) => {
    assert.ok(c.name.includes(read[i]), 'the unknown wines moved')
    assert.ok(c.text.includes(UNSCORED), `${c.name} does not say why it has no score`)
    assert.ok(c.lineGap >= 0 && c.lineGap < 12, `the line is ${c.lineGap}px under the name`)
    assert.ok(Math.abs(c.left - edge) <= 0.5, `the name starts ${c.left - edge}px from the edge the other rows' names share`)
    assert.deepEqual([c.labels, c.likely], [0, guess ? 1 : 0], `${c.name} shows a match, or a guess nothing backs, or lacks one`)
    assert.doesNotMatch(c.text, /\d%|New territory|in your cellar yet|You haven't rated/i)
  })
  for (const c of cards.slice(0, scored)) assert.ok(!c.text.includes(UNSCORED))
}

for (const [name, list, scored, topPick] of [['unknowns', WITH_UNKNOWNS, 2, true], ['tied', TIED, 3, false]]) {
  for (const size of ['375x667', '430x932']) {
    for (const theme of ['red', 'white']) {
      for (const textScale of [100, 150]) {
        await run(`${name}-${size}-${theme}-${textScale}`, { list, size, theme, textScale }, async (page, shot) => {
          await addTab(page)
          await choosePhoto(page, 'menu')
          await assertUnranked(page, list.length)
          assert.equal(await page.getByText(UNSCORED).count(), 0, 'the line shows on an unranked list')
          await offer(page).getByRole('button').click()
          await takeQuiz(page)
          await page.getByRole('button', { name: 'See your matches' }).click()
          await page.locator('.taste-quiz').waitFor({ state: 'detached' })
          await assertRanked(page, { list, scored, topPick })
          await page.waitForTimeout(300)
          await assertFits(page)
          await shot('1-top')
          await page.locator('.menu-result').nth(scored).evaluate((el) => el.scrollIntoView({ block: 'start' }))
          await shot('2-unknown')
        })
      }
    }
  }
}

// The same with rated wines (a likely score, or its locked prompt, on every wine), and with details locked.
for (const [name, options, locked] of [
  ['unknowns-rated-free', { account: 'free' }, false], ['unknowns-rated-pro', { account: 'pro' }, false],
  ['unknowns-locked', { account: 'free', remaining: 0, theme: 'white' }, true], ['unknowns-locked-150', { account: 'free', remaining: 0, textScale: 150 }, true],
]) {
  const list = [...UNRATED, scanned[0]]
  await run(name, { list, ...options, routes: { 'GET /rest/v1/wines': () => undefined, 'HEAD /rest/v1/menu_scan_usage': () => ({ headers: { 'content-range': '*/0' }, body: '' }) } }, async (page, shot) => {
    await addTab(page)
    await choosePhoto(page, 'menu')
    await page.locator('.menu-score').first().waitFor()
    const scored = await page.locator('.menu-score').count()
    assert.ok(scored < list.length, 'the case needs an unknown wine')
    await assertRanked(page, { list, scored, topPick: scored === 1, locked, guess: !locked })
    assert.equal(await page.locator('.predicted-score').count(), locked ? 0 : list.length)
    await page.waitForTimeout(300)
    await assertFits(page)
    await shot('ranked')
  })
}

console.log(failed ? `${failed} walks failed` : `All walks passed. Screenshots: ${out}`)
process.exitCode = failed ? 1 : 0
