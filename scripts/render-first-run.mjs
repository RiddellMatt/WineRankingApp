/**
 * Replays the `first-run`, `menu-scan` and stand-in server (`# server: yes`, #648) simulator flows in Chromium at
 * the iPhone SE's size: a real screenshot build, a stand-in for the phone's file
 * plugin and tab bar, and the app's real OCR on the real sample picture. The
 * evidence each flow needs is read from its .yaml, except on the sample menu, where
 * it replays a part of `menu-prices` and of `menu-cards`. Chromium is not a phone: it
 * can't show the iOS photo picker or WebKit. Run by hand (needs Playwright):
 *
 *   node scripts/render-first-run.mjs [--out <folder>] [--flow <flow>] [--jobs <number>]
 *
 * A flow with `# server: yes` talks to the simulator's own stand-in server
 * (harness/standIn.mjs) over real HTTP, permission requests included, has it
 * hang or drop requests as the flow does, and also needs that server's verdict.
 * Loading the page again stands for closing the app by force.
 *
 * Each flow then runs again once per deliberate break, and has to fail for it.
 * Cases share nothing, so they run a few at a time, each in one of several
 * processes with its own browser, builds and server port. `--jobs 1` runs them one by one.
 * Prints FIRST_RUN_REPLAY lines; exit code 1 when one isn't as it should be.
 */
import { execFileSync, execSync, fork } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { availableParallelism, tmpdir } from 'node:os'
import { createServer } from 'node:http'
import { extname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import sharp from 'sharp'
import { createStandIn, FRIEND_FLOW, PHOTO_FLOW, REFUSED_FRIEND, WISH_FLOW } from './harness/standIn.mjs'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const { chromium } = createRequire(import.meta.url)(join(execSync('npm root -g').toString().trim(), 'playwright'))
const args = parseArgs({ options: { out: { type: 'string' }, flow: { type: 'string' }, jobs: { type: 'string' }, worker: { type: 'string' } } }).values
const out = args.out ?? mkdtempSync(join(tmpdir(), 'first-run-'))
mkdirSync(out, { recursive: true })
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' }
const MENU = readFileSync(join(ROOT, 'scripts/fixtures/sample-menu.jpg'))
/** The menu without its last wine, and a picture with no menu on it. */
const SHORT_MENU = await sharp(MENU).composite([{ input: { create: { width: 1200, height: 120, channels: 3, background: '#faf6ee' } }, top: 730, left: 0 }]).jpeg().toBuffer()
const NO_MENU = await sharp({ create: { width: 800, height: 600, channels: 3, background: '#5a7d4f' } }).jpeg().toBuffer()

/** Runs before the app: the phone's file plugin and its tab bar. */
function pretendPhone({ store, screen, seeded, loseWines, loseWhenClosed, slowForm, css, loading, app, keyboard, noGuestWhenReopened, share, keeps }) {
  // Copies read since this page opened: `keeps` names one the app then fails to delete.
  const readHere = new Set()
  // Kept when a flow closes the app and opens it again, as a phone does.
  const stored = (name, start) => {
    const held = JSON.parse(sessionStorage.getItem(name)) ?? start
    return new Proxy(held, { set: (target, key, value) => Reflect.set(target, key, value) && (sessionStorage.setItem(name, JSON.stringify(target)), true), deleteProperty: (target, key) => delete target[key] && (sessionStorage.setItem(name, JSON.stringify(target)), true) })
  }
  const files = stored('phone.files', { 'screenshot-start.txt': screen })
  const kept = stored('phone.preferences', {})
  const again = sessionStorage.getItem('phone.opened') !== null
  sessionStorage.setItem('phone.opened', '1')
  window.phoneFiles = files
  window.webkit = { messageHandlers: { bridge: { postMessage() {} } } }
  const plugin = (name, ...methods) => ({ name, methods: methods.map((method) => ({ name: method, rtype: method === 'addListener' ? 'callback' : 'promise' })) })
  const keyboardHears = {}
  window.Capacitor = {
    PluginHeaders: [plugin('Filesystem', 'readFile', 'writeFile', 'appendFile', 'stat', 'readdir', 'deleteFile'), plugin('Preferences', 'get', 'set', 'remove'), plugin('PushNotifications', 'checkPermissions', 'requestPermissions'), plugin('SplashScreen', 'hide'), plugin('TabBar', 'show', 'hide', 'setTabs', 'addListener', 'removeAllListeners'), ...(store ? [plugin('Purchases', 'setLogLevel', 'configure', 'logIn', 'logOut', 'isAnonymous', 'enableAdServicesAttributionTokenCollection', 'getOfferings', 'getProducts', 'checkTrialOrIntroductoryPriceEligibility', 'getCustomerInfo', 'invalidateCustomerInfoCache', 'getAppUserID', 'purchasePackage', 'restorePurchases')] : []), ...(keyboard === undefined ? [] : [plugin('Keyboard', 'addListener', 'setScroll', 'hide')]), ...(share ? [plugin('App', 'addListener', 'getLaunchUrl', 'getInfo')] : [])],
    nativePromise: async (name, method, { path, data, key, value } = {}) => {
      if (name === 'PushNotifications') {
        if (method === 'requestPermissions') window.notificationsAsked = (window.notificationsAsked ?? 0) + 1
        return { receive: again || window.notificationsAsked ? 'denied' : 'prompt' }
      }
      if (name === 'Preferences') return method === 'get' ? { value: kept[key] ?? null } : void (method === 'set' ? (kept[key] = value) : delete kept[key])
      if (name === 'Purchases') throw new Error(`the real store was asked: ${method}`)
      if (name === 'App') return method === 'getInfo' ? { id: 'com.northline.decanti' } : {}
      if (name !== 'Filesystem') return {}
      // A shared file's copy, by its address, in base64 as the phone reads it.
      if (method === 'readdir') {
        const inbox = path === 'Inbox' ? '/Documents/Inbox/' : `/tmp/${path}/`
        return { files: Object.keys(files).filter((uri) => uri.includes(inbox)).map((uri) => ({ type: 'file', uri })) }
      }
      if (method === 'deleteFile') return void (keeps && path.includes(keeps) && readHere.has(path) || delete files[path])
      if (method === 'readFile' || method === 'stat' || method === 'appendFile') if (!(path in files)) throw new Error('File does not exist.')
      if (method === 'stat') return { size: atob(files[path]).length }
      if (method === 'readFile') return readHere.add(path), { data: files[path] }
      files[path] = (method === 'appendFile' ? files[path] : '') + data
      return {}
    },
    nativeCallback: (name, method, options, callback) => {
      if (name === 'TabBar') window.tapTab = (id) => callback({ id, tabId: id, tab: { id } })
      if (name === 'App' && options.eventName === 'appUrlOpen') window.openUrl = (url) => callback({ url })
      if (name === 'Keyboard') (keyboardHears[options.eventName] ??= []).push(callback)
      return Promise.resolve('1')
    },
  }
  // The phone's keyboard, `keyboard` px high: it covers the page and tells the app so, and the plugin shortens the body.
  // iOS draws it over the web view, so nothing in the page can find it. 0 is a phone with a keyboard attached.
  if (keyboard) {
    const tell = (event) => keyboardHears[event]?.forEach((hears) => hears({ keyboardHeight: keyboard }))
    let up = false
    let timer
    const typing = () => document.activeElement?.matches('input, textarea') ?? false
    const settle = () => {
      if (typing() === up) return
      up = !up
      tell(up ? 'keyboardWillShow' : 'keyboardWillHide')
      setTimeout(() => {
        document.body.style.height = up ? `${innerHeight - keyboard}px` : ''
        tell(up ? 'keyboardDidShow' : 'keyboardDidHide')
      }, 250)
    }
    for (const event of ['focusin', 'focusout']) addEventListener(event, () => { clearTimeout(timer); timer = setTimeout(settle, 20) })
  }
  // A fault in the app, as far as the server can tell: `change` sees each request to it.
  if (app) {
    const send = window.fetch.bind(window)
    const faults = {
      'sends the wine twice': (at, init, go) => (at === 'POST /rest/v1/wines' ? go().then(() => go()) : go()),
      'never sends the wine': (at, init, go) => (at === 'POST /rest/v1/wines' ? Promise.resolve(new Response(null, { status: 201 })) : go()),
      'sends another wine': (at, init, go) => go(at === 'POST /rest/v1/wines' ? { ...init, body: init.body.replace('Simulator Red', 'Simulator Rex') } : init),
      'gives the wine to someone else': (at, init, go) => go(at === 'POST /rest/v1/wines' ? { ...init, body: init.body.replace(/"user_id":"1/, '"user_id":"2') } : init),
      'makes two guests': (at, init, go) => (at === 'POST /auth/v1/signup' ? go().then(() => go()) : go()),
      'asks for something new': (at, init, go) => (at === 'POST /rest/v1/wines' ? go(init, '/rest/v1/brand_new_table').then(() => go()) : go()),
      'never sends the removal': (at, init, go) => (at === 'DELETE /rest/v1/wines' ? Promise.resolve(new Response(null, { status: 204 })) : go()),
      'removes it twice': (at, init, go) => (at === 'DELETE /rest/v1/wines' ? go().then(() => go()) : go()),
      'looks the address up twice': (at, init, go) => (at === 'POST /functions/v1/find-friend' ? go().then(() => go()) : go()),
      'sends the friend request twice': (at, init, go) => (at === 'POST /rest/v1/friendships' ? go().then(() => go()) : go()),
      'sends the photo twice': (at, init, go) => (at.startsWith('POST /storage/v1/object/avatars/') ? go().then(() => go()) : go()),
      'is slow to give up': (at, init, go) => go().catch((error) => new Promise((_, fail) => setTimeout(() => fail(error), 6000))),
      'loses the reason': (at, init, go) => go().catch(() => Promise.reject(new TypeError('Something else'))),
      'sends no token with the wine': (at, init, go) => {
        if (at !== 'POST /rest/v1/wines') return go()
        const headers = new Headers(init.headers)
        headers.delete('authorization')
        return go({ ...init, headers })
      },
    }
    window.fetch = (input, init = {}) => {
      const url = new URL(String(input))
      return faults[app](`${init.method ?? 'GET'} ${url.pathname}`, init, (next, path) => send(path ? url.origin + path : input, next ?? init))
    }
  }
  if (seeded && !again) localStorage.setItem('decanti.wines.v1', JSON.stringify([{ id: 'old', name: 'Left Behind', type: 'Red', rating: 4, ratingEnjoyment: 4, addedAt: 1 }]))
  // What a phone could lose when the app is closed: a part of what the app stored, or who is signed in.
  if (again && loseWhenClosed) {
    for (const key of Object.keys(localStorage)) if (key.includes(loseWhenClosed)) localStorage.removeItem(key)
    for (const key of Object.keys(kept)) if (key.includes(loseWhenClosed)) delete kept[key]
  }
  // The saved session stops saying it is a guest's.
  if (again && noGuestWhenReopened) {
    const changed = (value) => String(value).replaceAll('"is_anonymous":true', '"is_anonymous":false')
    for (const key of Object.keys(localStorage)) localStorage.setItem(key, changed(localStorage.getItem(key)))
    for (const key of Object.keys(kept)) kept[key] = changed(kept[key])
  }
  if (slowForm) {
    const wait = window.setTimeout.bind(window)
    window.setTimeout = (run, ms, ...rest) => wait(run, ms === 12_000 ? 16_000 : ms, ...rest)
  }
  if (loseWines) {
    const { setItem } = Storage.prototype
    Storage.prototype.setItem = function (key, value) { if (!/wines|cellar/.test(key)) setItem.call(this, key, value) }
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

const inboxAddress = (file) => `file:///private/var/app/Documents/Inbox/${file}`
/** Hands the app a file as iOS does: a copy in its Inbox, then the copy's address. */
const handOver = async (page, file) => {
  await page.waitForFunction(() => window.openUrl)
  await page.evaluate(([url, data]) => {
    window.phoneFiles[url] = data
    window.openUrl(url)
  }, [inboxAddress(file), readFileSync(join(ROOT, 'scripts/fixtures/share', file)).toString('base64')])
}
/** What share-one.yaml taps, once the file is handed over. It does not look in the Inbox: the script does, at the end. */
const shareOne = async (page, file, meanwhile = async () => {}) => {
  await handOver(page, file)
  await page.getByText(/2 wines from /).waitFor()
  await page.waitForTimeout(2000)
  await meanwhile(page)
  await press(page.getByRole('button', { name: 'Choose a different file' }))
  await press(page.getByRole('button', { name: 'Cancel', exact: true }))
  await page.locator('.import-sheet').waitFor({ state: 'detached' })
}
const SHARED = ['shared-csv.csv', 'shared-tsv.tsv', 'shared-xlsx.xlsx', 'shared-zip.zip']
const shareFiles = (files) => async (page) => {
  for (const file of files) await shareOne(page, file)
}
const shareClosed = async (page, _mode, _seconds, { twice = false } = {}) => {
  for (const file of SHARED) {
    await reopen(page)
    await shareOne(page, file)
    if (twice) await shareOne(page, file)
  }
}
/** iOS opening the same address again, after the app has deleted the copy. */
const addressAgain = async (page) => {
  await shareFiles(SHARED)(page)
  await page.evaluate((url) => window.openUrl(url), inboxAddress(SHARED.at(-1)))
  await page.waitForTimeout(3000)
}
/** The import leaves the screen and comes back, for the same delivery. */
const opensAgain = async (page) => {
  await shareFiles(SHARED.slice(0, 3))(page)
  await shareOne(page, SHARED[3], async () => {
    await page.evaluate(async () => {
      const sheet = document.querySelector('.import-sheet')
      const [parent, next] = [sheet.parentNode, sheet.nextSibling]
      sheet.remove()
      await new Promise((done) => setTimeout(done, 100))
      parent.insertBefore(sheet, next)
    })
    await page.waitForTimeout(2000)
  })
}
/**
 * The flow's `repeat` and `tapOn`: swipe up a fifth of the screen until `mark` starts higher than "Add to cellar"
 * (Maestro's `above` reads top edges only), then tap the middle of `target`, whatever is drawn there.
 */
const swipeThenTap = async (page, target, mark) => {
  await mark.waitFor({ state: 'attached' })
  const top = async (found) => (await found.boundingBox()).y
  const button = page.locator('.wine-form-submit')
  for (let swipes = 0; swipes < 10 && (await top(mark)) >= (await top(button)); swipes++) await swipeUp(page)
  await tapMiddle(page, target)
}
const swipeUp = async (page, sheet = '.wine-form-body') => {
  await page.locator(sheet).evaluate((body) => (body.scrollTop += innerHeight / 5))
  await page.waitForTimeout(300)
}
const tapMiddle = async (page, target) => {
  await page.waitForTimeout(600)
  const box = await target.boundingBox()
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
}
/** Leaves "Where you drank it" where the simulator had it: behind the bar, starting a little higher than the button. */
const behindTheBar = async (page, row) => {
  const under = (await row.boundingBox()).y - (await page.locator('.wine-form-submit').boundingBox()).y
  await page.locator('.wine-form-body').evaluate((body, by) => (body.scrollTop += by), under + 5)
}
const firstWine = async (page, _mode, _seconds, { behind = false, rowAsMark = false } = {}) => {
  await page.evaluate(() => window.tapTab('scan'))
  await page.getByText('Type it in').waitFor()
  await page.waitForTimeout(1500)
  await picture(page, 'first-wine-add')
  await press(page.getByText('Type it in'))
  await page.getByPlaceholder('e.g. Barolo Riserva').click()
  await page.keyboard.type('Simulator Red')
  await page.waitForTimeout(1500)
  await picture(page, 'first-wine-name')
  await page.getByText('Add wine', { exact: true }).click()
  await page.getByRole('radio', { name: 'Red', exact: true }).click()
  const details = page.getByRole('button', { name: /^(More|Fewer) details/ })
  await swipeThenTap(page, page.getByRole('button', { name: 'Write a note' }), details)
  await page.getByPlaceholder(/Anything else about this pour/).click()
  await page.keyboard.type('Good')
  await page.waitForTimeout(1500)
  await picture(page, 'first-wine-note')
  await page.getByText('Add wine', { exact: true }).click()
  for (let swipes = 0; swipes < 3; swipes++) await swipeUp(page)
  await tapMiddle(page, details)
  const row = page.getByRole('button', { name: /^Where you drank it/ })
  const further = page.getByRole('button', { name: /^Tried on/ })
  if (behind) await behindTheBar(page, row)
  await swipeThenTap(page, row, rowAsMark ? row : further)
  await swipeThenTap(page, page.getByPlaceholder('City, restaurant, or winery'), further)
  await page.keyboard.type('Home')
  await page.waitForTimeout(1500)
  await picture(page, 'first-wine-place')
  await page.getByText('Add wine', { exact: true }).click()
  await page.getByRole('button', { name: 'Add to cellar' }).click()
  await page.getByText('Saved to your cellar').waitFor()
  await page.getByRole('button', { name: 'Done' }).click()
  await page.getByRole('button', { name: 'Simulator Red, show details' }).click()
  await press(page.getByRole('button', { name: 'Rate it' }))
  await page.getByRole('button', { name: 'Save changes' }).waitFor()
  await page.waitForTimeout(2000)
  await picture(page, 'first-wine-rate-it')
}

/** The flows that talk to the stand-in server. */
const served = (flow) => /^# server: yes$/m.test(readFileSync(join(ROOT, `mobile/flows/${flow}.yaml`), 'utf8'))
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
  await press(page.getByRole('button', { name: 'Menu', exact: true }))
  const photos = page.getByRole('button', { name: 'Photos', exact: true })
  if (!picture) return void (await photos.waitFor())
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), press(photos)])
  await chooser.setFiles({ name: 'IMG_0007.jpeg', mimeType: 'image/jpeg', buffer: picture })
  await page.locator('.menu-results, .scan-failed-card, .menu-scan-status [role=alert]').first().waitFor()
}

/** Leaves the results for a tab whose code is still coming. */
const scanAndLeave = async (page) => {
  await scan(MENU)(page)
  await page.waitForTimeout(1500)
  await page.evaluate(() => window.tapTab('more'))
}

const tryItFirst = async (page) => {
  await page.getByRole('button', { name: 'Try it first, no account needed' }).click()
  // The flow waits for iOS's question about notifications, so the app has to ask it.
  await page.waitForFunction(() => window.notificationsAsked === 1, null, { timeout: 15_000 })
  await page.getByText('Tried (0)').waitFor()
  // The flow takes a picture here.
  await page.waitForTimeout(1500)
  await page.screenshot({ path: join(out, 'guest-first-run-empty.png') })
}
const firstRunAsGuest = async (page) => {
  await tryItFirst(page)
  // The flow taps it without scrolling, and Playwright would scroll by itself.
  await page.evaluate(() => window.tapTab('scan'))
  const { y, height } = await page.getByText('Type it in').boundingBox()
  if (y < 20 || y + height > 583) throw new Error(`"Type it in" is at ${y.toFixed(0)} to ${(y + height).toFixed(0)}, not between the status bar and the tab bar`)
  await addAWine(page)
}
// The flows with a server that misbehaves (#648). A tap can't scroll, but Playwright's click does by
// itself: so each of these has to find its target where a finger could, not under the tab bar or a sheet.
const press = async (target) => {
  await target.waitFor()
  await target.page().waitForTimeout(600)
  const why = await target.evaluate((el) => {
    const { left, right, top, bottom } = el.getBoundingClientRect()
    const hit = document.elementFromPoint((left + right) / 2, (top + bottom) / 2)
    const low = el.closest('[role="dialog"], [role="alertdialog"], .modal, .auth-screen') ? 667 : 583
    return top < 20 || bottom > low ? `it is at ${top.toFixed(0)} to ${bottom.toFixed(0)}` : hit && (el.contains(hit) || hit.contains(el)) ? '' : `"${hit?.className}" covers it`
  })
  if (why) throw new Error(`a tap would miss ${target}: ${why}`)
  await target.click()
}
const typeIn = async (page, name) => {
  // Opened again, the bar comes a moment after the cellar.
  await page.waitForFunction(() => window.tapTab)
  await page.evaluate(() => window.tapTab('scan'))
  await press(page.getByText('Type it in'))
  // The flow taps this to put the keyboard away.
  await page.getByText('Add wine', { exact: true }).waitFor()
  await page.getByPlaceholder('e.g. Barolo Riserva').fill(name)
  await press(page.getByRole('radio', { name: 'Red', exact: true }))
}
const addToCellar = (page) => press(page.getByRole('button', { name: 'Add to cellar' }))
const savedAndDone = async (page) => {
  await page.getByText('Saved to your cellar').waitFor()
  await press(page.getByRole('button', { name: 'Done' }))
}
/** The line above the cellar. */
const line = (page, words) => page.locator('.load-error-message').filter({ hasText: words }).waitFor()
const lineGoes = (page) => page.locator('.load-error-message').waitFor({ state: 'hidden', timeout: 60_000 })
const details = (page, name) => page.getByRole('button', { name: `${name}, show details` })
/**
 * Closed by force and opened again: the phone keeps its files, its preferences and what the app stored.
 * Doesn't wait for the launch screen to go, as Maestro sees the cellar through it too.
 */
const reopen = async (page, meanwhile = async () => {}) => {
  const url = page.url()
  await page.goto('about:blank')
  await meanwhile()
  await page.goto(url)
}
const picture = (page, name) => page.screenshot({ path: join(out, `${name}.png`) })

const saveNoAnswer = async (page, mode, _seconds, beforeClosing = async () => {}) => {
  await tryItFirst(page)
  await typeIn(page, 'Simulator Red')
  await mode('hang')
  await addToCellar(page)
  await savedAndDone(page)
  await line(page, "1 change hasn't reached your account yet")
  await picture(page, 'save-no-answer-unsent')
  await mode('normal&after-saves=2')
  await typeIn(page, 'Second Red')
  await addToCellar(page)
  await savedAndDone(page)
  await lineGoes(page)
  await typeIn(page, 'Closed Early')
  await mode('hang')
  await addToCellar(page)
  await page.getByRole('button', { name: 'Saving…' }).waitFor()
  await mode('hang&after-saves=1')
  await beforeClosing()
  await reopen(page, () => mode('normal'))
  await details(page, 'Closed Early').waitFor()
}
const closedTooLate = (page, mode) => saveNoAnswer(page, mode, 0, () => page.getByText('Saved to your cellar').waitFor())
const expiredGuest = async (page, mode, seconds) => {
  await mode(`short-token&seconds=${seconds}`)
  await tryItFirst(page)
  await typeIn(page, 'Simulator Red')
  await addToCellar(page)
  await savedAndDone(page)
  await details(page, 'Simulator Red').waitFor()
  await mode('drop&until=expired')
  await reopen(page)
  await line(page, "Couldn't reach your account")
  await picture(page, 'expired-guest-reopened')
  await typeIn(page, 'Second Red')
  await addToCellar(page)
  await savedAndDone(page)
  await press(details(page, 'Simulator Red'))
  await picture(page, 'expired-guest-details')
  // As the flow: the message gone, then the sheet swiped to its end, a fifth of the screen at a time.
  await page.getByText(/^Saved on this phone/).waitFor({ state: 'detached' })
  for (let swipes = 0; swipes < 2; swipes++) await swipeUp(page, '.wine-detail-body')
  await press(page.getByRole('button', { name: 'Delete Simulator Red' }))
  await press(page.getByRole('button', { name: 'Remove', exact: true }))
  await details(page, 'Simulator Red').waitFor({ state: 'detached' })
  await page.waitForTimeout(1000)
  await reopen(page)
  await line(page, "Couldn't reach your account")
  await picture(page, 'expired-guest-reopened-again')
  await mode('normal&after-seen=line:3:unreachable')
  await lineGoes(page)
}
const BACK_ONCE_SEEN = 'normal&after-seen=line:2:unreachable'
const relaunchUnreachable = async (page, mode) => {
  await tryItFirst(page)
  await typeIn(page, 'Simulator Red')
  await addToCellar(page)
  await savedAndDone(page)
  await details(page, 'Simulator Red').waitFor()
  await mode('drop')
  await typeIn(page, 'Second Red')
  await addToCellar(page)
  await savedAndDone(page)
  await line(page, "1 change hasn't reached your account yet")
  await reopen(page)
  await line(page, "Couldn't reach your account")
  await picture(page, 'relaunch-unreachable-reopened')
  await mode(BACK_ONCE_SEEN)
  await lineGoes(page)
}
/** The app opens again with the server in reach, so the message never comes. Only what the app measured can tell: nothing here waits for the words. */
const neverSaysSo = async (page, mode) => {
  await tryItFirst(page)
  await typeIn(page, 'Simulator Red')
  await addToCellar(page)
  await savedAndDone(page)
  await mode('drop')
  await typeIn(page, 'Second Red')
  await addToCellar(page)
  await savedAndDone(page)
  await reopen(page, () => mode('normal'))
  await mode(BACK_ONCE_SEEN)
}
/** As a finger does: only a field above the keyboard, where the last one left it up. */
const touchField = async (field, lowest) => {
  await field.waitFor()
  await field.page().waitForTimeout(800)
  const { y, height } = await field.boundingBox()
  if (y < 20 || y + height > lowest) throw new Error(`a tap would miss ${field}: it is at ${y.toFixed(0)} to ${(y + height).toFixed(0)}`)
  await field.click()
}
const typeSignIn = async (page, { email, password }, flow, beforePassword = (page) => page.keyboard.press('Enter')) => {
  await press(page.getByRole('button', { name: 'Continue with email' }))
  await touchField(page.getByLabel('Email', { exact: true }), 667)
  // The flow needs the keyboard up before it can tap its keys. Typed sooner, the page is scrolled as for nobody.
  await page.waitForTimeout(800)
  await page.keyboard.type(email)
  // The keyboard's "next", "go" and "send" are one key, Enter to the page.
  await beforePassword(page)
  await page.keyboard.type(password)
  await page.waitForTimeout(800)
  await picture(page, `${flow}-sign-in`)
  await page.keyboard.press('Enter')
}
const signedInEmpty = async (page) => {
  await page.waitForFunction(() => window.notificationsAsked === 1, null, { timeout: 15_000 })
  await page.getByText('Tried (0)').waitFor()
  await page.waitForTimeout(1500)
}
const askFriend = async (page, address, flow) => {
  await typeSignIn(page, FRIEND_FLOW, flow)
  await signedInEmpty(page)
  await page.evaluate(() => window.tapTab('friends'))
  await press(page.getByRole('button', { name: 'Friends', exact: true }))
  await page.getByText('Add a friend').waitFor()
  await picture(page, `${flow}-friends`)
  await touchField(page.getByPlaceholder('friend@example.com'), 583)
  await page.keyboard.type(address)
  await page.waitForTimeout(800)
  await picture(page, `${flow}-typed`)
  await page.keyboard.press('Enter')
}
const friendNotFound = async (page) => {
  await askFriend(page, FRIEND_FLOW.friend, 'friend-not-found')
  await page.getByText('No account found with that email.').waitFor()
}
const friendRequestFails = async (page, mode) => {
  await askFriend(page, REFUSED_FRIEND.email, 'friend-request-fails')
  await page.getByText("Couldn't send the request. Please try again.").waitFor()
  await page.waitForTimeout(1500)
  await picture(page, 'friend-request-fails-refused')
  await mode('drop&after-seen=friend-refused:keyboard-up')
  await page.keyboard.press('Enter')
  await page.getByText("Couldn't send the request. You're offline or the connection dropped.").waitFor()
}
/** The app moves the shorter reply into view, but not the longer one that takes its place. */
const longReplyTooLow = (page, mode) => friendRequestFails(page, async (set) => {
  await mode(set)
  await page.addStyleTag({ content: '.friends-add .form-error{position:relative;top:200px}' })
  await page.evaluate(() => void (Element.prototype.scrollIntoView = () => {}))
})
/** The keyboard put away, then the password field tapped. */
const tapPassword = async (page) => {
  await page.evaluate(() => document.activeElement.blur())
  await touchField(page.getByLabel('Password', { exact: true }), 667)
  await page.waitForTimeout(800)
}
const wayInUnreachable = async (page, mode, _seconds, beforePassword) => {
  await mode('drop')
  await press(page.getByRole('button', { name: 'Try it first, no account needed' }))
  await page.getByText('You need a connection to sign in or try Decanti.').waitFor()
  await page.waitForTimeout(1500)
  await picture(page, 'way-in-unreachable-welcome')
  await typeSignIn(page, FRIEND_FLOW, 'way-in-unreachable', beforePassword)
  await page.getByText("Couldn't reach Decanti.").waitFor()
  await page.waitForTimeout(1500)
  await picture(page, 'way-in-unreachable-form')
}
/** The home screen, and back. The page can't tell this from the real thing; a phone also stops it running meanwhile. */
const inFront = (page, yes) => page.evaluate((state) => {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state })
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => state === 'hidden' })
  document.dispatchEvent(new Event('visibilitychange'))
}, yes ? 'visible' : 'hidden')
const unsentComesBack = async (page, mode, _seconds, leaveApp = inFront) => {
  await tryItFirst(page)
  await mode('drop')
  await typeIn(page, 'Simulator Red')
  await addToCellar(page)
  await savedAndDone(page)
  await line(page, "1 change hasn't reached your account yet")
  await picture(page, 'unsent-comes-back-unsent')
  await mode('normal&after-seen=line:1:unsent:1')
  await lineGoes(page)
  await mode('drop&after-seen=cellar:1:Simulator-Red')
  await typeIn(page, 'Second Red')
  await addToCellar(page)
  await savedAndDone(page)
  await line(page, "1 change hasn't reached your account yet")
  await page.waitForTimeout(1000)
  await leaveApp(page, false)
  await mode('normal')
  await page.waitForTimeout(3000)
  await leaveApp(page, true)
  await lineGoes(page)
}
/** Left and returned to before the first tap, with nothing unsent: the app has nothing to tell, so the flow has to pass. */
const leftFirst = (steps) => async (page, ...rest) => {
  await page.getByRole('button', { name: 'Continue with email' }).waitFor()
  await inFront(page, false)
  await inFront(page, true)
  await steps(page, ...rest)
}
const pickPhoto = async (page) => {
  const button = page.getByRole('button', { name: 'Change photo' })
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), press(button)])
  await chooser.setFiles({ name: 'IMG_0007.jpeg', mimeType: 'image/jpeg', buffer: MENU })
}
const removePhoto = async (page) => {
  await press(page.getByRole('button', { name: 'Remove', exact: true }))
  await press(page.getByRole('button', { name: 'Remove photo' }))
}
const photoUnreachable = async (page, mode) => {
  await typeSignIn(page, PHOTO_FLOW, 'photo-unreachable')
  await signedInEmpty(page)
  await page.evaluate(() => window.tapTab('more'))
  // As the flow's swipes do: a fifth of the screen at a time, until the row three below shows.
  const row = page.getByRole('button', { name: /^App tour/ })
  await row.waitFor()
  for (let n = 0; n < 15 && (await row.boundingBox()).y > 660; n++) await page.evaluate(() => document.querySelector('.settings-menu').closest('.content').scrollBy(0, 133))
  await press(page.getByRole('button', { name: /^Edit profile/ }))
  await page.getByRole('button', { name: 'Change photo' }).waitFor()
  await mode('drop')
  await removePhoto(page)
  await page.getByText("Couldn't remove your profile photo. You're offline").waitFor()
  await page.waitForTimeout(1500)
  await picture(page, 'photo-unreachable-remove')
  await mode('drop&after-seen=photo-said:remove-failed')
  await pickPhoto(page)
  await page.getByText("Couldn't update your profile photo. You're offline").waitFor()
  await page.waitForTimeout(1500)
  await picture(page, 'photo-unreachable-change')
  await mode('normal&after-seen=photo-said:change-failed')
  await pickPhoto(page)
  await page.getByText('Profile photo updated.').waitFor()
  await page.waitForTimeout(1500)
  await picture(page, 'photo-unreachable-changed')
  await mode('normal&after-seen=photo-said:changed')
  await removePhoto(page)
  await page.getByText('Profile photo removed.').waitFor()
}
// The flows in which the app believes there is no connection (`welcome-offline`). The real tab bar isn't on the welcome screen.
const bars = async (page, bottom) => (await page.context().newCDPSession(page)).send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 20, bottom } })
const pill = (page, state = 'visible') => page.locator('.offline-banner').waitFor({ state })
const offlineWelcome = async (page, mode) => {
  await mode('offline&after-seen=welcome')
  await pill(page)
  await mode('offline&after-seen=welcome-offline:1')
  await picture(page, 'offline-welcome-dropped')
  await reopen(page)
  await bars(page, 0)
  await pill(page)
  await mode('normal&after-seen=welcome-offline:2')
  await pill(page, 'hidden')
  await press(page.getByRole('button', { name: 'Try it first, no account needed' }))
  await page.waitForFunction(() => document.querySelector('.content') && window.tapTab)
  await bars(page, 84)
  await page.getByText('Tried (0)').waitFor()
  await page.waitForTimeout(3000)
  await page.evaluate(() => window.tapTab('more'))
  const row = page.getByRole('link', { name: 'Terms of use' })
  await row.waitFor()
  for (let n = 0; n < 20 && (await row.boundingBox()).y > 660; n++) await page.evaluate(() => document.querySelector('.settings-menu').closest('.content').scrollBy(0, 133))
  await press(page.getByRole('button', { name: /^App tour/ }))
  await page.getByText('1 of 6').waitFor()
  await mode('offline')
  await pill(page)
  for (let step = 1; step <= 6; step++) {
    await page.getByText(`${step} of 6`).waitFor()
    await mode(`offline&after-seen=guide-offline:${step}`)
    if (step === 1 || step === 6) await picture(page, `offline-welcome-guide-${step}-${await page.evaluate(() => getComputedStyle(document.documentElement).fontSize)}`)
    await press(page.getByRole('button', { name: step < 6 ? 'Next' : 'Not now' }))
  }
}
const offlineBadge = async (page, mode) => {
  await typeSignIn(page, WISH_FLOW, 'offline-badge')
  await signedInEmpty(page)
  await page.evaluate(() => window.tapTab('scan'))
  const wish = page.getByRole('button', { name: 'Want to try', exact: true })
  await wish.waitFor()
  await mode('offline')
  await pill(page)
  await press(wish)
  await press(page.getByText('Type it in'))
  await page.getByPlaceholder('e.g. Barolo Riserva').fill('Simulator Red')
  await press(page.getByRole('radio', { name: 'Red', exact: true }))
  await press(page.getByRole('button', { name: 'Save to try' }))
  await mode('normal&after-seen=badge-toast:over-both')
  await pill(page, 'hidden')
}
/** offline-badge, with the toast naming another badge from the moment it shows. */
const otherBadge = async (page, mode) => {
  await page.evaluate(() => new MutationObserver(() => {
    const title = document.querySelector('.badge-toast-title')
    if (title && title.textContent !== 'First Pour unlocked') title.textContent = 'First Pour unlocked'
  }).observe(document, { subtree: true, childList: true, characterData: true }))
  await offlineBadge(page, mode)
}
/** A fault that comes only once the flow has got this far. */
const onceAfter = (page, mode, at, content) => async (next) => {
  await mode(next)
  if (next !== at) return
  await page.addStyleTag({ content })
  // And in the page that is opened next.
  await page.addInitScript((css) => document.addEventListener('DOMContentLoaded', () => document.head.appendChild(document.createElement('style')).append(css)), content)
}
// Late enough that the sheet, which holds the plans still when the trial steps come or go, doesn't make up for it.
const DROP = '@keyframes drop{to{transform:translateY(20px)}}'
const proSheet = async (page, mode) => {
  await typeSignIn(page, FRIEND_FLOW, 'pro-sheet')
  await signedInEmpty(page)
  await page.evaluate(() => window.tapTab('more'))
  const [open, down, close] = [/^Decanti Pro/, 'Go to plans', 'Close'].map((name) => page.getByRole('button', { name }))
  await press(open)
  await down.waitFor()
  await mode('normal&after-seen=pro-top:online:24')
  await picture(page, 'pro-sheet-top')
  await press(down)
  await mode('normal&after-seen=pro-plans:online:24')
  await picture(page, 'pro-sheet-plans')
  await press(page.getByRole('radio', { name: /^Monthly/ }))
  await mode('normal&after-seen=pro-chose:monthly:online:24')
  await press(page.getByRole('radio', { name: /^Yearly/ }))
  await mode('normal&after-seen=pro-chose:yearly:online:24')
  await press(close)
  await page.locator('.pro-paywall').waitFor({ state: 'detached' })
  await mode('offline')
  await pill(page)
  await press(open)
  await down.waitFor()
  await mode('offline&after-seen=pro-top:offline:24')
  await picture(page, 'pro-sheet-offline-top')
  await press(down)
  await mode('offline&after-seen=pro-plans:offline:24')
  await picture(page, 'pro-sheet-offline-plans')
  await mode('normal&after-seen=pro-parts:offline:24')
  await pill(page, 'hidden')
  await mode('normal&after-seen=pro-close:back:24')
  await picture(page, 'pro-sheet-back')
  await press(close)
}
const REFUSED = { flow: 'friend-request-fails', screen: 'welcome', steps: friendRequestFails, keyboard: 260 }
const LARGEST = ':root{font-size:24px!important}'
const WAY_IN = { flow: 'way-in-unreachable', screen: 'welcome', steps: wayInUnreachable, keyboard: 260, css: LARGEST }
/** The same at the default text size, where the message was behind the keyboard on the simulator (#890). */
const WAY_IN_DEFAULT = { ...WAY_IN, css: ':root{font-size:16px!important}', needs: needsOf('way-in-unreachable').map((check) => check.replace(/:24$/, ':16')) }
const byPassword = (page, mode, seconds) => wayInUnreachable(page, mode, seconds, tapPassword)
const UNSENT = { flow: 'unsent-comes-back', screen: 'welcome', steps: unsentComesBack }
const PHOTO = { flow: 'photo-unreachable', screen: 'welcome', steps: photoUnreachable, keyboard: 260 }
const OFFLINE = { flow: 'offline-welcome', screen: 'welcome-offline', steps: offlineWelcome, bottom: 0 }
const BADGE = { flow: 'offline-badge', screen: 'welcome-offline', steps: offlineBadge, keyboard: 260 }
const PRO = { flow: 'pro-sheet', screen: 'welcome-offline', steps: proSheet, keyboard: 260, css: LARGEST, store: true }
const SHARE = { flow: 'share-file', screen: 'cellar', steps: shareFiles(SHARED), share: true }
const SHARE_CLOSED = { flow: 'share-file-closed', screen: 'cellar', steps: shareClosed, share: true }
const FIRST_WINE = { flow: 'first-wine-keyboard', steps: firstWine, keyboard: 260 }
const NO_FRIEND = { flow: 'friend-not-found', screen: 'welcome', steps: friendNotFound, keyboard: 260 }
const NO_ANSWER = { flow: 'save-no-answer', screen: 'welcome', steps: saveNoAnswer }
const EXPIRED = { flow: 'expired-guest', screen: 'welcome', steps: expiredGuest }
/** Renewed without a pause until it runs out, which a break can stand: it saves over a minute. */
const EXPIRED_SOON = { ...EXPIRED, seconds: 15 }
const UNREACHABLE = { flow: 'relaunch-unreachable', screen: 'welcome', steps: relaunchUnreachable }
const GUEST = { flow: 'guest-first-run', screen: 'welcome', steps: firstRunAsGuest }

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
  // Its buttons are in the part a tap on its name opens (#1017).
  await page.locator('.menu-open').first().click()
  const button = page.getByRole('button', { name: 'Save to try' }).first()
  await button.scrollIntoViewIfNeeded()
  await page.waitForTimeout(1000)
  await button.click()
  await page.getByRole('button', { name: 'Saved to try' }).waitFor()
}
/** Opens every wine and goes to the end of the list, as `menu-cards` does. */
const openAll = async (page) => {
  for (const wine of await page.locator('.menu-open').all()) await wine.click()
  await page.evaluate(() => { const box = document.querySelector('.content'); box.scrollTop = box.scrollHeight })
  await page.waitForTimeout(2000)
}
const SAVED = { flow: 'menu-prices', screen: 'menu', needs: ['menu-cards', 'menu-saved:$185'] }

/** `server` breaks the stand-in server, `app` what the app sends it. `says` is what the server's own verdict then has to say.
 * `modes` has the server do something else than the flow asks. `seconds` is how long a short session lasts.
 * `late` is the page whose code takes 5.5 s: until then React keeps the page before it, hidden, as a phone does for about 0.3 s. `fails` is the check that has to be missing or FAIL. Without it, the flow has to pass. */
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
  { flow: 'menu-cards', screen: 'menu', needs: ['menu-cards', 'menu-buttons', 'menu-last'], name: 'every wine of the sample menu opened', steps: openAll },
  { flow: 'menu-cards', screen: 'menu', needs: ['menu-cards', 'menu-buttons', 'menu-last'], name: 'an open wine is without its buttons', steps: openAll, css: '.menu-result:nth-child(3) .menu-save-btn{display:none}', fails: 'menu-buttons', logsFail: true },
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
  { ...SHARE, name: 'as it is' },
  { ...SHARE, name: 'one file never comes', steps: shareFiles(SHARED.slice(0, 3)), fails: 'shared-zip:sheet-4' },
  { ...SHARE, name: 'a file opens the import twice', steps: shareFiles([SHARED[0], ...SHARED]), fails: 'shared-tsv:sheet-2' },
  { ...SHARE, name: 'the add button is under the tab bar', css: '.import-sheet .rank-reveal-actions{transform:translateY(200px)}', steps: async (page) => { await handOver(page, SHARED[0]); await page.waitForTimeout(3000) }, fails: 'shared-csv:sheet-1', logsFail: true },
  { ...SHARE, name: 'the last file is handed over twice', steps: shareFiles([...SHARED, SHARED.at(-1)]), fails: 'shared-zip:delivered-again', logsFail: true },
  { ...SHARE, name: 'the last address comes again', steps: addressAgain, fails: 'shared:unopened', logsFail: true },
  { ...SHARE, name: 'the last import opens again', steps: opensAgain, fails: 'shared-zip:sheet-5', logsFail: true },
  { ...SHARE_CLOSED, name: 'as it is' },
  { ...SHARE_CLOSED, name: 'every file is handed over twice', steps: (...args) => shareClosed(...args, { twice: true }), fails: 'shared-csv:delivered-again', logsFail: true },
  { ...SHARE_CLOSED, name: 'a copy stays until the next launch', keeps: 'shared-csv', fails: 'shared-csv:inbox-empty', logsFail: true },
  { ...SHARE_CLOSED, name: 'no file comes', steps: async () => {}, fails: 'shared-csv:sheet-1' },
  { ...FIRST_WINE, name: 'as it is' },
  { ...FIRST_WINE, name: 'the camera button is under the tab bar', css: '.finder-shutter{transform:translateY(300px)}', fails: 'add-tab-fits', logsFail: true },
  { ...FIRST_WINE, name: '"Type it in" is under the tab bar', css: '.finder-side:last-child{transform:translateY(300px)}', fails: 'add-tab-fits', logsFail: true },
  { ...FIRST_WINE, name: 'the Add tab scrolls', css: '.scan-hub{padding-bottom:400px}', fails: 'add-tab-fits', logsFail: true },
  // A failed menu scan keeps its card under the frame once Label is chosen: the tab is longer then, and isn't measured.
  { ...FIRST_WINE, name: 'a failed scan’s card is under the frame', steps: async (page, ...rest) => { await scan(NO_MENU)(page); await press(page.getByRole('button', { name: 'Label', exact: true })); await page.locator('.finder:not(.is-compact) ~ .menu-scan-status .scan-failed-card').waitFor(); await page.waitForTimeout(2000); await firstWine(page, ...rest) } },
  { ...FIRST_WINE, name: 'a row starts out behind the bar', steps: (...args) => firstWine(...args, { behind: true }) },
  { ...FIRST_WINE, name: 'a row behind the bar is tapped as soon as its top is above the button’s', steps: (...args) => firstWine(...args, { behind: true, rowAsMark: true }), fails: 'form-keyboard:place' },
  { ...FIRST_WINE, name: 'no keyboard comes up', keyboard: 0, fails: 'form-keyboard:name' },
  { ...FIRST_WINE, name: 'something covers the name', css: '.name-field{position:relative}.name-field:focus-within::after{content:"";position:absolute;inset:0;background:#fff}', fails: 'form-keyboard:name', logsFail: true },
  { ...FIRST_WINE, name: 'the rating is out of view', css: '.form-ratings-quick{position:relative;top:-600px}', fails: 'rate-it', logsFail: true },
  { ...NO_ANSWER, name: 'as it is' },
  { ...NO_ANSWER, name: 'the server never hangs', modes: { hang: 'normal' }, says: /0 tries to save the first wine were left without an answer/ },
  { ...NO_ANSWER, name: 'the form closes too late', slowForm: true, fails: 'saved-here:Simulator-Red', logsFail: true },
  { ...NO_ANSWER, name: 'a wine is sent twice', app: 'sends the wine twice', says: /"Simulator Red" arrived 2 times, not once/ },
  { ...NO_ANSWER, name: 'closing the app loses the wine it was saving', loseWhenClosed: 'cellar-outbox', fails: 'cellar:3:Closed-Early+Second-Red+Simulator-Red', says: /"Closed Early" arrived 0 times, not once/ },
  { ...NO_ANSWER, name: 'the app is closed only after the form has', steps: closedTooLate, fails: 'cut-off:Closed-Early' },
  { ...EXPIRED, name: 'as it is' },
  { ...EXPIRED_SOON, name: 'closing the app signs the guest out', loseWhenClosed: 'auth-token', fails: 'reopened:2', logsFail: true },
  { ...EXPIRED_SOON, name: 'the phone keeps no copy of the cellar', loseWhenClosed: 'cellar-cache', fails: 'kept:2:0:Simulator-Red' },
  { ...EXPIRED_SOON, name: 'the guest is no guest once the app is opened again', noGuestWhenReopened: true, fails: 'guest', logsFail: true },
  { ...EXPIRED_SOON, name: 'the sheet header’s fade lies over Close', css: '.wine-detail-header::after{inset:0!important;height:auto!important;background:var(--surface)!important}', fails: 'wine-details', logsFail: true },
  { ...EXPIRED_SOON, name: 'the removal is never sent', app: 'never sends the removal', says: /"Simulator Red" was removed 0 times, not once/ },
  { ...EXPIRED_SOON, name: 'the removal is sent twice', app: 'removes it twice', says: /"Simulator Red" was removed 2 times, not once/ },
  { ...EXPIRED_SOON, name: 'the session does not run out', modes: { 'drop&until=expired': 'drop' }, seconds: 600, fails: 'reopened:2:expired' },
  { ...UNREACHABLE, name: 'as it is' },
  { ...UNREACHABLE, name: 'the guest is no guest once the app is opened again', noGuestWhenReopened: true, fails: 'guest', logsFail: true },
  { ...UNREACHABLE, name: 'the server stays in reach', modes: { drop: 'normal' }, says: /no try to save the second wine was dropped/ },
  { ...UNREACHABLE, name: 'one wine is not drawn', css: '.wine-list li:last-child .wine-name{display:none}', fails: 'kept:2:1:Second-Red+Simulator-Red', logsFail: true },
  { ...UNREACHABLE, name: 'closing the app loses the unsent wine', loseWhenClosed: 'cellar-outbox', fails: 'kept:2:1:Second-Red+Simulator-Red', says: /"Second Red" arrived 0 times, not once/ },
  { ...UNREACHABLE, name: 'the server never comes back', modes: { [BACK_ONCE_SEEN]: 'drop' }, fails: 'line-gone:2' },
  { ...UNREACHABLE, name: 'the server is back before the launch screen has gone', modes: { [BACK_ONCE_SEEN]: 'normal' }, fails: 'line:2:unreachable' },
  { ...UNREACHABLE, name: 'the message never comes', steps: neverSaysSo, fails: 'line:2:unreachable' },
  { ...NO_FRIEND, name: 'as it is' },
  { ...NO_FRIEND, name: 'the reply stays behind the keyboard', css: '.content{scroll-padding-bottom:0!important}', fails: 'friend-reply:keyboard-up', logsFail: true },
  { ...NO_FRIEND, name: 'the app is left and returned to first', steps: leftFirst(friendNotFound) },
  { ...NO_FRIEND, name: 'the reply is cut off inside its box', css: '.friends-add .form-error{max-height:14px;overflow:hidden}', fails: 'friend-reply:keyboard-up', logsFail: true },
  { ...NO_FRIEND, name: 'no keyboard comes up', keyboard: 0, fails: 'friend-reply:keyboard-up' },
  { ...NO_FRIEND, name: 'only the thin bar of a hardware keyboard comes up', keyboard: 55, fails: 'friend-reply:keyboard-up' },
  { ...NO_FRIEND, name: 'the address is looked up twice', app: 'looks the address up twice', says: /2 addresses were looked up, not 1/ },
  { ...REFUSED, name: 'as it is' },
  { ...REFUSED, name: 'the reply stays behind the keyboard', css: '.content{scroll-padding-bottom:0!important}', fails: 'friend-refused:keyboard-up', logsFail: true },
  { ...REFUSED, name: 'only the longer reply stays behind the keyboard', steps: longReplyTooLow, fails: 'friend-dropped:keyboard-up', logsFail: true },
  { ...REFUSED, name: 'the reply is cut off inside its box', css: '.friends-add .form-error{max-height:14px;overflow:hidden}', fails: 'friend-refused:keyboard-up', logsFail: true },
  { ...REFUSED, name: 'no keyboard comes up', keyboard: 0, fails: 'friend-refused:keyboard-up' },
  { ...REFUSED, name: 'the request is sent twice', app: 'sends the friend request twice', says: /2 friend requests came, not 1/ },
  { ...REFUSED, name: 'the server stays in reach', modes: { 'drop&after-seen=friend-refused:keyboard-up': 'normal' }, fails: 'friend-dropped:keyboard-up', says: /no second try was dropped/ },
  { ...WAY_IN, name: 'as it is' },
  { ...WAY_IN, name: 'the password field is tapped, not reached with "next"', steps: byPassword },
  { ...WAY_IN_DEFAULT, name: 'the text is at its default size' },
  { ...WAY_IN_DEFAULT, name: 'the default size, and the password field is tapped', steps: byPassword },
  { ...WAY_IN, name: 'the welcome screen’s message is under the clock', css: `${LARGEST}.auth-notice p{position:relative;top:-140px}`, fails: 'way-in-said:24', logsFail: true },
  { ...WAY_IN, name: 'the form’s message is behind the keyboard', css: `${LARGEST}.auth-email-step{scroll-padding-bottom:0!important}`, fails: 'email-said:keyboard-up:24', logsFail: true },
  { ...WAY_IN, name: 'the welcome screen’s message is cut off inside its box', css: `${LARGEST}.auth-choices .auth-notice p{max-height:30px;overflow:hidden}`, fails: 'way-in-said:24', logsFail: true },
  { ...WAY_IN, name: 'the form’s message is cut off inside its box', css: `${LARGEST}.auth-email-step .form-error{max-height:30px;overflow:hidden}`, fails: 'email-said:keyboard-up:24', logsFail: true },
  { ...WAY_IN, name: 'the button says nothing', css: `${LARGEST}.auth-choices .auth-notice{display:none}`, fails: 'way-in-said:24' },
  { ...WAY_IN, name: 'the text is not at its largest', css: ':root{font-size:16px!important}', fails: 'way-in-said:24' },
  { ...WAY_IN, name: 'the server stays in reach', modes: { drop: 'normal' }, fails: 'way-in-said:24', says: /1 guest accounts were made/ },
  { ...UNSENT, name: 'as it is' },
  { ...UNSENT, name: 'the server never comes back while the app is open', modes: { 'normal&after-seen=line:1:unsent:1': 'drop' }, fails: 'line-gone:1' },
  { ...UNSENT, name: 'the server never comes back while the app is away', modes: { normal: 'drop' }, fails: 'line-gone:1:after-background', says: /"Second Red" arrived 0 times, not once/ },
  { ...UNSENT, name: 'the app is never left', steps: (page, mode) => unsentComesBack(page, mode, 0, async () => {}), fails: 'background:1' },
  { ...UNSENT, name: 'the app is left and returned to first', steps: leftFirst(unsentComesBack) },
  { ...UNSENT, name: 'a wine is sent twice', app: 'sends the wine twice', says: /"Simulator Red" arrived 2 times, not once/ },
  { ...UNSENT, name: 'the server stays in reach', modes: { drop: 'normal' }, fails: 'line:1:unsent:1', says: /no try to save "Simulator Red" was dropped/ },
  { ...PHOTO, name: 'as it is' },
  { ...PHOTO, name: 'the app is slow to say so', app: 'is slow to give up', fails: 'photo-said:remove-failed', logsFail: true },
  { ...PHOTO, name: 'the app does not know a lost connection when it sees one', app: 'loses the reason', fails: 'photo-said:unknown', logsFail: true },
  { ...PHOTO, name: 'the message is off the screen', css: '.account-flash{position:relative;top:-200px}', fails: 'photo-said:remove-failed', logsFail: true },
  { ...PHOTO, name: 'the message is cut off inside its box', css: '.account-flash p{max-height:14px;overflow:hidden}', fails: 'photo-said:remove-failed', logsFail: true },
  { ...PHOTO, name: 'the new photo is sent twice', app: 'sends the photo twice', says: /2 photos came, not 1/ },
  { ...PHOTO, name: 'the server stays in reach', modes: { drop: 'normal' }, fails: 'photo-said:remove-failed', says: /0 photo changes were dropped/ },
  { ...OFFLINE, name: 'as it is' },
  { ...OFFLINE, name: 'as it is, at the largest text', css: LARGEST },
  { ...OFFLINE, name: 'the pill lies over the ways in', css: 'html.is-offline:has(.auth-welcome) .offline-banner{bottom:150px!important}', fails: 'welcome-offline:1', logsFail: true },
  { ...OFFLINE, name: 'the pill lies over the legal links, opened again', steps: (page, mode) => offlineWelcome(page, onceAfter(page, mode, 'offline&after-seen=welcome-offline:1', 'html.is-offline:has(.auth-welcome) .auth-legal{position:fixed;bottom:20px;z-index:0}')), fails: 'welcome-offline:2', logsFail: true },
  { ...OFFLINE, name: 'the app is never told', modes: { 'offline&after-seen=welcome': 'drop' }, fails: 'welcome-offline:1' },
  { ...OFFLINE, name: 'the pill is under the clock in the guide', css: 'html.is-offline.user-guide-open .offline-banner{top:0!important}', fails: 'guide-offline:1', logsFail: true },
  { ...OFFLINE, name: 'the pill lies over the last step’s buttons', steps: (page, mode) => offlineWelcome(page, onceAfter(page, mode, 'offline&after-seen=guide-offline:5', 'html.is-offline.user-guide-open .offline-banner{top:300px!important;bottom:auto!important}')), fails: 'guide-offline:6', logsFail: true },
  { ...OFFLINE, name: 'two guests are made', app: 'makes two guests', says: /2 guest accounts were made/ },
  { ...BADGE, name: 'as it is' },
  { ...BADGE, name: 'another badge is in its place', steps: otherBadge, fails: 'badge-toast:over-both' },
  { ...BADGE, name: 'the badge lies over the message', css: '.badge-toast-stack{transform:translateX(-50%)!important}', fails: 'badge-toast:over-both', logsFail: true },
  { ...BADGE, name: 'the badge stays up once the pill has gone', css: '.badge-toast-stack{bottom:284px!important;transform:translateX(-50%)!important}', fails: 'badge-toast:came-down', logsFail: true },
  { ...BADGE, name: 'the app is never told', modes: { offline: 'normal' }, fails: 'badge-toast:over-both', says: /nothing was tried without a connection/ },
  { ...BADGE, name: 'the wine is sent twice', app: 'sends the wine twice', says: /a wine arrived 2 times, not once/ },
  { ...PRO, name: 'as it is' },
  { ...PRO, name: 'there is no store', store: false, fails: 'pro-top:online:24' },
  { ...PRO, name: 'nothing shows that there is more below', css: `${LARGEST}.pro-paywall-cue{display:none!important}`, fails: 'pro-top:online:24', logsFail: true },
  { ...PRO, name: 'the header scrolls away', css: `${LARGEST}.pro-paywall>.modal-header{position:static!important}`, fails: 'pro-parts:online:24', logsFail: true },
  { ...PRO, name: 'the sheet ends under the tab bar', css: `${LARGEST}.pro-paywall-links{margin-bottom:-90px!important}`, fails: 'pro-parts:online:24', logsFail: true },
  { ...PRO, name: 'the monthly price is cut off', css: `${LARGEST}.pro-paywall-plan-price{max-width:110px;overflow:hidden;white-space:nowrap}`, fails: 'pro-plans:online:24', logsFail: true },
  { ...PRO, name: 'choosing Monthly moves the plans', css: `${LARGEST}${DROP}.pro-paywall-plans:has(.pro-paywall-plan:last-child.selected){animation:drop 1ms 100ms forwards}`, fails: 'pro-chose:monthly:online:24', logsFail: true },
  { ...PRO, name: 'choosing Yearly again moves the plans', steps: (page, mode) => proSheet(page, onceAfter(page, mode, 'normal&after-seen=pro-chose:monthly:online:24', `${DROP}.pro-paywall-plans:has(.pro-paywall-plan:first-child.selected){animation:drop 1ms 100ms forwards}`)), fails: 'pro-chose:yearly:online:24', logsFail: true },
  { ...PRO, name: 'the pill lies over the header', css: `${LARGEST}html.is-offline .offline-banner{top:40px!important;bottom:auto!important}`, fails: 'pro-top:offline:24', logsFail: true },
  { ...PRO, name: 'the end of the sheet can’t be scrolled clear of the pill', css: `${LARGEST}.pro-paywall{--offline-sheet-space:0px!important}`, fails: 'pro-parts:offline:24', logsFail: true },
  { ...PRO, name: 'the pill lies over a price', steps: (page, mode) => proSheet(page, onceAfter(page, mode, 'offline&after-seen=pro-top:offline:24', 'html.is-offline:has(.pro-paywall-cue:not(.is-below)) .offline-banner{bottom:300px!important}')), fails: 'pro-plans:offline:24', logsFail: true },
  { ...PRO, name: 'Close is gone once the connection is back', steps: (page, mode) => proSheet(page, onceAfter(page, mode, 'normal&after-seen=pro-parts:offline:24', '.pro-paywall .sheet-close{visibility:hidden}')), fails: 'pro-close:back:24', logsFail: true },
  { ...PRO, name: 'the app is never told', modes: { offline: 'normal' }, fails: 'pro-top:offline:24', says: /never heard that the phone is offline/ },
  { ...GUEST, name: 'as it is' },
  { ...GUEST, name: 'the app is left and returned to first', steps: leftFirst(firstRunAsGuest) },
  { ...GUEST, name: 'nothing is listening', steps: async () => {}, server: 'off', fails: 'server-reached' },
  { ...GUEST, name: 'the web view may not read the answers', steps: async () => {}, server: 'no permission', fails: 'server-reached', says: /only the web view's permission request/, asks: 'connection' },
  { ...GUEST, name: 'there is no way in without an account', steps: async () => {}, css: '.auth-guest{pointer-events:none}', fails: 'welcome' },
  { ...GUEST, name: 'a wine is there already', steps: async () => {}, seeded: true, fails: 'start-empty' },
  { ...GUEST, name: 'the account is not a guest’s', steps: tryItFirst, server: 'not a guest', fails: 'guest' },
  { ...GUEST, name: 'the cellar is blank', steps: tryItFirst, css: '.cellar-example{display:none}', fails: 'empty-cellar' },
  { ...GUEST, name: 'the phone keeps no wine', loseWines: true, fails: 'cellar:1:Simulator-Red' },
  { ...GUEST, name: 'the wine is sent twice', app: 'sends the wine twice', says: /a wine arrived 2 times, not once/ },
  { ...GUEST, name: 'the wine is never sent', app: 'never sends the wine', says: /a wine arrived 0 times, not once/ },
  { ...GUEST, name: 'another wine is sent', app: 'sends another wine', says: /the wine is "Simulator Rex"/ },
  { ...GUEST, name: 'the wine is someone else’s', app: 'gives the wine to someone else', says: /isn't the guest's own/ },
  { ...GUEST, name: 'the wine comes without the guest’s token', app: 'sends no token with the wine', says: /without the guest's token: POST \/rest\/v1\/wines/ },
  { ...GUEST, name: 'two guests are made', app: 'makes two guests', says: /2 guest accounts were made/ },
  { ...GUEST, name: 'the app asks for something the server does not know', app: 'asks for something new', says: /doesn't know: POST \/rest\/v1\/brand_new_table/ },
]

/** Runs before the server is asked anything: what breaks it. */
function breakServer(standIn, how) {
  if (how === 'no permission') {
    standIn.server.prependListener('request', (req, res) => {
      const { writeHead } = res
      res.writeHead = (status, headers) => writeHead.call(res, status, { ...headers, 'access-control-allow-headers': 'accept' })
    })
  }
  if (how === 'not a guest') {
    standIn.server.prependListener('request', (req, res) => {
      const { end } = res
      res.end = (body) => end.call(res, typeof body === 'string' ? body.replace('"is_anonymous":true', '"is_anonymous":false') : body)
    })
  }
}

const dists = []
function build(server = '', store = '') {
  const dist = mkdtempSync(join(tmpdir(), 'first-run-dist-'))
  dists.push(dist)
  execFileSync(process.execPath, [join(ROOT, 'node_modules/vite/bin/vite.js'), 'build', '--mode', 'mobile', '--outDir', dist, '--emptyOutDir', '--logLevel', 'error'], {
    cwd: ROOT, stdio: ['ignore', 'ignore', 'inherit'], env: { ...process.env, VITE_SCREENSHOT_MODE: '1', VITE_TEST_SERVER: server, VITE_SUPABASE_URL: '', VITE_SUPABASE_ANON_KEY: '', VITE_POSTHOG_KEY: '', VITE_REVENUECAT_IOS_API_KEY: store },
  })
  return dist
}

/** The app's files over real HTTP. Playwright answers permission requests itself once it handles a page's requests, so a flow with a server handles none. */
async function serve(dist) {
  const files = createServer((req, res) => {
    const { pathname } = new URL(req.url, 'http://localhost')
    try {
      const body = readFileSync(join(dist, pathname === '/' ? 'index.html' : pathname))
      res.writeHead(200, { 'content-type': TYPES[extname(pathname)] ?? (pathname === '/' ? 'text/html' : 'application/octet-stream') }).end(body)
    } catch {
      res.writeHead(404).end()
    }
  })
  await new Promise((done) => files.listen(0, '127.0.0.1', done))
  return files
}

/** One of the processes: runs each case it is sent and says how it went. Its server's port is in its own builds, made when a case first needs them. */
async function work(port) {
  const sites = {}
  let dist
  const plain = () => (dist ??= build())
  // As scripts/stand-in-bundle.sh makes them: only a flow with a stand-in store has that in its bundle.
  const site = (store) => (sites[store ? 'shop' : 'files'] ??= serve(build(`http://127.0.0.1:${port}`, store ? 'appl_decanti-stand-in' : '')))
  const browser = await chromium.launch({ args: ['--no-proxy-server', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1'] })
  process.on('exit', () => dists.forEach((made) => rmSync(made, { recursive: true, force: true })))
  process.on('disconnect', async () => {
    await browser.close()
    process.exit(0)
  })
  process.on('message', async (at) => {
    let right = false
    try {
      right = await replay(CASES[at], { browser, port, plain, site })
    } catch (error) {
      console.log(`FIRST_RUN_REPLAY FAIL ${CASES[at].flow}, ${CASES[at].name}: ${error.message}`)
    }
    if (process.connected) process.send({ right })
  })
  process.send({ ready: true })
}

/** Runs one case and says whether it went as it should. */
/** One case, and whatever happens in it, its page and its server are closed: the next case uses the same port. */
async function replay(testCase, tools) {
  const after = []
  try {
    return await replayCase(testCase, tools, after)
  } finally {
    for (const close of after.reverse()) await close()
  }
}

async function replayCase({ flow, name, steps, fails, noReader, silentReader, late, logsFail, screen = 'first-run', needs = needsOf(flow), server, modes = {}, seconds = 100, says, asks = flow, bottom = 84, ...phone }, { browser, port, plain, site }, after) {
  const own = served(flow)
  const standIn = own && server !== 'off' ? createStandIn({ log: () => {} }) : null
  if (standIn) {
    breakServer(standIn, server)
    after.push(() => new Promise((done) => {
      standIn.server.close(done)
      standIn.server.closeAllConnections()
    }))
    await standIn.listen(port)
  }
  // Built before the page asks for it: a build that fails has to fail the case, not look like the break it puts in.
  const files = own ? '' : plain()
  const context = await browser.newContext({ viewport: { width: 375, height: 667 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, colorScheme: 'light' })
  after.push(() => context.close())
  const page = await context.newPage()
  page.setDefaultTimeout(30_000)
  await (await context.newCDPSession(page)).send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 20, bottom } })
  if (!own) await context.route('**/*', async (route) => {
    const { pathname, host } = new URL(route.request().url())
    if (host !== 'localhost' || (noReader && pathname.startsWith('/ocr/'))) return route.abort()
    try {
      if (late && pathname.includes(late)) await new Promise((done) => setTimeout(done, 5500))
      let body = readFileSync(join(files, pathname === '/' ? 'index.html' : pathname))
      if (silentReader && pathname.includes('ScanHub')) body = body.toString().replace('Reading menu…', 'Working…')
      await route.fulfill({ body, contentType: TYPES[extname(pathname)] ?? (pathname === '/' ? 'text/html' : 'application/octet-stream') })
    } catch {
      await route.fulfill({ status: 404 })
    }
  })
  await page.addInitScript(pretendPhone, { screen, ...phone })
  await page.goto(own ? `http://localhost:${(await site(phone.store)).address().port}/` : 'http://localhost/')
  const log = async () => ((await page.evaluate(() => window.phoneFiles['screenshot-log.txt'])) ?? '').trim().split('\n')
  const has = (lines, check) => lines.some((line) => /^DECANTI_[A-Z]+ PASS /.test(line) && line.split(' ')[2] === `check=${check}`)
  let stopped = ''
  const start = await page.waitForFunction((opened) => window.phoneFiles['screenshot-log.txt']?.includes(opened), `opened=${screen}`, { timeout: phone.seeded || phone.css ? 10_000 : 20_000 }).catch(() => null)
  if (!start) stopped = `the screen '${screen}' never opened`
  else {
    await page.waitForTimeout(1500)
    if (!fails && !says) await page.screenshot({ path: join(out, `${flow}-start.png`) })
    const mode = async (set) => {
      const answer = await fetch(`http://127.0.0.1:${port}/stand-in/mode?set=${modes[set] ?? set}`)
      if (!answer.ok) throw new Error((await answer.text()).trim())
    }
    await steps(page, mode, seconds).catch((error) => (stopped = error.message.split('\n')[0]))
  }
  // Nothing is measured before the launch screen has gone.
  if (own) await page.locator('.app-launch-overlay').waitFor({ state: 'detached' }).catch(() => {})
  await page.waitForTimeout(2000)
  if (!fails && !says) await page.screenshot({ path: join(out, `${flow}-end.png`) })
  // As scripts/sim-screenshots.sh does, each needed line has up to 10 s to come: the app logs some of them late.
  // After one that never comes, the rest have had those 10 s too, so a broken case doesn't wait again for each.
  for (const check of needs) {
    const until = Date.now() + 10_000
    while (!has(await log(), check) && Date.now() < until) await page.waitForTimeout(100)
    if (!has(await log(), check)) break
  }
  const lines = await log()
  // As scripts/sim-screenshots.sh decides it.
  const missing = needs.filter((check) => !has(lines, check))
  const failed = lines.filter((line) => /^DECANTI_(LAYOUT|NATIVE|DATA) FAIL /.test(line))
  const heard = standIn ? await (await fetch(`http://127.0.0.1:${port}/stand-in/check?name=${asks}&wait=${says || fails ? 0 : 10}`)).text() : own ? 'the server never ran' : ''
  const refused = own && !heard.startsWith(`DECANTI_SERVER_CHECK PASS name=${asks} `)
  // As scripts/sim-share.sh's `no_copies`, once the flow is over.
  if (phone.share) stopped ||= await page.evaluate(() => Object.keys(window.phoneFiles).filter((path) => path.includes('Inbox/')).map((path) => `the app kept ${path}`).join(', '))
  const verdict = missing.length || failed.length || stopped || refused ? 'FAIL' : 'PASS'
  const right = says && !(refused && says.test(heard)) ? false : says && !fails ? verdict === 'FAIL' : fails ? verdict === 'FAIL' && ((!logsFail && missing.includes(fails)) || failed.some((line) => new RegExp(`check=${fails.replace(/[+$|/]/g, '\\$&')}[ :]`).test(line))) : verdict === 'PASS'
  console.log(`FIRST_RUN_REPLAY ${right ? 'PASS' : 'FAIL'} ${flow}, ${name}: the flow would ${verdict}${missing.length ? `; missing ${missing.join(' ')}` : ''}${failed.length ? `; ${failed.join('; ')}` : ''}${stopped ? `; ${stopped}` : ''}${refused ? `; ${heard.trim()}` : ''}`)
  if ((!fails && !says) || !right) console.log([...lines, ...(own ? [heard.trim(), ...standIn?.record.asked.map(({ method, path }) => `  ${method} ${path}`) ?? [], ...standIn?.record.lost.map(({ mode, what, permission }) => `  ${what} (${mode}${permission ? ', asking permission' : ''})`) ?? []] : [])].map((line) => `    ${line}`).join('\n'))
  return right
}

/** Ports nothing listens on, below the range the system hands out by itself, so nothing takes one between two cases. */
async function freePorts(count) {
  const ports = new Set()
  while (ports.size < count) {
    const port = 20_000 + Math.floor(Math.random() * 12_000)
    const probe = createServer()
    const free = await new Promise((done) => probe.once('error', () => done(false)).listen(port, '127.0.0.1', () => done(true)))
    if (free) await new Promise((done) => probe.close(done))
    if (free) ports.add(port)
  }
  return [...ports]
}

async function main() {
  const queue = CASES.flatMap(({ flow }, at) => (!args.flow || flow === args.flow ? [at] : []))
  if (queue.length === 0) throw new Error(`There is no flow '${args.flow}'.`)
  // Twice the processors, up to 8: a case mostly waits on the app's own timers.
  const jobs = args.jobs === undefined ? 2 * Math.min(4, availableParallelism()) : Number(args.jobs)
  if (!Number.isInteger(jobs) || jobs < 1) throw new Error('--jobs needs a whole number, 1 or more.')
  const total = queue.length
  let passed = 0
  await Promise.all((await freePorts(Math.min(jobs, total))).map((port) => new Promise((done) => {
    let current = null
    const child = fork(fileURLToPath(import.meta.url), ['--worker', String(port), '--out', out])
    const next = () => {
      current = queue.shift() ?? null
      if (current === null) child.disconnect()
      else child.send(current)
    }
    child.on('message', ({ right }) => {
      if (right) passed++
      next()
    })
    child.on('exit', (code, signal) => {
      if (current !== null) console.log(`FIRST_RUN_REPLAY FAIL ${CASES[current].flow}, ${CASES[current].name}: its process ended early (${signal ?? `exit code ${code}`})`)
      done()
    })
  })))
  for (const at of queue) console.log(`FIRST_RUN_REPLAY FAIL ${CASES[at].flow}, ${CASES[at].name}: never ran, every process had ended`)
  // Counted against every case asked for, so one that never ran fails the run too.
  console.log(`FIRST_RUN_REPLAY ${passed} of ${total} as they should be`)
  console.log(`Pictures: ${out}`)
  process.exitCode = passed === total ? 0 : 1
}

if (args.worker) await work(Number(args.worker))
else await main()
