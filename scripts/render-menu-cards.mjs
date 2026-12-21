/**
 * Renders the real app's menu and shelf result cards in Chromium at large text
 * sizes and checks the "Add to cellar" and "Save" buttons (#388): no overlap,
 * no clipped label, inside the card, 44px tap areas. Run by hand, not by
 * `npm test`: it needs Playwright (a global install is fine) and a dev server.
 * All Supabase requests are answered here, so nothing leaves the machine.
 *
 *   VITE_SUPABASE_URL=https://fakeproj.supabase.co VITE_SUPABASE_ANON_KEY=eyJfake.eyJmYWtl.sig \
 *     npx vite --port 5181
 *   node scripts/render-menu-cards.mjs http://localhost:5181 <screenshot folder>
 */
import { execSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

function loadPlaywright() {
  const require = createRequire(import.meta.url)
  try {
    return require('playwright')
  } catch {
    return require(join(execSync('npm root -g').toString().trim(), 'playwright'))
  }
}

const { chromium } = loadPlaywright()
const [base = 'http://localhost:5181', out = join(tmpdir(), 'menu-card-renders')] = process.argv.slice(2)
mkdirSync(out, { recursive: true })

const USER = '11111111-1111-4111-8111-111111111111'
const b64 = (value) => Buffer.from(JSON.stringify(value)).toString('base64url')
const exp = Math.floor(Date.now() / 1000) + 86_400
const user = { id: USER, aud: 'authenticated', role: 'authenticated', email: 'render@example.com', app_metadata: { provider: 'email' }, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' }
const session = { access_token: `${b64({ alg: 'HS256' })}.${b64({ sub: USER, exp, role: 'authenticated' })}.sig`, refresh_token: 'r', token_type: 'bearer', expires_in: 86_400, expires_at: exp, user }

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
  { vintage: '2021', name: 'Plain Creek Pinot Noir', price: null },
]

// Smallest valid photo the canvas resize can read.
const photo = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')

async function openResults(browser, { width, height, theme, scale, account, mode }) {
  const context = await browser.newContext({ viewport: { width, height }, reducedMotion: 'reduce', deviceScaleFactor: 2 })
  await context.addInitScript(([s, t, uid]) => {
    localStorage.setItem('sb-fakeproj-auth-token', JSON.stringify(s))
    localStorage.setItem('decanti.theme', t)
    localStorage.setItem(`decanti.user-guide.v1.${uid}`, '1')
  }, [session, theme, USER])
  const page = await context.newPage()
  const remaining = account === 'locked' ? 0 : 3
  await page.route(/^https?:\/\/(?!localhost)/, async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    const json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'content-range': '0-0/0' }, body: JSON.stringify(body) })
    if (!url.hostname.endsWith('fakeproj.supabase.co')) return route.abort()
    if (request.method() === 'OPTIONS') return json({})
    if (url.pathname.endsWith('/auth/v1/user')) return json(user)
    if (url.pathname.endsWith('/functions/v1/scan-menu')) return json({ wines: scanned, remaining })
    if (url.pathname.endsWith('/rest/v1/profiles')) {
      const profile = { id: USER, display_name: 'Render', email: user.email, avatar_url: null, is_pro: account === 'pro', pro_until: null, bonus_pro_days: 0, ranking_preference: 'balanced', referral_code: 'ABC', qualified_referral_count: 0 }
      return json(request.headers().accept?.includes('pgrst.object') ? profile : [profile])
    }
    if (url.pathname.endsWith('/rest/v1/wines')) return json(cellar)
    return json(request.method() === 'GET' ? [] : {})
  })
  await page.goto(base)
  // The app settles on a tab once the profile loads, so let it finish first.
  await page.waitForTimeout(1500)
  await page.locator('.tab-fab').click({ timeout: 20_000 })
  await page.locator('.menu-scan').waitFor()
  await page.evaluate((s) => {
    document.documentElement.classList.add('native-app', 'native-ios-tab-bar')
    document.body.classList.add('native-app')
    // The native tab bar tells the page its height through the safe area.
    document.documentElement.style.setProperty('--safe-bottom', '83px')
    if (s !== 100) document.documentElement.style.fontSize = `${(16 * s) / 100}px`
  }, scale)
  await page.locator('.menu-scan input[type=file]').nth(mode === 'shelf' ? 1 : 0).setInputFiles({ name: 'menu.png', mimeType: 'image/png', buffer: photo })
  await page.locator('.menu-result').first().waitFor()
  await page.evaluate(() => document.fonts.ready)
  await page.waitForTimeout(300)
  const shown = await page.evaluate(() => document.documentElement.dataset.theme)
  if (shown !== theme) throw new Error(`theme is ${shown}, wanted ${theme}`)
  return { context, page }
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
      if (icon && !inside(icon.getBoundingClientRect(), border)) bad(`"${label}" icon outside its border`)
      const walker = document.createTreeWalker(button, NodeFilter.SHOW_TEXT)
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        for (const word of node.data.matchAll(/\S+/g)) {
          const range = document.createRange()
          range.setStart(node, word.index)
          range.setEnd(node, word.index + word[0].length)
          if (range.getClientRects().length > 1) bad(`"${word[0]}" broken`)
          const w = range.getBoundingClientRect()
          const over = Math.max(border.left - w.left, w.right - border.right)
          if (over > 0.5) bad(`"${label}" spills ${over.toFixed(0)}px`)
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
    for (const link of card.querySelectorAll('.menu-result-links > *')) if (!inside(link.getBoundingClientRect(), box)) bad('link leaves the card')
  }
  const first = document.querySelector('.menu-result')
  const pair = [...first.querySelectorAll('.menu-save-btn')].map((b) => b.getBoundingClientRect())
  const layout = pair.length < 2 ? 'none' : Math.abs(pair[0].top - pair[1].top) < 1 ? 'side by side' : 'stacked'
  return { problems, labels, layout, cardWidth: first.getBoundingClientRect().width, buttonWidth: pair[0]?.width }
}

const only = process.env.ACCOUNTS?.split(',')
const browser = await chromium.launch()
let failed = 0
const seen = new Set()
for (const [width, height] of [[375, 667], [430, 932]]) {
  for (const theme of ['classic', 'light']) {
    for (const scale of [100, 130, 150, 160, 200]) {
      for (const [account, mode] of [['pro', 'menu'], ['free', 'menu'], ['locked', 'menu'], ['pro', 'shelf']]) {
        if (only && !only.includes(account)) continue
        const { context, page } = await openResults(browser, { width, height, theme, scale, account, mode })
        const id = `${width}-${theme === 'classic' ? 'red' : 'white'}-${scale}-${account}-${mode}`
        const results = [await page.evaluate(inspect)]
        if (account === 'locked' && results[0].labels.some((l) => l)) results[0].problems.push('buttons show on a locked card')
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
        await page.evaluate(() => document.querySelector('.menu-result-actions').scrollIntoView({ block: 'center' }))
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
        }
        for (const r of results) r.labels.forEach((l) => seen.add(l))
        const problems = [...new Set(results.flatMap((r) => r.problems))]
        if (problems.length && scale !== 100) failed++
        console.log(`${problems.length ? (scale === 100 ? 'note' : 'FAIL') : 'ok  '} ${id} card ${results[0].cardWidth} button ${results[0].buttonWidth?.toFixed(0)} ${results[0].layout}${problems.length ? `\n       ${problems.join('\n       ')}` : ''}`)
        await context.close()
      }
    }
  }
}
await browser.close()
console.log(`Labels seen: ${[...seen].filter(Boolean).join(' | ')}`)
console.log(failed ? `${failed} screens failed` : 'All screens passed')
process.exitCode = failed ? 1 : 0
