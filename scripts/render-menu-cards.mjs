/**
 * Renders the real app's menu and shelf results in Chromium, every wine opened in place, with large
 * text (#388) and wide prices (#405), and checks the "Add to cellar" and "Save"
 * buttons, "Saved to try" included: no overlap, no clipped label, inside the
 * card, 44px tap areas. Run by hand, not by
 * `npm test`: it uses the render harness (docs/RENDER_HARNESS.md), which needs
 * Playwright.
 *
 *   node scripts/render-menu-cards.mjs <screenshot folder>
 */
import { mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { USER_ID as USER } from './harness/backend.mjs'
import { openApp } from './harness/index.mjs'

const [out = join(tmpdir(), 'menu-card-renders')] = process.argv.slice(2)
mkdirSync(out, { recursive: true })

const row = (n, name, status) => ({
  id: `22222222-2222-4222-8222-22222222222${n}`, user_id: USER, name, winery: '', vintage: 2019, type: 'Red', varietal: 'Cabernet Sauvignon', region: 'Napa Valley',
  price: 40, glass_price: null, bottle_price: 40, rating: status === 'tried' ? 9 : 0, rating_enjoyment: status === 'tried' ? 9 : 0, rating_value: null, rating_buy_again: null, rating_scale: 10,
  notes: '', tasting_tags: [], with_friend_ids: [], compared_with_ids: [], purchased_at: '', tried_on: '2026-03-01', pours: [], photo_urls: [], taste: {}, taste_source: 'typical', status, added_at: 1_767_225_600_000 + n,
})
const cellar = [
  row(1, 'Both Ridge Cabernet Sauvignon', 'tried'), row(2, 'Both Ridge Cabernet Sauvignon', 'wishlist'),
  row(3, 'Cellar Hill Merlot', 'tried'), row(4, 'Wish Valley Malbec', 'wishlist'),
]
const LONG = 'Long Meadow Ranch Estate Reserve Cabernet Sauvignon Rutherford Napa Valley'
const scanned = [
  { vintage: '2018', name: LONG, price: '$185', description: 'Blackcurrant, cedar and firm tannins' },
  { vintage: '2019', name: 'Both Ridge Cabernet Sauvignon', price: '$64' },
  { vintage: '2019', name: 'Cellar Hill Merlot', price: null },
  { vintage: '2019', name: 'Wish Valley Malbec', price: '$48' },
  { vintage: '2019', name: 'Juniper Flat Tempranillo', price: '€48' },
  { vintage: '2021', name: 'Plain Creek Pinot Noir', price: null },
  { vintage: '2020', name: 'Orchard Bend Syrah', price: '$18 / $72' },
  { vintage: '2020', name: 'Stone Harbor Riesling', price: '$118 / $1,250' },
  { vintage: '2020', name: 'Quiet Marsh Gewürztraminer', price: '$18 glass / $72 bottle' },
]

// Smallest valid photo the canvas resize can read.
const photo = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')

async function openResults({ size, theme, scale, account, mode }) {
  const noScansUsed = () => ({ headers: { 'content-range': '*/0' }, body: '' })
  const page = await openApp({
    account: account === 'pro' ? 'pro' : 'free', theme, size, textScale: scale, tabBar: 'ios',
    // 160% and 200% are past the app's limit, kept as a stress test.
    textBeyondPhone: true,
    routes: {
      'GET /rest/v1/wines': cellar,
      'HEAD /rest/v1/menu_scan_usage': noScansUsed,
      'POST /functions/v1/scan-menu': { wines: scanned, remaining: account === 'locked' ? 0 : 3 },
    },
  })
  await page.getByRole('navigation', { name: 'Tab bar' }).getByRole('button', { name: 'Add' }).click()
  await page.locator('.menu-scan input[type=file]').nth(mode === 'shelf' ? 1 : 0).setInputFiles({ name: 'menu.png', mimeType: 'image/png', buffer: photo })
  await page.locator('.menu-result').first().waitFor()
  // The buttons are in the part a tap opens (#1017). A locked wine has none to open.
  await page.evaluate(() => document.querySelectorAll('.menu-open[aria-expanded=false]').forEach((button) => button.click()))
  await page.evaluate(() => document.fonts.ready)
  await page.waitForTimeout(300)
  return page
}

/** Runs in the page: every way a card's buttons can go wrong. */
function inspect() {
  const problems = []
  const labels = []
  const apart = (a, b) => Math.max(b.left - a.right, a.left - b.right, b.top - a.bottom, a.top - b.bottom)
  const inside = (r, o, slack = 0.5) => r.left >= o.left - slack && r.right <= o.right + slack && r.top >= o.top - slack && r.bottom <= o.bottom + slack
  const tap = (el) => {
    const r = el.getBoundingClientRect()
    const after = getComputedStyle(el, '::after')
    const h = Math.max(r.height, parseFloat(after.height) || 0)
    const mid = (r.top + r.bottom) / 2
    return { left: r.left, right: r.right, top: mid - h / 2, bottom: mid + h / 2 }
  }
  const root = document.documentElement
  const list = document.querySelector('.menu-results')
  if (root.scrollWidth > root.clientWidth || list.scrollWidth > list.clientWidth) problems.push('sideways scroll')
  for (const card of document.querySelectorAll('.menu-result')) {
    const box = card.getBoundingClientRect()
    const name = card.querySelector('.menu-line').textContent.slice(0, 24)
    const buttons = [...card.querySelectorAll('.menu-save-btn')]
    labels.push(buttons.map((b) => b.textContent.trim() + (b.disabled ? ' (off)' : '')).join(' + '))
    const bad = (text) => problems.push(`${name}: ${text}`)
    for (const button of buttons) {
      const label = button.textContent.trim()
      const r = button.getBoundingClientRect()
      const border = { left: r.left + 1, right: r.right - 1, top: r.top + 1, bottom: r.bottom - 1 }
      if (!inside(r, box) || r.left < 0 || r.right > innerWidth) bad(`"${label}" leaves the card`)
      const icon = button.querySelector('svg')
      const slack = 0.5
      if (icon && !inside(icon.getBoundingClientRect(), border, slack)) bad(`"${label}" icon outside its border`)
      const walker = document.createTreeWalker(button, NodeFilter.SHOW_TEXT)
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        for (const word of node.data.matchAll(/\S+/g)) {
          const range = document.createRange()
          range.setStart(node, word.index)
          range.setEnd(node, word.index + word[0].length)
          if (range.getClientRects().length > 1) bad(`"${word[0]}" broken`)
          const w = range.getBoundingClientRect()
          const over = Math.max(border.left - w.left, w.right - border.right)
          if (over > slack) bad(`"${label}" spills ${over.toFixed(1)}px`)
        }
      }
      const t = tap(button)
      if (t.bottom - t.top < 43.9 || t.right - t.left < 43.9) bad(`"${label}" tap ${(t.right - t.left).toFixed(0)}x${(t.bottom - t.top).toFixed(0)}`)
      for (const link of card.querySelectorAll('.menu-result-links > *')) {
        if (apart(t, link.getBoundingClientRect()) < 0) bad(`"${label}" tap area covers a link`)
      }
    }
    if (buttons.length === 2) {
      const gap = apart(buttons[0].getBoundingClientRect(), buttons[1].getBoundingClientRect())
      if (gap < 4) bad(`button gap ${gap.toFixed(1)}px`)
      if (apart(tap(buttons[0]), tap(buttons[1])) < -0.1) bad('tap areas overlap')
    }
    const price = card.querySelector('.menu-price')?.getBoundingClientRect()
    if (price) {
      if (!inside(price, box)) bad('price leaves the card')
      for (const el of card.querySelectorAll('.menu-line, .menu-score, .menu-why, .menu-detail, .menu-save-btn')) {
        if (apart(price, el.getBoundingClientRect()) < 0) bad(`price overlaps ${el.className}`)
      }
    }
    for (const el of card.querySelectorAll('.menu-line, .menu-desc')) if (el.scrollWidth > el.clientWidth) bad('a word leaves its column')
    for (const link of card.querySelectorAll('.menu-result-links > *')) if (!inside(link.getBoundingClientRect(), box)) bad('link leaves the card')
  }
  const first = document.querySelector('.menu-result')
  const pair = [...first.querySelectorAll('.menu-save-btn')].map((b) => b.getBoundingClientRect())
  const layout = pair.length < 2 ? 'none' : Math.abs(pair[0].top - pair[1].top) < 1 ? 'side by side' : 'stacked'
  // Every row's buttons share one layout, whatever its price (#405). The top pick is a card, so its own are narrower.
  const shapes = new Set([...document.querySelectorAll('.menu-result:not(.is-pick) .menu-result-actions')].map((row) => {
    const from = row.getBoundingClientRect()
    return [...row.querySelectorAll('.menu-save-btn')].map((b) => b.getBoundingClientRect()).map((r) => [r.left - from.left, r.top - from.top, r.width, r.height].map(Math.round)).join(' | ')
  }))
  if (shapes.size > 1) problems.push(`the buttons differ between wines: ${[...shapes].join(' and ')}`)
  const heights = [...document.querySelectorAll('.menu-result')].map((card) => card.getBoundingClientRect().height)
  return { problems, labels, layout, heights, cardWidth: first.getBoundingClientRect().width, buttonWidth: pair[0]?.width }
}

const only = process.env.ACCOUNTS?.split(',')
let failed = 0
const seen = new Set()
for (const size of ['375x667', '430x932']) {
  for (const theme of ['red', 'white']) {
    for (const scale of [100, 115, 130, 150, 160, 200]) {
      for (const [account, mode] of [['pro', 'menu'], ['free', 'menu'], ['locked', 'menu'], ['pro', 'shelf']]) {
        if (only && !only.includes(account)) continue
        const page = await openResults({ size, theme, scale, account, mode })
        const id = `${size.split('x')[0]}-${theme}-${scale}-${account}-${mode}`
        const results = [await page.evaluate(inspect)]
        if (account === 'locked' && results[0].labels.some((l) => l)) results[0].problems.push('buttons show on a locked card')
        if (account !== 'locked' && results[0].labels.some((l) => l.split(' + ').length !== 2)) results[0].problems.push('a wine is without its two buttons')
        // Every button can scroll clear of the bottom 83px, where the iOS tab bar sits.
        const stuck = await page.evaluate(() => {
          const covered = [...document.querySelectorAll('.menu-save-btn')].filter((b) => {
            b.scrollIntoView({ block: 'center' })
            return b.getBoundingClientRect().bottom > innerHeight - 83
          }).length
          document.querySelector('.menu-result').scrollIntoView({ block: 'start' })
          return covered
        })
        if (stuck) results[0].problems.push(`${stuck} buttons stay under the tab bar`)
        await page.screenshot({ path: join(out, `${id}.png`) })
        await page.evaluate(() => document.querySelector('.menu-result-actions')?.scrollIntoView({ block: 'center' }))
        await page.screenshot({ path: join(out, `${id}-buttons.png`) })
        if (account === 'pro' && mode === 'menu') {
          // The app marks a wine saved at once, so "Saving…" passes too fast to
          // catch: put its label and disabled state on the rendered button.
          await page.evaluate(() => {
            for (const button of document.querySelectorAll('.menu-save-btn:has(svg):not(:disabled)')) {
              button.lastChild.data = 'Saving…'
              button.disabled = true
            }
          })
          results.push(await page.evaluate(inspect))
          // The longest label: a tap on every Save must not spill it either.
          await page.evaluate(() => {
            for (const button of document.querySelectorAll('.menu-save-btn:has(svg)')) button.lastChild.data = 'Saved to try'
          })
          results.push(await page.evaluate(inspect))
          if (results[2].heights.join() !== results[0].heights.join()) results[2].problems.push('"Saved to try" changes the height of a wine')
        }
        for (const r of results) r.labels.forEach((l) => seen.add(l))
        const problems = [...new Set(results.flatMap((r) => r.problems))]
        if (problems.length) failed++
        console.log(`${problems.length ? 'FAIL' : 'ok  '} ${id} card ${results[0].cardWidth} button ${results[0].buttonWidth?.toFixed(0)} ${results[0].layout}${problems.length ? `\n       ${problems.join('\n       ')}` : ''}`)
        await page.close()
      }
    }
  }
}
console.log(`Labels seen: ${[...seen].filter(Boolean).join(' | ')}`)
console.log(failed ? `${failed} screens failed` : 'All screens passed')
process.exitCode = failed ? 1 : 0
