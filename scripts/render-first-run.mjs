/**
 * Replays the `first-run` and `menu-scan` simulator flows (#519) in Chromium at
 * the iPhone SE's size: a real screenshot build, a stand-in for the phone's file
 * plugin and tab bar, and the app's real OCR on the real sample picture. The
 * evidence each flow needs is read from its .yaml, except for a save on the sample
 * menu, a part of `menu-prices`. Chromium is not a phone: it
 * can't show the iOS photo picker or WebKit. Run by hand (needs Playwright):
 *
 *   node scripts/render-first-run.mjs [--out <folder>]
 *
 * Each flow then runs again once per deliberate break, and has to fail for it.
 * Prints FIRST_RUN_REPLAY lines; exit code 1 when one isn't as it should be.
 */
import { execFileSync, execSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { extname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import sharp from 'sharp'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const { chromium } = createRequire(import.meta.url)(join(execSync('npm root -g').toString().trim(), 'playwright'))
const out = parseArgs({ options: { out: { type: 'string' } } }).values.out ?? mkdtempSync(join(tmpdir(), 'first-run-'))
mkdirSync(out, { recursive: true })
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' }
const MENU = readFileSync(join(ROOT, 'scripts/fixtures/sample-menu.jpg'))
/** The menu without its last wine, and a picture with no menu on it. */
const SHORT_MENU = await sharp(MENU).composite([{ input: { create: { width: 1200, height: 120, channels: 3, background: '#faf6ee' } }, top: 730, left: 0 }]).jpeg().toBuffer()
const NO_MENU = await sharp({ create: { width: 800, height: 600, channels: 3, background: '#5a7d4f' } }).jpeg().toBuffer()

/** Runs before the app: the phone's file plugin and its tab bar. */
function pretendPhone({ screen, seeded, loseWines, css, loading }) {
  const files = { 'screenshot-start.txt': screen }
  window.phoneFiles = files
  window.webkit = { messageHandlers: { bridge: { postMessage() {} } } }
  const plugin = (name, ...methods) => ({ name, methods: methods.map((method) => ({ name: method, rtype: method === 'addListener' ? 'callback' : 'promise' })) })
  window.Capacitor = {
    PluginHeaders: [plugin('Filesystem', 'readFile', 'writeFile', 'appendFile'), plugin('SplashScreen', 'hide'), plugin('TabBar', 'show', 'hide', 'setTabs', 'addListener', 'removeAllListeners')],
    nativePromise: async (name, method, { path, data } = {}) => {
      if (name !== 'Filesystem') return {}
      if (method === 'readFile' || method === 'appendFile') if (!(path in files)) throw new Error('File does not exist.')
      if (method === 'readFile') return { data: files[path] }
      files[path] = (method === 'appendFile' ? files[path] : '') + data
      return {}
    },
    nativeCallback: (name, method, options, callback) => {
      if (name === 'TabBar') window.tapTab = (id) => callback({ id, tabId: id, tab: { id } })
      return Promise.resolve('1')
    },
  }
  if (seeded) localStorage.setItem('decanti.wines.v1', JSON.stringify([{ id: 'old', name: 'Left Behind', type: 'Red', rating: 4, ratingEnjoyment: 4, addedAt: 1 }]))
  if (loseWines) {
    const { setItem } = Storage.prototype
    Storage.prototype.setItem = function (key, value) { if (!/wines/.test(key)) setItem.call(this, key, value) }
  }
  if (css) addEventListener('DOMContentLoaded', () => {
    const style = document.createElement('style')
    style.textContent = css
    document.head.append(style)
    const timer = loading && setInterval(() => {
      const content = document.querySelector('.content')
      if (!content) return
      clearInterval(timer)
      content.append(Object.assign(document.createElement('div'), { className: 'view-loading' }))
    }, 10)
  })
}

const needsOf = (flow) => readFileSync(join(ROOT, `mobile/flows/${flow}.yaml`), 'utf8').match(/^# needs: (.*)$/m)[1].split(' ')

async function addAWine(page) {
  await page.evaluate(() => window.tapTab('scan'))
  await page.getByText('Type it in').click()
  await page.getByPlaceholder('e.g. Barolo Riserva').fill('Simulator Red')
  await page.getByRole('radio', { name: 'Red', exact: true }).click()
  await page.getByRole('button', { name: 'Add to cellar' }).click()
  await page.getByText('Saved to your cellar').waitFor()
  await page.getByRole('button', { name: 'Done' }).click()
  await page.getByRole('button', { name: 'Simulator Red, show details' }).waitFor()
}

const scan = (picture) => async (page) => {
  await page.evaluate(() => window.tapTab('scan'))
  const row = page.getByRole('button', { name: /^Scan a menu/ })
  if (!picture) return void (await row.waitFor())
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), row.click()])
  await chooser.setFiles({ name: 'IMG_0007.jpeg', mimeType: 'image/jpeg', buffer: picture })
  await page.locator('.menu-results, .scan-failed, .menu-scan-status [role=alert]').first().waitFor()
}

/** Leaves the results for a tab whose code is still coming. */
const scanAndLeave = async (page) => {
  await scan(MENU)(page)
  await page.waitForTimeout(1500)
  await page.evaluate(() => window.tapTab('more'))
}

/** The page `selector` goes blank behind the loading placeholder for `ms`, though nobody left it. */
const blank = (page, selector, ms) => page.evaluate(async ([selector, ms]) => {
  const style = document.head.appendChild(Object.assign(document.createElement('style'), { textContent: `${selector}{display:none!important}` }))
  const loader = document.querySelector('.content').appendChild(Object.assign(document.createElement('div'), { className: 'view-loading' }))
  await new Promise((done) => setTimeout(done, ms))
  style.remove()
  loader.remove()
}, [selector, ms])

/** Saves the sample menu's first wine. Scrolled to first, and left to settle, as a tap can't scroll the list but Playwright's click does. */
const save = async (page) => {
  const button = page.getByRole('button', { name: 'Save to try' }).first()
  await button.scrollIntoViewIfNeeded()
  await page.waitForTimeout(1000)
  await button.click()
  await page.getByRole('button', { name: 'Saved to try' }).waitFor()
}
const SAVED = { flow: 'menu-prices', screen: 'menu', needs: ['menu-cards', 'menu-saved:$185'] }

/** `late` is the page whose code takes 5.5 s: until then React keeps the page before it, hidden, as a phone does for about 0.3 s. `fails` is the check that has to be missing or FAIL. Without it, the flow has to pass. */
const CASES = [
  { flow: 'first-run', name: 'as it is', steps: addAWine },
  { flow: 'first-run', name: 'the Add tab is slow to load', steps: addAWine, late: 'ScanHub' },
  { flow: 'menu-scan', name: 'left for a tab that is slow to load', steps: scanAndLeave, late: 'ProfileScreen' },
  { flow: 'first-run', name: 'the cellar is blank', steps: async () => {}, css: '.cellar-example{display:none}', fails: 'empty-cellar' },
  { flow: 'first-run', name: 'the cellar is blank, and still loading', steps: async () => {}, css: '.cellar-example{display:none}', loading: true, fails: 'empty-cellar' },
  { flow: 'first-run', name: 'the cellar goes blank later, with nothing loading', steps: (page) => page.addStyleTag({ content: '.cellar-example{display:none}' }), fails: 'empty-cellar', logsFail: true },
  { flow: 'first-run', name: 'the cellar goes blank for 2 s behind the placeholder', steps: async (page) => { await blank(page, '.cellar-example', 2000); await addAWine(page) }, fails: 'empty-cellar', logsFail: true },
  { flow: 'menu-scan', name: 'the results go blank behind the placeholder', steps: async (page) => { await scan(MENU)(page); await page.waitForTimeout(1500); await blank(page, '.menu-results', 3000) }, fails: 'menu-read', logsFail: true },
  { ...SAVED, name: 'a wine saved from the sample menu', steps: save },
  { ...SAVED, name: 'the sample menu goes blank for 1 s after Save', steps: async (page) => { await save(page); await blank(page, '.menu-results', 1000) }, fails: 'menu-cards', logsFail: true },
  { flow: 'first-run', name: 'the cellar is see-through', steps: async () => {}, css: '.cellar-example{opacity:0}', fails: 'empty-cellar' },
  { flow: 'first-run', name: 'something covers the cellar', steps: async () => {}, css: '.content::before{content:"";position:fixed;inset:0;z-index:9;background:#fff;pointer-events:none}', fails: 'empty-cellar' },
  { flow: 'first-run', name: 'a wine is there already', steps: async () => {}, seeded: true, fails: 'start-empty' },
  { flow: 'first-run', name: 'the first buttons are under the tab bar', steps: async () => {}, css: '.cellar-example-actions .btn{transform:translateY(400px)}', fails: 'empty-cellar' },
  { flow: 'first-run', name: 'the phone keeps no wine', steps: addAWine, loseWines: true, fails: 'cellar:1:Simulator-Red' },
  { flow: 'menu-scan', name: 'as it is', steps: scan(MENU) },
  { flow: 'menu-scan', name: 'no photo picked', steps: scan(null), fails: 'photo-picked' },
  { flow: 'menu-scan', name: 'a wine is not on the photo', steps: scan(SHORT_MENU), fails: 'menu-read' },
  { flow: 'menu-scan', name: 'another photo', steps: scan(NO_MENU), fails: 'menu-read' },
  { flow: 'menu-scan', name: 'the last wine is see-through', steps: scan(MENU), css: '.menu-result:last-child{opacity:0}', fails: 'menu-read' },
  { flow: 'menu-scan', name: 'the last wine takes no room', steps: scan(MENU), css: '.menu-result:last-child{display:none}', fails: 'menu-read' },
  { flow: 'menu-scan', name: 'the reader does not load', steps: scan(MENU), noReader: true, fails: 'menu-read' },
  { flow: 'menu-scan', name: 'the on-device reader never says it is reading', steps: scan(MENU), silentReader: true, fails: 'basic-scan' },
]

const dist = mkdtempSync(join(tmpdir(), 'first-run-dist-'))
let browser
let wrong = false
try {
  execFileSync(process.execPath, [join(ROOT, 'node_modules/vite/bin/vite.js'), 'build', '--mode', 'mobile', '--outDir', dist, '--emptyOutDir', '--logLevel', 'error'], {
    cwd: ROOT, stdio: ['ignore', 'ignore', 'inherit'], env: { ...process.env, VITE_SCREENSHOT_MODE: '1', VITE_SUPABASE_URL: '', VITE_SUPABASE_ANON_KEY: '', VITE_POSTHOG_KEY: '' },
  })
  browser = await chromium.launch({ args: ['--no-proxy-server', '--host-resolver-rules=MAP * ~NOTFOUND'] })
  for (const { flow, screen = 'first-run', needs = needsOf(flow), name, steps, fails, noReader, silentReader, late, logsFail, ...phone } of CASES) {
    const context = await browser.newContext({ viewport: { width: 375, height: 667 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, colorScheme: 'light' })
    const page = await context.newPage()
    page.setDefaultTimeout(30_000)
    await (await context.newCDPSession(page)).send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 20, bottom: 84 } })
    await context.route('**/*', async (route) => {
      const { pathname, host } = new URL(route.request().url())
      if (host !== 'localhost' || (noReader && pathname.startsWith('/ocr/'))) return route.abort()
      try {
        if (late && pathname.includes(late)) await new Promise((done) => setTimeout(done, 5500))
        let body = readFileSync(join(dist, pathname === '/' ? 'index.html' : pathname))
        if (silentReader && pathname.includes('ScanHub')) body = body.toString().replace('Reading menu…', 'Working…')
        await route.fulfill({ body, contentType: TYPES[extname(pathname)] ?? (pathname === '/' ? 'text/html' : 'application/octet-stream') })
      } catch {
        await route.fulfill({ status: 404 })
      }
    })
    await page.addInitScript(pretendPhone, { screen, ...phone })
    await page.goto('http://localhost/')
    const log = async () => ((await page.evaluate(() => window.phoneFiles['screenshot-log.txt'])) ?? '').trim().split('\n')
    const has = (lines, check) => lines.some((line) => /^DECANTI_[A-Z]+ PASS /.test(line) && line.split(' ')[2] === `check=${check}`)
    let stopped = ''
    const start = await page.waitForFunction((screen) => (window.phoneFiles['screenshot-log.txt'] ?? '').includes(`opened=${screen}`), screen, { timeout: phone.seeded || phone.css ? 10_000 : 20_000 }).catch(() => null)
    if (!start) stopped = `the screen '${screen}' never opened`
    else {
      await page.waitForTimeout(1500)
      await page.screenshot({ path: join(out, `${flow}-start.png`) })
      await steps(page).catch((error) => (stopped = error.message.split('\n')[0]))
    }
    await page.waitForTimeout(2000)
    if (!fails) await page.screenshot({ path: join(out, `${flow}-end.png`) })
    const lines = await log()
    // As scripts/sim-screenshots.sh decides it.
    const missing = needs.filter((check) => !has(lines, check))
    const failed = lines.filter((line) => /^DECANTI_(LAYOUT|NATIVE|DATA) FAIL /.test(line))
    const verdict = missing.length || failed.length || stopped ? 'FAIL' : 'PASS'
    const right = fails ? verdict === 'FAIL' && ((!logsFail && missing.includes(fails)) || failed.some((line) => line.includes(`check=${fails} `))) : verdict === 'PASS'
    wrong ||= !right
    console.log(`FIRST_RUN_REPLAY ${right ? 'PASS' : 'FAIL'} ${flow}, ${name}: the flow would ${verdict}${missing.length ? `; missing ${missing.join(' ')}` : ''}${failed.length ? `; ${failed.join('; ')}` : ''}${stopped ? `; ${stopped}` : ''}`)
    if (!fails || !right) console.log(lines.map((line) => `    ${line}`).join('\n'))
    await context.close()
  }
} finally {
  await browser?.close()
  rmSync(dist, { recursive: true, force: true })
}
console.log(`Pictures: ${out}`)
process.exitCode = wrong ? 1 : 0
