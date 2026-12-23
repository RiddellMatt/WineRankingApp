/**
 * Walks a first scan by someone with no ratings and no taste quiz (#493) in the
 * real app: nothing is ranked, closing the quiz changes nothing, finishing it
 * ranks the same wines without another scan. Screenshots at both sizes, both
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

const offer = (page) => page.locator('.menu-quiz-offer')
const lines = (page) => page.locator('.menu-line').allInnerTexts()
const addTab = (page) => page.getByRole('navigation', { name: 'Tab bar' }).getByRole('button', { name: 'Add' }).click()
const choosePhoto = (page, mode) => page.locator('.menu-scan input[type=file]').nth(mode === 'shelf' ? 1 : 0).setInputFiles({ name: 'menu.png', mimeType: 'image/png', buffer: photo })

async function assertUnranked(page, count) {
  await offer(page).waitFor()
  assert.equal(await page.locator('.menu-result').count(), count)
  assert.equal(await page.locator('.menu-score, .best-pick').count(), 0, 'a match or a top pick shows')
  const text = await page.locator('.menu-scan').innerText()
  assert.doesNotMatch(text, /%|Top pick|Rate a few wines first|Rankings are in|Share this pick/i)
  assert.equal(await offer(page).locator('p').innerText(), LINE)
  assert.equal(await offer(page).locator('button').count(), 1)
}

async function assertFits(page) {
  const problems = await page.evaluate(() => {
    const bad = []
    if (document.documentElement.scrollWidth > innerWidth) bad.push('sideways scroll')
    for (const el of document.querySelectorAll('.menu-quiz-offer *, .menu-line, .menu-desc, .menu-price, .menu-save-btn')) {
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

async function takeQuiz(page) {
  const dialog = page.locator('.taste-quiz')
  const answers = ["Remember wines I've liked", 'Red', 'Dry', 'Smooth', 'Strong and black', 'Cream', 'Rarely', 'grapes', 'Mix it up', '$15–30']
  for (const [i, answer] of answers.entries()) {
    await dialog.getByText(`${i + 1} of `).waitFor()
    if (answer === 'grapes') await dialog.locator('li', { hasText: 'Malbec' }).getByRole('button', { name: 'Love' }).click()
    else await dialog.locator('.taste-quiz-option').filter({ has: page.getByText(answer, { exact: true }) }).click()
    if (answer === 'Red' || answer === 'grapes') await dialog.getByRole('button', { name: 'Continue' }).click()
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
      tabBar: 'ios', account: 'guest', ...options,
      routes: {
        'GET /rest/v1/wines': [],
        'POST /functions/v1/scan-menu': () => ({ status: 200, body: { wines: scans++ ? second : scanned, remaining: options.remaining ?? 1 } }),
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
const app = ({ remaining: _, ...options }) => options

for (const size of ['375x667', '430x932']) {
  for (const theme of ['red', 'white']) {
    for (const textScale of [100, 150]) {
      const name = `${size}-${theme}-${textScale}`
      await run(name, app({ size, theme, textScale }), async (page, shot, scans) => {
        await addTab(page)
        await page.getByText('Rate a few wines first').waitFor()
        await choosePhoto(page, 'menu')
        await assertUnranked(page, 4)
        await page.waitForTimeout(300)
        await assertFits(page)
        await assertClearOfTabBar(offer(page).locator('button'))
        await shot('1-unranked')
        const before = await lines(page)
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
        assert.ok(header.y >= 0 && header.y < 200, `the results header is at ${header.y}px`)
        const after = await lines(page)
        assert.match(after[0], /^Top pick\s*2020 Orchard Bend Malbec|^TOP PICK\s*2020 Orchard Bend Malbec/)
        assert.deepEqual(after.map((l) => l.replace(/^top pick\s*/i, '')).sort(), [...before].sort())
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
  await addTab(page)
  await choosePhoto(page, 'menu')
  await assertUnranked(page, 4)
  const locked = async () => {
    assert.equal(await page.locator('.menu-reason, .menu-taste, .menu-save-btn, .menu-desc').count(), 0, 'a Pro detail shows')
    await page.getByText('for the reasons and to save a bottle.').waitFor()
  }
  await locked()
  await shot('1-unranked')
  await offer(page).getByRole('button').click()
  await takeQuiz(page)
  await page.getByRole('button', { name: 'See your matches' }).click()
  assert.equal(await page.locator('.menu-score').count(), 4)
  await page.getByText('Rankings are in.').waitFor()
  await locked()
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

await run('with-ratings', { routes: { 'GET /rest/v1/wines': () => undefined } }, async (page, shot) => {
  await addTab(page)
  await choosePhoto(page, 'menu')
  await page.locator('.menu-result').first().waitFor()
  assert.equal(await offer(page).count(), 0)
  assert.equal(await page.locator('.menu-score').count(), 4)
  assert.equal(await page.locator('.best-pick').count(), 1)
  await shot('results')
})

console.log(failed ? `${failed} walks failed` : `All walks passed. Screenshots: ${out}`)
process.exitCode = failed ? 1 : 0
