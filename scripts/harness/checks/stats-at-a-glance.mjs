import assert from 'node:assert/strict'
import { NOW, USER_ID, wineRow } from '../backend.mjs'
import { assertClearOfTabBar } from '../index.mjs'
import { withApp } from '../check-helpers.mjs'

export const name = 'Stats: five tabs fit every size, theme and large text with nothing cut; cellars of 0, 1, 3 and 200 wines, without prices or scores, claim nothing false; every figure opens its wines, and the locked tab shows it blurred (#1116)'

const TABS = ['Price', 'Type', 'Country', 'Grape', 'Scores']
const TYPES = ['Sparkling', 'Fortified', 'Dessert', 'Red', 'White', 'Rosé', 'Orange']
const REGIONS = ['Rioja', 'Loire Valley, France', 'Tuscany, Italy', 'Mosel, Germany', 'Napa Valley', 'Douro, Portugal', 'Barossa', 'Mendoza', 'Wachau, Austria', 'Santorini, Greece', 'Stellenbosch', 'Somewhere Else']
const GRAPES = ['Gewürztraminer', 'Cabernet Sauvignon, Petit Verdot and Carménère', 'Trousseau', 'Assyrtiko', 'Nebbiolo', 'Riesling', 'Syrah', 'Malbec', 'Furmint', '']
const row = (n, more = {}) => ({ ...wineRow(n % 24, 'tried', USER_ID, NOW), id: `22222222-0000-4000-8000-${String(n + 1).padStart(12, '0')}`, ...more })
const scored = (score) => ({ rating: score, rating_enjoyment: score })
const priced = (price) => ({ price, bottle_price: price, glass_price: null })

/** Every range, scores from 1 to 10, long names, and value ratings that move the cellar score. */
const MANY = Array.from({ length: 200 }, (_, n) => row(n, {
  name: n % 9 === 0 ? 'Weingut Dr. Loosen Erdener Prälat Riesling Auslese Goldkapsel Trockenbeerenauslese' : `Bottle number ${n}`,
  type: TYPES[n % 11 % 7], region: REGIONS[n % 17 % 12], varietal: GRAPES[n % 13 % 10],
  ...priced([12, 20, 30, 60, 140][n % 5]), ...scored([[9, 8.25, 2, 9.25, 7], [1, 7, 10, 8.75, 6]][n % 2][n % 5]),
  ...(n % 4 === 0 ? { rating_value: 5 } : {}),
}))
/** The fixture of the spec: the middle range is best, and each pick ties. */
const MIDDLE = [[20, 8], [30, 9], [80, 7.5]].flatMap(([price, score], n) => [0, 1, 2].map((i) => row(n * 3 + i, { ...priced(price), ...scored(score) })))
const THREE = [row(0, { type: 'Red', region: 'Rioja', varietal: 'Tempranillo' }), row(1, { type: 'White', region: 'Mosel', varietal: 'Riesling' }), row(2, { type: 'Rosé', region: 'Provence', varietal: 'Grenache' })]

const CELLARS = {
  sample: null,
  one: [row(0)],
  three: THREE,
  many: MANY,
  'no prices': Array.from({ length: 12 }, (_, n) => row(n, { price: null, bottle_price: null, glass_price: n < 2 ? 12 + n : null })),
  'no scores': Array.from({ length: 12 }, (_, n) => row(n, scored(0))),
}
const LOOKS = ['375x667', '430x932'].flatMap((size) => ['red', 'white'].flatMap((theme) => [100, 150].map((textScale) => ({ size, theme, textScale }))))

const routes = (rows) => (rows ? { 'GET /rest/v1/wines': () => ({ status: 200, headers: { 'content-range': `*/${rows.length}` }, body: rows }) } : {})
const open = (page) => page.getByRole('navigation', { name: 'Tab bar' }).getByRole('button', { name: 'Stats' }).click()
const pick = (page, tab) => page.locator('.stats-tabs-row').getByRole('button', { name: tab, exact: true }).click()
const heading = (page) => page.locator('.insights h2').first().innerText()
const words = (page) => page.locator('.insights').innerText()
const sheet = (page) => page.locator('.stamp-wines-modal')
const close = async (page) => {
  await sheet(page).getByRole('button', { name: 'Done' }).click()
  await sheet(page).waitFor({ state: 'detached' })
}
const shot = async (page, file) => {
  if (process.env.HARNESS_SHOTS) await page.screenshot({ path: `${process.env.HARNESS_SHOTS}/stats-${file.replaceAll(/[ %]+/g, '-')}.png` })
}

/** Everything wrong with the tab as drawn: past the edge, cut, on top of each other, small to tap, or faint. */
const faults = (page) => page.evaluate(() => {
  const found = []
  const root = document.querySelector('.insights')
  const canvas = document.createElement('canvas').getContext('2d', { willReadFrequently: true })
  const over = (colors) => {
    canvas.clearRect(0, 0, 1, 1)
    for (const color of colors) {
      canvas.fillStyle = color
      canvas.fillRect(0, 0, 1, 1)
    }
    return [...canvas.getImageData(0, 0, 1, 1).data].slice(0, 3)
  }
  const light = (rgb) => {
    const [r, g, b] = rgb.map((v) => v / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
    return 0.2126 * r + 0.7152 * g + 0.0722 * b
  }
  for (const button of root.querySelectorAll('button')) {
    const { width, height } = button.getBoundingClientRect()
    if (width < 43.9 || height < 43.9) found.push(`${button.textContent}: ${width}x${height}px to tap`)
  }
  for (const range of root.querySelectorAll('.insight-range, .price-range-label b')) {
    if (range.getClientRects().length > 1) found.push(`${range.textContent}: on two lines`)
  }
  const texts = []
  for (const element of root.querySelectorAll('*')) {
    if (element.closest('.visually-hidden') || ![...element.childNodes].some((node) => node.nodeType === 3 && node.data.trim())) continue
    const range = document.createRange()
    range.selectNodeContents(element)
    const box = range.getBoundingClientRect()
    const said = element.textContent.trim()
    // The tab row scrolls sideways at large text; its own test is below.
    if (!element.closest('.stats-tabs-row')) {
      if (box.left < 0 || box.right > innerWidth + 0.5) found.push(`${said}: past the edge`)
      const bar = element.closest('.type-mix')?.getBoundingClientRect()
      if (bar && box.right > bar.right) found.push(`${said}: cut by the bar`)
      texts.push({ element, said, box })
    }
    const grounds = []
    for (let at = element; at; at = at.parentElement) grounds.unshift(getComputedStyle(at).backgroundColor)
    const ground = over(['#fff', ...grounds])
    const ink = over([`rgb(${ground.join(' ')})`, getComputedStyle(element).color])
    const [a, b] = [light(ground), light(ink)].sort((x, y) => y - x)
    if ((a + 0.05) / (b + 0.05) < 4.5) found.push(`${said}: contrast ${((a + 0.05) / (b + 0.05)).toFixed(2)}`)
  }
  texts.forEach((a, n) => texts.slice(n + 1).forEach((b) => {
    if (a.element.contains(b.element) || b.element.contains(a.element)) return
    if (a.box.left < b.box.right - 1 && b.box.left < a.box.right - 1 && a.box.top < b.box.bottom - 4 && b.box.top < a.box.bottom - 4) found.push(`${a.said} is on ${b.said}`)
  }))
  if (document.documentElement.scrollWidth > innerWidth) found.push('the page scrolls sideways')
  return found
})

/** The chosen tab is whole in the row, and the row says so when there is more of it. */
const tabRow = (page) => page.evaluate(() => {
  const row = document.querySelector('.stats-tabs-row')
  const box = row.getBoundingClientRect()
  const on = row.querySelector('[aria-pressed="true"]').getBoundingClientRect()
  return {
    whole: on.left >= box.left - 1 && on.right <= box.right + 1,
    scrolls: row.scrollWidth > row.clientWidth + 2,
    marks: document.querySelectorAll('.stats-tabs > svg').length,
  }
})

async function everyTab(page, where, look) {
  const said = {}
  for (const tab of TABS) {
    await pick(page, tab)
    const row = await tabRow(page)
    assert.ok(row.whole, `${where}: ${tab} is in view in the row`)
    if (look.textScale === 100) assert.ok(!row.scrolls, `${where}: five tabs fit`)
    if (look.size === '375x667' && look.textScale === 150) assert.ok(row.scrolls && row.marks > 0, `${where}: the row says there are more`)
    assert.deepEqual(await faults(page), [], `${where}: ${tab}`)
    said[tab] = { title: await heading(page), text: await words(page) }
    assert.doesNotMatch(said[tab].text, /NaN|undefined|Infinity|hollow|outlined/, `${where}: ${tab}`)
    await shot(page, `${where} ${tab}`)
    const content = page.locator('.content')
    if (await content.evaluate((box) => box.scrollHeight > box.clientHeight + 4)) {
      await content.evaluate((box) => box.scrollTo(0, box.scrollHeight))
      await assertClearOfTabBar(page.locator('.insights > *').last())
      await shot(page, `${where} ${tab} end`)
      await content.evaluate((box) => box.scrollTo(0, 0))
    }
  }
  return said
}

/** What each thin cellar may and may not say. */
const SAYS = {
  sample: (said, where) => {
    assert.equal(said.Price.title, 'Spending more pays off for you', where)
    assert.match(said.Price.text, /Sweet spot[\s\S]*Going above \$75 adds half a point at most/, where)
    assert.match(said.Country.text, /Your sweet spot is \$40–75 a bottle$/, `${where}: the line to another tab`)
    assert.doesNotMatch(said.Type.text, /Best value/, where)
  },
  one: (said, where) => {
    const all = Object.values(said).map(({ text }) => text).join('\n')
    assert.match(said.Price.text, /^1 wine in your cellar, scored 9\.5\./, where)
    assert.doesNotMatch(all, /usual|\bbest\b|most\b|Best value|Biggest splurge/, where)
  },
  three: (said, where) => {
    for (const tab of ['Type', 'Country', 'Grape']) assert.match(said[tab].text, /gets its average here once you have scored two/, `${where}: ${tab}`)
    assert.match(said.Scores.text, /Your usual score is/, where)
  },
  many: (said, where) => {
    assert.match(said.Price.text, /Your average enjoyment by bottle price, without your value ratings/, where)
    assert.match(said.Country.text, /Show \d+ more countries[\s\S]*wines have no country we recognize/, where)
    assert.match(said.Scores.text, /1–4/, where)
  },
  'no prices': (said, where) => {
    assert.equal(said.Price.title, 'Does spending more pay off?', where)
    assert.match(said.Price.text, /You have no scored wine with a bottle price yet\./, where)
    assert.match(said.Price.text, /\$13 glass/, `${where}: a glass can be a pick`)
    assert.doesNotMatch(said.Price.text, /Sweet spot|by bottle price/, where)
  },
  'no scores': (said, where) => {
    for (const tab of ['Type', 'Country', 'Grape', 'Scores']) assert.match(said[tab].text, /None of your wines has a score yet/, `${where}: ${tab}`)
    for (const { text } of Object.values(said)) assert.doesNotMatch(text, /Average|usual|(^|[^\d$.])0(\.0)?([^\d]|$)/, where)
  },
}

export const check = async () => {
  for (const [cellar, rows] of Object.entries(CELLARS)) {
    for (const look of LOOKS) {
      const where = `${cellar} ${look.size} ${look.theme} ${look.textScale}%`
      await withApp({ ...look, account: 'pro', tabBar: 'ios', routes: routes(rows) }, async (page) => {
        await open(page)
        await page.locator('.insights').waitFor()
        SAYS[cellar](await everyTab(page, where, look), where)
      })
    }
  }

  await withApp({ account: 'pro', tabBar: 'ios', routes: routes([]) }, async (page) => {
    await open(page)
    await page.getByRole('heading', { name: 'No wines yet' }).waitFor()
    await page.getByRole('button', { name: 'Log your first wine' }).waitFor()
  })

  // Every figure is said, and opens the wines it is made of.
  await withApp({ account: 'pro', tabBar: 'ios' }, async (page) => {
    await open(page)
    await page.getByRole('button', { name: '$40–75 a bottle, average 8.4, 7 wines, your sweet spot', exact: true }).click()
    assert.match(await sheet(page).innerText(), /^\$40–75 a bottle\n+7 wines, average 8\.4/)
    assert.equal(await sheet(page).locator('.stamp-wine-row').count(), 7)
    await shot(page, 'a price range open')
    await close(page)
    for (const [kind, title] of [['Best value', /Best value/], ['Biggest splurge', /Biggest splurge/]]) {
      await page.locator('.stat-feature', { hasText: kind }).click()
      assert.match(await page.locator('#insights-leaders-title').innerText(), title)
      await page.locator('.insights-leaders-modal').getByRole('button', { name: 'Done' }).click()
      await page.locator('.insights-leaders-modal').waitFor({ state: 'detached' })
    }
    await pick(page, 'Country')
    await page.getByRole('button', { name: 'France, 5 wines, average 8.2', exact: true }).click()
    assert.equal(await sheet(page).locator('.stamp-wine-row').count(), 5)
    await close(page)
    await pick(page, 'Scores')
    await page.getByRole('button', { name: 'Score 7: 4 wines', exact: true }).click()
    assert.match(await sheet(page).innerText(), /^Scored about 7\n+4 wines/)
    await close(page)
  })

  // The line at the end goes to the other tab, at the top: its tab row and heading in view, the heading read next.
  for (const textScale of [100, 150]) {
    await withApp({ account: 'pro', textScale, tabBar: 'ios' }, async (page) => {
      await open(page)
      await pick(page, 'Country')
      await page.locator('.content').evaluate((box) => box.scrollTo(0, box.scrollHeight))
      await page.locator('.insight-tip').click()
      await page.waitForFunction(() => document.activeElement?.tagName === 'H2')
      assert.equal(await page.locator('.stats-tabs-row [aria-pressed="true"]').innerText(), 'Price')
      const seen = await page.evaluate(() => {
        const top = document.querySelector('.content').getBoundingClientRect().top
        return ['.stats-tabs', '.insights h2'].map((at) => {
          const box = document.querySelector(at).getBoundingClientRect()
          return box.top >= Math.max(0, top) - 1 && box.bottom <= innerHeight
        })
      })
      assert.deepEqual(seen, [true, true], `${textScale}%: the tab row and heading after the line`)
      await shot(page, `after the line ${textScale}`)
    })
  }

  // Equal counts draw equal bars, whatever the average beside them; "Sweet spot" stays on one line.
  await withApp({ account: 'pro', textScale: 150, tabBar: 'ios' }, async (page) => {
    await open(page)
    assert.equal(await page.locator('.price-point-sweet').evaluate((pill) => Math.round(pill.clientHeight / parseFloat(getComputedStyle(pill).lineHeight))), 1)
    for (const tab of ['Country', 'Grape']) {
      await pick(page, tab)
      const more = page.locator('.insight-more')
      if (await more.count()) await more.click()
      const bars = await page.locator('.group-row').evaluateAll((rows) => rows.map((row) => [row.getAttribute('aria-label').match(/(\d+) wines?/)[1], Math.round(row.querySelector('.group-row-bar').getBoundingClientRect().width)]))
      for (const [count, width] of bars) assert.equal(width, bars.find(([other]) => other === count)[1], `${tab}: bars of ${count}`)
    }
  })

  // Three wines each at $20 (8), $30 (9) and $80 (7.5): the headline agrees with the line.
  await withApp({ account: 'pro', tabBar: 'ios', routes: routes(MIDDLE) }, async (page) => {
    await open(page)
    await page.locator('.price-line').waitFor()
    assert.equal(await heading(page), 'You score $25–40 bottles best')
    assert.match(await words(page), /2 more are just as good value[\s\S]*2 more cost the same/)
    assert.deepEqual(await faults(page), [])
    await shot(page, 'best in the middle')
  })

  // Two hundred wines open by the column, and the long list opens in place.
  await withApp({ account: 'pro', textScale: 150, tabBar: 'ios', routes: routes(MANY) }, async (page) => {
    await open(page)
    await pick(page, 'Country')
    await page.getByRole('button', { name: /^Show \d+ more countries$/ }).click()
    assert.ok(await page.locator('.group-row').count() > 6)
    assert.deepEqual(await faults(page), [])
    await pick(page, 'Scores')
    const column = page.getByRole('button', { name: /^Score 1 to 4: \d+ wines$/ })
    const count = Number((await column.getAttribute('aria-label')).match(/(\d+) wines/)[1])
    await column.click()
    assert.equal(await sheet(page).locator('.stamp-wine-row').count(), count)
    assert.ok(await sheet(page).evaluate((box) => box.scrollWidth <= box.clientWidth), 'long names wrap')
    await shot(page, 'many open')
  })

  // The free plan: the same screen, blurred, with nothing to tap or read behind the card.
  for (const look of LOOKS) {
    const where = `locked ${look.size} ${look.theme} ${look.textScale}%`
    await withApp({ ...look, account: 'free', tabBar: 'ios' }, async (page) => {
      await open(page)
      const preview = page.locator('.stats-teaser-preview')
      await preview.locator('.stats-tabs').waitFor()
      assert.ok(await preview.evaluate((box) => box.inert && box.getAttribute('aria-hidden') === 'true' && getComputedStyle(box).filter.includes('blur')), where)
      const card = page.locator('.stats-teaser-card')
      assert.match(await card.innerText(), /best-value bottles, how each price range rates, and your taste by type, country, and grape/, where)
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), where)
      await shot(page, where)
    })
  }
}
