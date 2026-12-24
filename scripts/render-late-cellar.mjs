/**
 * Walks scan results made before the cellar has loaded (#569) in the real app: a
 * late cellar never moves the list by itself, a line offers the update, and the
 * tap gives what a scan made then would. A scan still running when the cellar
 * comes uses it. Another account never sees the results.
 * Run by hand, not by `npm test`: it uses the render harness
 * (docs/RENDER_HARNESS.md), which needs Playwright.
 *
 *   node scripts/render-late-cellar.mjs <screenshot folder>
 *   ONLY=shelf-added runs one walk
 */
import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { BACKEND, SECOND_USER_ID, USER_ID, createBackend } from './harness/backend.mjs'
import { finishSignIn, openApp } from './harness/index.mjs'

const [out = join(tmpdir(), 'late-cellar')] = process.argv.slice(2)
mkdirSync(out, { recursive: true })

/** A quiz that loves Malbec, so the list is ranked without the cellar. */
const QUIZ = {
  version: 1, target: { sweetness: 5, tannin: 75, acidity: 40, body: 80, fizz: 20 },
  types: { Red: 7.5, White: 5.5, 'Rosé': 5.5, Sparkling: 4.5, Dessert: 5.5, Fortified: 5.5, Orange: 5.5 },
  grapes: { malbec: 8.5 }, adventure: 0.5, answers: { types: ['Red'], grapes: { malbec: 'love' } }, completedAt: 1,
}
const wine = (name, price, vintage = '2021') => ({ vintage, name, price })
const MENU = [
  wine('Orchard Bend Malbec', '$39'), { ...wine('Plain Creek Pinot Noir', '$48'), description: 'Cherry and spice' },
  wine('Hill House Grande Selection', '$52'), wine('House Pour', '$12'),
]
const SHELF = [MENU[0], MENU[3]]
const MORE = [MENU[2], wine('Second Row Merlot', '$30')]

const { body: rows } = await createBackend({ account: 'pro' }).handle({ method: 'GET', url: `${BACKEND}/rest/v1/wines?select=*&user_id=eq.${USER_ID}`, headers: {}, body: null })
/** The account's cellar: the Grande Selection at 9, one Merlot. */
const CELLAR = [['Hill House Grande Selection', '', 9], ['Old Mill Merlot', 'Merlot', 6]].map(([name, varietal, rating], i) => ({
  ...rows.filter((r) => r.status === 'tried')[i], name, winery: '', vintage: 2021, type: 'Red', varietal, region: '', rating, rating_enjoyment: rating,
}))

// A photo of a printed list, for the basic scan; any photo does for the AI one.
const pixel = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')
const chooser = (page, mode) => page.locator('.menu-scan input[type=file]').nth(mode === 'shelf' ? 1 : 0)
const choose = (page, mode, buffer = pixel) => chooser(page, mode).setInputFiles({ name: 'menu.png', mimeType: 'image/png', buffer })
const cards = (page) => page.locator('.menu-result').evaluateAll((els) => els.map((el) => ({
  name: el.querySelector('.menu-line').innerText.replace(/^top pick\s*/i, ''),
  match: el.querySelector('.menu-score')?.getAttribute('aria-label') ?? null,
  top: el.querySelectorAll('.best-pick').length > 0,
  owned: /In your cellar/.test(el.querySelector('.menu-save-btn')?.innerText ?? ''),
  unknown: el.innerText.includes('Not enough to score this one'),
})))
const card = (page, name) => page.locator('.menu-result', { hasText: name })
const places = (page) => page.locator('.menu-result').evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().top)))
const line = (page) => page.locator('.menu-update')
const said = (page) => page.locator('.menu-scan > [role=status]').innerText()
const names = (list) => list.map((c) => c.name)
/** As WebKit: the browser doesn't hold the page still when something is added above. */
const noAnchoring = (page) => page.addStyleTag({ content: '* { overflow-anchor: none !important }' })

/** The cellar comes: the line appears, and every card stays as it was, where it was. */
async function offeredWithoutMoving(page, cellar) {
  await page.waitForTimeout(600)
  const before = [await cards(page), await places(page)]
  cellar.open()
  await line(page).waitFor()
  await page.waitForTimeout(600)
  assert.deepEqual(await cards(page), before[0], 'the list moved by itself')
  // A pixel of rounding when the page is held in place.
  const moved = (await places(page)).map((top, i) => Math.abs(top - before[1][i]))
  assert.ok(Math.max(...moved) <= 1, `the cards moved ${Math.max(...moved)}px`)
  assert.match(await line(page).innerText(), /^Your cellar has loaded\.\s+Update list$/)
  assert.equal(await said(page), 'Your cellar has loaded. You can update the list.')
  assert.equal(await page.evaluate(() => document.activeElement?.closest('.menu-update') ?? null), null, 'focus was taken')
  return before[0]
}

async function update(page) {
  await line(page).getByRole('button', { name: 'Update list' }).click()
  await line(page).waitFor({ state: 'detached' })
  await page.waitForTimeout(500)
  assert.equal(await page.evaluate(() => document.activeElement?.className), 'menu-results-title', 'focus')
  const after = await cards(page)
  assert.equal(await said(page), `List updated. ${after[0].name} is now first.`)
  const top = await page.locator('.menu-results-header').evaluate((el) => el.getBoundingClientRect().top)
  assert.ok(top >= 0 && top < 100, `the new list starts at ${top}`)
  return after
}
const gate = () => {
  let open
  const wait = new Promise((resolve) => { open = resolve })
  return { open: () => open(), wait }
}
async function until(what, check) {
  for (let i = 0; i < 100; i++) {
    if (await check()) return
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  throw new Error(`never happened: ${what}`)
}

let failed = 0
/**
 * Opens the app, then starts it again with the cellar held until `cellar.open()`.
 * `copy` is what the phone already has of it; without one the phone has nothing.
 */
async function run(name, { rows: late = CELLAR, copy = null, quiz = QUIZ, scans, ...options }, walk) {
  if (process.env.ONLY && process.env.ONLY !== name) return
  let page
  const cellar = gate()
  const seen = { holding: false, scans: 0 }
  try {
    page = await openApp({
      account: 'pro', ...options,
      routes: {
        'GET /rest/v1/wines': () => {
          if (!seen.holding) return { status: 200, body: copy ?? [] }
          return cellar.wait.then(() => ({ status: 200, body: late }))
        },
        'GET /rest/v1/profiles': (request) => (request.url.searchParams.get('select') === 'taste_prior' ? { status: 200, body: { taste_prior: quiz } } : undefined),
        'POST /functions/v1/scan-menu': () => scans(seen.scans++),
        ...options.routes,
      },
    })
    // A first visit leaves an empty copy on the phone, which isn't what a late cellar meets.
    if (!copy) await page.evaluate(() => Object.keys(localStorage).filter((k) => /cellar/i.test(k)).forEach((k) => localStorage.removeItem(k)))
    seen.holding = true
    await page.reload()
    await page.locator('.tabs-dock').getByRole('button', { name: 'Add' }).click()
    await walk(page, { cellar, seen, shot: (step) => page.screenshot({ path: join(out, `${name}-${step}.png`) }) })
    console.log(`ok   ${name}`)
  } catch (error) {
    failed++
    await page?.screenshot({ path: join(out, `${name}-FAILED.png`) }).catch(() => {})
    console.log(`FAIL ${name}\n     ${error.message}`)
  } finally {
    await page?.close()
  }
}
const answers = (...lists) => (n) => ({ status: 200, body: { wines: lists[n] ?? lists.at(-1), remaining: 40 } })

/** What a scan made once the cellar is here says: the reference every late list must equal. */
async function asScannedNow(page, mode) {
  await choose(page, mode)
  await page.locator('.scan-pour-overlay').waitFor({ state: 'detached' }).catch(() => {})
  await page.waitForTimeout(500)
  return cards(page)
}

for (const size of ['375x667', '430x932']) {
  for (const theme of ['red', 'white']) {
    await run(`after-${size}-${theme}`, { size, theme, scans: answers(MENU) }, async (page, { cellar, seen, shot }) => {
      await choose(page, 'menu')
      await page.locator('.menu-score').first().waitFor()
      const first = await cards(page)
      const rated = first.find((c) => /Grande/.test(c.name))
      assert.ok(rated.unknown && !rated.match, 'the case needs a ranked list with this wine unknown')
      await card(page, 'Pinot Noir').locator('.menu-taste-toggle').click()
      await card(page, 'Pinot Noir').getByRole('button', { name: 'Save to try' }).click()
      await card(page, 'Pinot Noir').getByRole('button', { name: 'Saved to try' }).waitFor()
      await page.locator('.menu-results-header').evaluate((el) => el.scrollIntoView({ block: 'start' }))
      await shot('1-before')
      const before = await offeredWithoutMoving(page, cellar)
      await line(page).scrollIntoViewIfNeeded()
      await shot('2-line')
      const after = await update(page)
      assert.match(after[0].name, /Grande Selection/)
      assert.deepEqual([after[0].match, after[0].top, after[0].owned, after[0].unknown], ['90% match', true, true, false])
      assert.notDeepEqual(names(after), names(before))
      assert.equal(await card(page, 'Pinot Noir').locator('.menu-taste-toggle').getAttribute('aria-expanded'), 'true')
      assert.equal(await card(page, 'Pinot Noir').getByRole('button', { name: 'Saved to try' }).count(), 1)
      assert.equal(await page.locator('.menu-taste.open').count(), 1)
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, 'sideways scroll')
      assert.equal(await page.getByRole('dialog').count(), 0, 'a sheet opened')
      assert.equal(seen.scans, 1, 'scored again without another scan')
      await shot('3-updated')
      assert.deepEqual(await asScannedNow(page, 'menu'), after, 'a scan made now says something else')
    })
  }
}

// The UX review's wrong save: large text, a finger over one wine's button as the cellar comes.
const LONG = [...MENU, wine('Second Row Merlot', '$30')]
for (const [name, theme, webkit] of [['tap-375-150-red', 'red', false], ['tap-375-150-white', 'white', true]]) {
  await run(name, { theme, textScale: 150, scans: answers(LONG) }, async (page, { cellar, shot }) => {
    if (webkit) await noAnchoring(page)
    await choose(page, 'menu')
    await page.locator('.menu-score').first().waitFor()
    const save = card(page, 'Second Row Merlot').getByRole('button', { name: 'Save to try' })
    await save.evaluate((el) => el.scrollIntoView({ block: 'center' }))
    await page.waitForTimeout(300)
    const box = await save.boundingBox()
    await shot('1-before')
    await offeredWithoutMoving(page, cellar)
    await shot('2-cellar-came')
    const sent = page.waitForRequest((r) => r.method() === 'POST' && /\/rest\/v1\/wines/.test(r.url()))
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
    assert.match((await sent).postData(), /Second Row Merlot/, 'another wine was saved')
    await line(page).scrollIntoViewIfNeeded()
    await shot('3-line')
    await update(page)
    assert.equal(await card(page, 'Second Row Merlot').getByRole('button', { name: 'Saved to try' }).count(), 1)
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, 'sideways scroll')
  })
}

// Read at the top of the results, without the browser's own hold on the page.
await run('line-in-view', { scans: answers(MENU) }, async (page, { cellar, shot }) => {
  await noAnchoring(page)
  await choose(page, 'menu')
  await page.locator('.menu-score').first().waitFor()
  await page.locator('.menu-results-header').evaluate((el) => el.scrollIntoView({ block: 'start' }))
  await offeredWithoutMoving(page, cellar)
  await shot('line')
})

// With nothing to rank by before it, the list waits for the tap as well.
await run('unranked', { quiz: null, scans: answers(MENU) }, async (page, { cellar, shot }) => {
  await choose(page, 'menu')
  await page.locator('.menu-result').first().waitFor()
  assert.equal(await page.locator('.menu-score').count(), 0)
  await offeredWithoutMoving(page, cellar)
  await line(page).scrollIntoViewIfNeeded()
  await shot('line')
  await update(page)
  assert.ok(await page.locator('.menu-score').count() > 0)
})

// The phone's copy, then the account: each can offer, neither moves the list.
await run('copy-then-account', { copy: [CELLAR[1]], scans: answers(MENU) }, async (page, { cellar }) => {
  await choose(page, 'menu')
  await page.locator('.menu-result').first().waitFor()
  // The copy comes after 3 seconds. It changes these cards, so it is offered.
  await line(page).waitFor()
  await update(page)
  await offeredWithoutMoving(page, cellar)
  const after = await update(page)
  assert.equal(after[0].match, '90% match')
  assert.deepEqual(await asScannedNow(page, 'menu'), after)
})

const during = gate()
await run('during-menu', { scans: async (n) => {
    if (n === 0) await during.wait
    return answers(MENU)(n)
  } }, async (page, { cellar }) => {
  await choose(page, 'menu')
  await page.waitForTimeout(300)
  cellar.open()
  await page.waitForTimeout(1000)
  during.open()
  await page.locator('.menu-score').first().waitFor()
  const after = await cards(page)
  assert.equal(after[0].match, '90% match')
  assert.equal(await line(page).count(), 0)
  assert.deepEqual(await asScannedNow(page, 'menu'), after)
})

async function addPhoto(page) {
  const picker = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Add another photo' }).click()
  await (await picker).setFiles({ name: 'shelf.png', mimeType: 'image/png', buffer: pixel })
}
for (const when of ['during', 'after']) {
  const second = gate()
  await run(`shelf-added-${when}`, { scans: async (n) => {
      if (n === 1) await second.wait
      return answers(SHELF, MORE, SHELF, MORE)(n)
    } }, async (page, { cellar, shot }) => {
    await choose(page, 'shelf')
    await page.locator('.menu-score').first().waitFor()
    await addPhoto(page)
    await page.waitForTimeout(300)
    if (when === 'during') cellar.open()
    await page.waitForTimeout(700)
    second.open()
    await until('both photos are listed', async () => (await cards(page)).length === 4)
    if (when === 'after') {
      await offeredWithoutMoving(page, cellar)
      await update(page)
    }
    await until('the card is scored', async () => (await cards(page))[0].match === '90% match')
    assert.equal(await line(page).count(), 0)
    const after = await cards(page)
    await shot('after')
    await choose(page, 'shelf')
    await until('a new shelf', async () => (await cards(page)).length === 2)
    await addPhoto(page)
    await until('both photos again', async () => (await cards(page)).length === 4)
    assert.deepEqual(after, await cards(page), 'the same photos scanned now say something else')
  })
}

// The basic scan, on a printed list, by a free account with no AI scans left.
await run('during-basic', { account: 'free', scans: answers(MENU) }, async (page, { cellar, seen }) => {
  const paper = await page.context().newPage()
  await paper.setContent(`<body style="font:34px Georgia;background:#fff;padding:40px;width:900px">${MENU.map((w) => `<p>${w.vintage} ${w.name} ${w.price.slice(1)}</p>`).join('')}`)
  const buffer = await paper.screenshot()
  await paper.close()
  await choose(page, 'menu', buffer)
  await page.getByText('Reading menu…').waitFor()
  cellar.open()
  await page.locator('.menu-result').first().waitFor({ timeout: 90_000 })
  const after = await cards(page)
  assert.match(after[0].name, /Grande Selection/)
  assert.equal(after[0].match, '90% match')
  assert.equal(await line(page).count(), 0)
  assert.equal(seen.scans, 0)
})

// A cellar that changes nothing: no line, the page doesn't move and nothing on it resets.
await run('nothing-changes', { rows: [], scans: answers(MENU) }, async (page, { cellar, shot }) => {
  await choose(page, 'menu')
  await page.locator('.menu-score').first().waitFor()
  await card(page, 'Pinot Noir').locator('.menu-taste-toggle').click()
  await page.waitForTimeout(500)
  await card(page, 'House Pour').evaluate((el) => el.scrollIntoView({ block: 'end' }))
  await page.locator('.menu-result').evaluateAll((els) => els.forEach((el) => { el.dataset.same = '1' }))
  const place = () => page.locator('.menu-result').evaluateAll((els) => els.map((el) => el.getBoundingClientRect().top))
  const before = [await place(), await cards(page)]
  cellar.open()
  await page.waitForTimeout(1500)
  assert.deepEqual([await place(), await cards(page)], before)
  assert.equal(await line(page).count(), 0)
  assert.equal(await said(page), '')
  assert.equal(await page.locator('.menu-result[data-same]').count(), MENU.length, 'the cards were made again')
  assert.equal(await page.locator('.menu-taste.open').count(), 1)
  await shot('after')
})

// After the update a save leaves the list alone, also once it reaches the account.
// (Adding to the cellar opens the Cellar tab, which ends the results.)
await run('own-save', { scans: answers(MENU) }, async (page, { cellar }) => {
  await choose(page, 'menu')
  await page.locator('.menu-score').first().waitFor()
  await offeredWithoutMoving(page, cellar)
  await update(page)
  const before = await cards(page)
  const saved = page.waitForResponse((r) => r.request().method() === 'POST' && /\/rest\/v1\/wines/.test(r.url()))
  await card(page, 'Pinot Noir').getByRole('button', { name: 'Save to try' }).click()
  await saved
  await page.waitForTimeout(1000)
  assert.deepEqual(await cards(page), before)
  assert.equal(await line(page).count(), 0)
  assert.equal(await card(page, 'Pinot Noir').getByRole('button', { name: 'Saved to try' }).count(), 1)
})

// A guest scans, then signs in to another account: the first results are never seen there.
const second = (request) => Buffer.from((request.headers.authorization ?? '').split('.')[1] ?? '', 'base64url').toString().includes(SECOND_USER_ID)
const later = gate()
await run('account-switch', {
  account: 'guest', emailAccount: 'pro', phone: 'ios', scans: answers(MENU),
  routes: {
    // The second account's cellar is held too, so nothing but the switch can clear the list.
    'GET /rest/v1/wines': (request) => (second(request) ? later.wait.then(() => undefined) : { status: 200, body: CELLAR }),
    'GET /rest/v1/profiles': (request) => (!second(request) && request.url.searchParams.get('select') === 'taste_prior' ? { status: 200, body: { taste_prior: QUIZ } } : undefined),
  },
}, async (page, { shot }) => {
  const settle = () => page.waitForTimeout(600)
  await choose(page, 'menu')
  await page.locator('.menu-score').first().waitFor()
  assert.equal((await cards(page))[0].match, '90% match')
  await page.getByRole('button', { name: 'Save · Pro' }).first().click()
  await page.getByRole('button', { name: 'Save your account to continue' }).click()
  await page.getByRole('dialog', { name: 'Save your account' }).waitFor()
  await settle()
  await page.getByRole('button', { name: 'Continue with Google' }).click()
  await settle()
  await finishSignIn(page, { error: 'Identity is already linked to another user' })
  await page.getByRole('button', { name: 'Sign in with Google', exact: true }).click()
  await settle()
  await finishSignIn(page)
  await page.getByRole('dialog', { name: 'Save your account' }).waitFor({ state: 'detached', timeout: 15_000 })
  await page.waitForTimeout(1500)
  const user = await page.evaluate(() => Object.entries(localStorage).filter(([k]) => /auth-token/.test(k)).map(([, v]) => JSON.parse(v).user?.id)[0])
  assert.equal(user, SECOND_USER_ID, 'the second account is signed in')
  assert.equal(await page.locator('.menu-result').count(), 0, 'the first account’s results are still here')
  later.open()
  await page.waitForTimeout(1500)
  assert.equal(await page.locator('.menu-result, .menu-update').count(), 0)
  await shot('after')
})

console.log(failed ? `${failed} walks failed` : `All walks passed. Screenshots: ${out}`)
process.exitCode = failed ? 1 : 0
