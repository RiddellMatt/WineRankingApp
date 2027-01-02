/**
 * The shared render harness: the real app bundle in Chromium, with Supabase
 * answered on this machine. Usage and known differences from a phone:
 * docs/RENDER_HARNESS.md.
 */
import { execFileSync, execSync } from 'node:child_process'
import { mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { extname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { APP_SCHEME } from '../../src/brand.ts'
import { MAX_ROOT_PX, MIN_ROOT_PX } from '../../src/lib/dynamicType.ts'
import { BACKEND, createBackend, ACCOUNTS, NOW, USER_ID } from './backend.mjs'

const ROOT = fileURLToPath(new URL('../..', import.meta.url))
/** Nothing listens here: every request to it is answered from the build in memory. */
const APP = 'http://localhost'
const THEMES = { red: 'classic', white: 'light' }
const SIZES = ['375x667', '430x932']
/** Store screenshot sizes in CSS px (scripts/store/shots.mjs). Not design check sizes. */
const STORE_SIZES = ['440x956', '402x874', '432x768']
/** The tab bar and home indicator on a Face ID iPhone. */
export const TAB_BAR_PX = 83
/** The smallest and largest text size the app lets a phone ask for, in percent. */
const TEXT_MIN = (MIN_ROOT_PX / 16) * 100
const TEXT_MAX = (MAX_ROOT_PX / 16) * 100
/** Where the app keeps the session in a browser. */
const SESSION_KEY = `sb-${new URL(BACKEND).hostname.split('.')[0]}-auth-token`
/** And where it keeps it on a phone: Capacitor Preferences, whose browser version is localStorage. */
const PHONE_SESSION_KEY = `CapacitorStorage.decanti.auth.${SESSION_KEY}`
const MOBILE_AUTH_REDIRECT = `${APP_SCHEME}://login-callback`
/** What each page was opened as. */
const opened = new WeakMap()
const TYPES = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.wasm': 'application/wasm', '.json': 'application/json',
}

/** Requests nothing answered. Any one of them fails the run, whatever the script itself decides. */
const unanswered = []
/** What nothing answered so far, for a script that must stop before it writes anything. */
export const unansweredRequests = () => [...unanswered]
/** Requests for an account's data without a good token of its own: never allowed (#452). */
const strays = []
process.on('exit', () => {
  if (strays.length) {
    console.error(`HARNESS FAIL: ${strays.length} request(s) to account data without a good token:\n  ${[...new Set(strays)].join('\n  ')}`)
    process.exitCode = process.exitCode || 1
  }
  if (unanswered.length === 0) return
  console.error(`HARNESS FAIL: ${unanswered.length} unmocked request(s):\n  ${[...new Set(unanswered)].join('\n  ')}`)
  process.exitCode = process.exitCode || 1
})
function noteUnanswered(what) {
  unanswered.push(what)
  console.error(`HARNESS unmocked request: ${what} (answer it with the routes option, or in scripts/harness/backend.mjs)`)
}

/** Whether this asks for an account's data: its tables, photos, functions or profile. */
export const isAccountData = (url) => url.startsWith(BACKEND) && /^\/((rest|storage|functions)\/v1\/|auth\/v1\/user(\/|$))/.test(new URL(url).pathname)
/** Why a request to account data may not be sent, or null: it has the public key, or a token that ran out. */
function whyStray(request, now) {
  const token = /^bearer (.+)$/i.exec(request.headers().authorization ?? '')?.[1]
  try {
    const { exp, sub } = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString())
    if (!sub) return 'public key'
    return exp * 1000 <= now ? 'expired token' : null
  } catch {
    // The harness's public key isn't a real token.
    return 'public key'
  }
}

const bundles = new Map()
/** Builds the app fresh once per process, so a run never shows old code, and keeps it in memory. */
function loadBundle({ store, phone, nativeTabs, events }) {
  const kind = `${store ? 'store' : ''} ${phone ? 'phone' : ''} ${nativeTabs ? 'tabs' : ''} ${events ? 'events' : ''}`
  if (bundles.has(kind)) return bundles.get(kind)
  // A folder per process: QA and the UX tester can run at the same time.
  const out = join(ROOT, 'dist-harness', String(process.pid))
  mkdirSync(out, { recursive: true })
  try {
    execFileSync(process.execPath, [join(ROOT, 'node_modules/vite/bin/vite.js'), 'build', '--mode', 'harness', '--outDir', out, '--emptyOutDir', '--logLevel', 'error'], { cwd: ROOT, env: { ...process.env, HARNESS_STORE: store ? '1' : '', HARNESS_PHONE: phone ? '1' : '', HARNESS_TAB_BAR: nativeTabs ? '1' : '', HARNESS_EVENTS: events ? '1' : '' }, stdio: ['ignore', 'ignore', 'inherit'] })
    const files = readdirSync(out, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile())
    bundles.set(kind, new Map(files.map((entry) => {
      const path = join(entry.parentPath, entry.name)
      return [`/${relative(out, path)}`, readFileSync(path)]
    })))
  } finally {
    rmSync(out, { recursive: true, force: true })
  }
  return bundles.get(kind)
}

/** Playwright, from this project or installed globally. */
export function loadPlaywright() {
  const require = createRequire(import.meta.url)
  try {
    return require('playwright')
  } catch {
    return require(join(execSync('npm root -g').toString().trim(), 'playwright'))
  }
}

let browser = null
let openPages = 0
async function launch() {
  // Second line of defence for "nothing leaves the machine": no proxy, no DNS.
  browser ??= loadPlaywright().chromium.launch({ args: ['--no-proxy-server', '--host-resolver-rules=MAP * ~NOTFOUND'] })
  return browser
}
/** The browser closes a moment after the last page does, so scripts just end. */
function releaseBrowser() {
  setTimeout(() => {
    if (openPages > 0 || !browser) return
    const closing = browser
    browser = null
    void closing.then((b) => b.close())
  }, 500)
}

/** Runs before the app's own code on every load. */
function prepare({ now, startedAt, storage, phone, build, privacyOptions, ads, appleSheet }) {
  if (phone) window.harnessPhone = { platform: phone, build, opened: [], browserOpen: false, privacyOptions, privacyForms: 0, ads, adCalls: [], appleSheets: appleSheet ? [] : null }
  // Only once: a relaunch finds what the app left, such as nothing after a sign-out.
  if (sessionStorage.getItem('harness.load') === null) {
    for (const [key, value] of Object.entries(storage)) if (localStorage.getItem(key) === null) localStorage.setItem(key, value)
  }

  // The clock starts at the same moment every run, then ticks.
  const RealDate = Date
  const time = () => now + (RealDate.now() - startedAt)
  window.Date = new Proxy(RealDate, {
    construct: (target, args, self) => Reflect.construct(target, args.length ? args : [time()], self),
    apply: () => new RealDate(time()).toString(),
    get: (target, key) => (key === 'now' ? time : Reflect.get(target, key)),
  })

  // The same "random" values and ids every run; a reload moves on to new ones.
  const load = Number(sessionStorage.getItem('harness.load') ?? 0) + 1
  sessionStorage.setItem('harness.load', String(load))
  let seed = load * 7919
  Math.random = () => {
    seed = (seed * 16807) % 2147483647
    return seed / 2147483647
  }
  let ids = 0
  Object.defineProperty(crypto, 'randomUUID', {
    value: () => `9999${String(load).padStart(4, '0')}-0000-4000-8000-${String(++ids).padStart(12, '0')}`,
  })

  // Copying works without touching the machine's clipboard.
  Object.defineProperty(navigator, 'clipboard', { value: { writeText: async () => {} } })
  // showToast sets the flag: a toast then stays until dismissed (TOAST_MS in FeedbackHost.tsx).
  const realTimeout = window.setTimeout.bind(window)
  window.setTimeout = (run, ms, ...args) => realTimeout(run, window.harnessHoldToasts && ms === 4500 ? 2 ** 31 - 1 : ms, ...args)
}

/** Draws the iOS tab bar over the page, the way the native one sits above the web view. Its tabs work. */
function drawTabBar(height) {
  const bar = document.createElement('nav')
  bar.id = 'harness-tab-bar'
  bar.setAttribute('aria-label', 'Tab bar')
  bar.style.cssText = `position:fixed;left:0;right:0;bottom:0;height:${height}px;z-index:2147483647;display:none;box-sizing:border-box;padding:7px 4px 34px;font:500 10px/12px system-ui;color:var(--text);background:var(--surface);border-top:1px solid color-mix(in srgb, var(--text) 25%, transparent)`
  document.body.append(bar)
  let drawn = ''
  const sync = () => {
    // The app's own dock, hidden by the native-ios-tab-bar class, knows the tabs and the selected one.
    // With `nativeTabs` there is no dock: the stand-in bar knows them (tabBar.ts).
    const native = window.harnessNativeTabs
    const tabs = native
      ? native.tabs.filter(() => native.shown).map(({ id, label }) => ({ label, current: id === native.selected, tap: () => native.tap(id) }))
      : [...document.querySelectorAll('.tabs-dock button')].map((tab) => ({ label: tab.querySelector('.tab-dock-label').textContent, current: tab.ariaCurrent === 'page', tap: () => tab.click() }))
    bar.style.display = tabs.length ? 'flex' : 'none'
    const next = JSON.stringify(tabs.map(({ label, current }) => [label, current]))
    if (next === drawn) return
    drawn = next
    bar.replaceChildren(...tabs.map((tab) => {
      const button = document.createElement('button')
      button.type = 'button'
      button.style.cssText = `flex:1;border:0;padding:24px 0 0;background:none;font:inherit;color:${tab.current ? 'var(--accent)' : 'inherit'}`
      if (tab.current) button.setAttribute('aria-current', 'page')
      button.textContent = tab.label
      button.onclick = tab.tap
      return button
    }))
  }
  new MutationObserver(sync).observe(document.getElementById('root'), { childList: true, subtree: true, attributes: true, attributeFilter: ['aria-current'] })
  if (window.harnessNativeTabs) window.harnessNativeTabs.redraw = sync
  sync()
}

/** Throws unless the page is really painted in this theme. */
export async function assertTheme(page, theme) {
  const shown = await page.evaluate(() => document.documentElement.dataset.theme)
  if (shown !== THEMES[theme]) throw new Error(`Harness: data-theme is "${shown}", wanted "${THEMES[theme]}" (${theme})`)
}

/** A bad option, marked with its name so shot.mjs can name the flag. */
function badOption(option, rule, value) {
  return Object.assign(new Error(`Harness: ${option} must be ${rule}, not "${value}"`), { option })
}

function choose(name, value, allowed) {
  if (!allowed.includes(value)) throw badOption(name, `one of ${allowed.filter(Boolean).join(', ')}`, value)
  return value
}

/**
 * Opens the app on the cellar (signed out: the welcome screen) and returns its
 * Playwright page, once the data is on screen. Close it with `page.close()`.
 *
 * - `account`: 'guest', 'free' (at every free limit), 'pro' or 'signed-out'
 * - `theme`: 'red' or 'white'
 * - `size`: '375x667' or '430x932'; the store screenshots use their own (STORE_SIZES)
 * - `pixelRatio`: screenshot pixels per CSS px
 * - `textScale`: percent, within the app's range (87.5 to 150)
 * - `textBeyondPhone`: allows other sizes (50 to 300), for stress tests only
 * - `offline`: a cold start without signal, after one launch with it.
 *   `page.context().setOffline(false)` brings the connection back.
 * - `tabBar`: 'ios' draws the native tab bar and sets its inset; 'ios-empty' lays the app
 *   out the same way but draws nothing there, for pictures that must show only the app
 * - `nativeTabs`: with `tabBar: 'ios'`, the app treats that bar as the phone's own (tabBar.ts):
 *   it highlights the tapped tab itself, and the app has to put it back
 * - `routes`: answers for single requests (see createBackend)
 * - `emailAccount`: a second person with that account's wines, opened by signing in with email
 * - `aiScan`: the account's answer about scan photos going to Google: 'allowed', 'off' or
 *   'unset', which asks before the first AI scan (#616)
 * - `events`: analytics is on, into `window.harnessEvents`, and nothing is sent (posthog.ts)
 * - `store`: a stand-in app store whose link to the account fails (store.ts)
 * - `phone`: 'ios' or 'android' makes the app think it runs there, with a stand-in
 *   sign-in browser (phone.ts); see `openedInBrowser`, `closeBrowser` and `finishSignIn`
 * - `build`: that phone's installed build number, as text; null when it can't be read
 * - `privacyOptions`: what Google's SDK on that phone says about the ad privacy choices:
 *   'NOT_REQUIRED', 'REQUIRED' or 'UNKNOWN'
 * - `ads`: that phone runs ads, as a fresh install in the 'eea' or somewhere 'other'.
 *   `window.harnessPhone.adCalls` lists the consent forms, tracking prompts and banners asked for
 * - `appleLogin`, `googleLogin`: the account signs in with Apple, or with Google
 * - `appleSheet`: that phone has Apple's own sheet. `window.harnessPhone.appleSheets` lists what
 *   each was asked for, and `endAppleSheet(answer)` ends the one that is up; no answer closes it
 */
export async function openApp({ account = 'free', theme = 'red', size = '375x667', pixelRatio = 2, textScale = 100, textBeyondPhone = false, offline = false, tabBar = null, nativeTabs = false, routes = {}, emailAccount = null, aiScan = 'allowed', store = false, phone = null, build = '100', privacyOptions = 'NOT_REQUIRED', ads = null, appleLogin = false, googleLogin = false, appleSheet = false, events = false } = {}) {
  choose('account', account, Object.keys(ACCOUNTS))
  choose('theme', theme, Object.keys(THEMES))
  choose('size', size, STORE_SIZES.includes(size) ? STORE_SIZES : SIZES)
  choose('tabBar', tabBar, [null, 'ios', 'ios-empty'])
  choose('phone', phone, [null, 'ios', 'android'])
  choose('aiScan', aiScan, ['allowed', 'off', 'unset'])
  if (nativeTabs && tabBar !== 'ios') throw badOption('tabBar', "'ios' with nativeTabs", tabBar)
  choose('privacyOptions', privacyOptions, ['NOT_REQUIRED', 'REQUIRED', 'UNKNOWN'])
  choose('ads', ads, [null, 'eea', 'other'])
  if (appleSheet && !phone) throw badOption('phone', "'ios' with appleSheet", phone)
  if (ads && !phone) throw badOption('phone', "'ios' or 'android' with ads", phone)
  const [smallest, largest] = textBeyondPhone ? [50, 300] : [TEXT_MIN, TEXT_MAX]
  if (!(textScale >= smallest && textScale <= largest)) throw badOption('textScale', `from ${smallest} to ${largest} percent, the app's range`, textScale)
  const files = loadBundle({ store, phone, nativeTabs, events })
  const backend = createBackend({ account, routes, emailAccount, appleLogin, googleLogin, aiScan })
  const [width, height] = size.split('x').map(Number)

  openPages++
  let context
  try {
    context = await (await launch()).newContext({
      viewport: { width, height }, deviceScaleFactor: pixelRatio, isMobile: true, hasTouch: true, reducedMotion: 'reduce',
      locale: 'en-US', timezoneId: 'America/New_York', serviceWorkers: 'block',
    })
  } catch (error) {
    openPages--
    releaseBrowser()
    throw error
  }
  context.once('close', () => {
    openPages--
    releaseBrowser()
  })

  // Playwright's own setOffline, with the fake backend following it.
  let isOffline = false
  const setOffline = context.setOffline.bind(context)
  context.setOffline = async (value) => {
    isOffline = value
    await setOffline(value)
  }

  const html = files.get('/index.html').toString()
    .replace('class="native-app"', `class="native-app${tabBar ? ' native-ios-tab-bar' : ''}" style="${textScale === 100 ? '' : `font-size:${(16 * textScale) / 100}px;`}${tabBar ? `--safe-bottom:${TAB_BAR_PX}px;` : ''}"`)
    .replace('<body>', '<body class="native-app">')

  const signedOut = account === 'signed-out'
  const startedAt = Date.now()
  let pending = 0
  let lastRequest = Date.now()
  async function respond(route) {
    const request = route.request()
    const url = new URL(request.url())
    if (url.origin === APP) {
      const path = decodeURIComponent(url.pathname)
      if (path === '/' || path === '/index.html') return route.fulfill({ contentType: 'text/html', body: html })
      const body = files.get(path)
      return body ? route.fulfill({ contentType: TYPES[extname(path)] ?? 'application/octet-stream', body }) : route.fulfill({ status: 404, body: '' })
    }
    // Asked even without a connection: the app shouldn't have tried.
    if (request.method() !== 'OPTIONS' && isAccountData(request.url())) {
      const why = whyStray(request, NOW + Date.now() - startedAt)
      if (why) {
        strays.push(`${request.method()} ${url.pathname} (${why})`)
        console.error(`HARNESS request to account data with ${why}: ${request.method()} ${url.pathname}`)
      }
    }
    if (isOffline) return route.abort('internetdisconnected')
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'access-control-expose-headers': '*' }
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { ...cors, 'access-control-allow-headers': request.headers()['access-control-request-headers'] ?? '*' } })
    let body = request.postData()
    try {
      body = JSON.parse(body)
    } catch {
      // Not JSON, such as a photo upload.
    }
    const answer = await backend.handle({ method: request.method(), url: request.url(), headers: request.headers(), body })
    if (answer === undefined) noteUnanswered(`${request.method()} ${request.url()}`)
    if (!answer) return route.abort('failed')
    const raw = typeof answer.body === 'string' || Buffer.isBuffer(answer.body)
    return route.fulfill({ status: answer.status ?? 200, headers: { 'content-type': 'application/json', ...cors, ...answer.headers }, body: raw ? answer.body : JSON.stringify(answer.body ?? null) })
  }
  await context.route('**/*', async (route) => {
    pending++
    try {
      await respond(route)
    } catch (error) {
      // A page that closes mid-request is fine; anything else is a harness bug.
      if (!/closed/i.test(error.message)) {
        noteUnanswered(`${route.request().method()} ${route.request().url()} (${error.message.split('\n')[0]})`)
        await route.abort('failed').catch(() => {})
      }
    } finally {
      pending--
      lastRequest = Date.now()
    }
  })
  await context.routeWebSocket(/.*/, (socket) => {
    if (!socket.url().startsWith(BACKEND.replace('https', 'wss'))) {
      noteUnanswered(`WebSocket ${socket.url()}`)
      return socket.close()
    }
    if (isOffline) return socket.close()
    // Supabase Realtime: accept every join and heartbeat, and never send an event.
    socket.onMessage((message) => {
      const data = JSON.parse(message)
      const list = Array.isArray(data)
      const [joinRef, ref, topic, event, payload] = list ? data : [data.join_ref, data.ref, data.topic, data.event, data.payload]
      if (event !== 'phx_join' && event !== 'heartbeat' && event !== 'phx_leave') return
      const changes = (payload?.config?.postgres_changes ?? []).map((change, i) => ({ id: i + 1, ...change }))
      const answer = { status: 'ok', response: event === 'phx_join' ? { postgres_changes: changes } : {} }
      socket.send(JSON.stringify(list ? [joinRef, ref, topic, 'phx_reply', answer] : { join_ref: joinRef, ref, topic, event: 'phx_reply', payload: answer }))
    })
  })
  await context.addInitScript(prepare, {
    now: NOW,
    startedAt,
    phone,
    build,
    privacyOptions,
    ads,
    appleSheet,
    storage: {
      ...(signedOut ? {} : { [phone ? PHONE_SESSION_KEY : SESSION_KEY]: JSON.stringify(backend.session()) }),
      'decanti.theme': THEMES[theme],
      // The taste quiz card would sit above every cellar.
      [`decanti.taste-quiz-skipped.v1.${USER_ID}`]: '1',
    },
  })

  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  opened.set(page, { account, errors })
  page.once('close', () => void context.close().catch(() => {}))
  /** Waits until the cellar or welcome screen has loaded (offline: given up) and requests have stopped. */
  const settle = async () => {
    await page.locator(signedOut ? '.auth-welcome' : nativeTabs ? '.content' : '.tabs-dock').waitFor({ state: 'attached' })
    const loading = page.getByRole('status').filter({ hasText: 'Loading your cellar' })
    const deadline = Date.now() + 30_000
    do {
      if (Date.now() > deadline) throw new Error('Harness: the cellar was still loading after 30 seconds')
      await page.waitForTimeout(100)
    } while (pending > 0 || Date.now() - lastRequest < 500 || (await loading.count()) > 0)
    // On a phone the launch screen covers the app for a moment.
    if (phone) await page.locator('.app-launch-overlay').waitFor({ state: 'detached' })
    await page.evaluate(() => document.fonts.ready)
  }
  try {
    await page.goto(`${APP}/`)
    await settle()
    if (offline) {
      await context.setOffline(true)
      await page.reload()
      await settle()
      // On the cellar its own line says it, and the pill stays away.
      await page.locator('.offline-banner, .cellar-load-error').first().waitFor()
    }
    if (tabBar === 'ios') {
      await page.evaluate(drawTabBar, TAB_BAR_PX)
      // Back after every reload too.
      page.on('domcontentloaded', () => void page.evaluate(drawTabBar, TAB_BAR_PX).catch(() => {}))
    }
    await assertTheme(page, theme)
    if (unanswered.length) throw new Error(`Harness: unmocked request ${unanswered[0]}`)
  } catch (error) {
    await context.close()
    throw error
  }
  return page
}

/**
 * Shows a real app toast ("Copied your top list.") by pressing the cellar's own
 * share button, and keeps it up until something dismisses it. Works under an
 * open sheet; call it on the cellar, then go to the screen you want to check.
 */
export async function showToast(page) {
  const pressed = await page.evaluate(() => {
    const button = document.querySelector('.cellar-share-top button')
    if (!button) return false
    window.harnessHoldToasts = true
    button.click()
    return true
  })
  if (!pressed) {
    throw new Error('Harness: showToast needs the cellar with at least 3 tried wines and no filter')
  }
  await page.locator('.toast').filter({ hasText: 'Copied your top list.' }).waitFor()
}

/** Uncaught errors in this page since it opened. */
export const pageErrors = (page) => [...opened.get(page).errors]

/**
 * Makes the saved session's access token one that ran out an hour ago, as after
 * a night away. It takes effect on the next load: `page.reload()`.
 */
export async function expireSession(page) {
  await page.evaluate((name) => {
    const key = Object.keys(localStorage).find((stored) => stored.endsWith(name))
    const session = JSON.parse(localStorage.getItem(key))
    const expires_at = Math.floor(Date.now() / 1000) - 3600
    const [head, claims, sig] = session.access_token.split('.')
    const old = btoa(JSON.stringify({ ...JSON.parse(atob(claims.replace(/-/g, '+').replace(/_/g, '/'))), exp: expires_at })).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
    localStorage.setItem(key, JSON.stringify({ ...session, access_token: [head, old, sig].join('.'), expires_at }))
  }, SESSION_KEY)
}

/** With `phone`: every address the app opened in the sign-in browser or handed to the phone since the page loaded, oldest first. */
export const openedInBrowser = (page) => page.evaluate(() => window.harnessPhone.opened)

/** With `phone`: the person closes the browser, and the app is told (`browserFinished`). */
export const closeBrowser = (page) => page.evaluate(() => {
  window.harnessPhone.browserOpen = false
  window.harnessPhone.fire('browserFinished')
})

let codesGiven = 0
/**
 * With `phone`: the person finishes in the browser and the redirect opens the
 * app, for the sign-in opened last. Works after `closeBrowser` too, as a late
 * redirect. `error` is what the provider's page sends back instead of a code.
 * It doesn't close the browser: the app does that itself.
 */
export async function finishSignIn(page, { error = null } = {}) {
  const last = (await openedInBrowser(page)).at(-1)
  if (!last?.includes('/authorize?')) throw new Error('Harness: finishSignIn needs a sign-in opened in the browser first')
  const { searchParams } = new URL(last)
  const answer = error
    ? { error: 'server_error', error_description: error }
    : { code: `${searchParams.has('link') ? 'link' : 'signin'}-${searchParams.get('provider')}-${++codesGiven}` }
  await page.evaluate((url) => window.harnessPhone.fire('appUrlOpen', { url }), `${MOBILE_AUTH_REDIRECT}?${new URLSearchParams(answer)}`)
}

const INBOX = 'file:///private/var/mobile/Containers/Data/Application/A1/Documents/Inbox/'
/**
 * With `phone: 'ios'`: another app shares this file to Decanti (#940). iOS puts a copy in the app's Inbox
 * and opens the app with its address. `cold`: the app was closed, so the page loads again.
 * `gone`: the copy can't be read. Returns the address.
 */
export async function shareFile(page, { name, buffer = '' }, { cold = false, gone = false } = {}) {
  const url = INBOX + encodeURIComponent(name)
  const files = gone ? {} : { [url]: Buffer.from(buffer).toString('base64') }
  if (cold) {
    await page.addInitScript(({ url, files }) => {
      if (sessionStorage.getItem('harness.shared') === url) return
      sessionStorage.setItem('harness.shared', url)
      Object.assign(window.harnessPhone, { files, launchUrl: url })
    }, { url, files })
    await page.reload()
  } else {
    await page.evaluate(({ url, files }) => {
      window.harnessPhone.files = { ...window.harnessPhone.files, ...files }
      window.harnessPhone.fire('appUrlOpen', { url })
    }, { url, files })
  }
  return url
}
/** With `phone: 'ios'`: the addresses of the shared copies still on the phone. */
export const sharedCopies = (page) => page.evaluate(() => Object.keys(window.harnessPhone.files ?? {}))

/** Opens the Pro sheet from the cellar, the way a guest or free account does. */
export async function openPaywall(page) {
  const entry = page.locator('.cellar-free-used, .limit-banner button')
  const { account } = opened.get(page) ?? {}
  // After a reload the cellar may still be drawing, longest on a busy machine.
  if (account !== 'pro' && account !== 'signed-out') await entry.first().waitFor({ timeout: 10_000 }).catch(() => {})
  if ((await entry.count()) === 0) {
    if (account === 'pro') throw new Error('Harness: the Pro sheet needs a guest or free account; Pro accounts never see it')
    if (account === 'signed-out') throw new Error('Harness: the Pro sheet needs a guest or free account; nobody is signed in')
    throw new Error('Harness: no upgrade button on this screen; call openPaywall on the cellar')
  }
  await entry.first().click()
  await page.locator('.pro-paywall').waitFor()
}

/**
 * True when any part of the element reaches under the stand-in tab bar, as the
 * page is scrolled now. Scroll it into view first if the page can scroll.
 */
export async function isUnderTabBar(locator) {
  return (await pixelsUnderTabBar(locator)) > 0.5
}

/** Throws, saying how far, when the element reaches under the tab bar. */
export async function assertClearOfTabBar(locator) {
  const under = await pixelsUnderTabBar(locator)
  if (under > 0.5) throw new Error(`Harness: ${locator} reaches ${Math.round(under)}px under the tab bar`)
}

async function pixelsUnderTabBar(locator) {
  if (!(await locator.page().locator('#harness-tab-bar').count())) throw new Error("Harness: there is no tab bar to check; open the app with tabBar: 'ios'")
  return locator.evaluate((element) => {
    const box = element.getBoundingClientRect()
    if (!box.width || !box.height) throw new Error('Harness: the element is not shown, so it cannot be checked against the tab bar')
    const bar = document.getElementById('harness-tab-bar')
    // Screens without tabs have no bar.
    return bar.getClientRects().length ? Math.max(0, box.bottom - bar.getBoundingClientRect().top) : 0
  })
}
