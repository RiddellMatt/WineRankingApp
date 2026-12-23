/**
 * `npm run harness:check`: proves each harness state in Chromium and prints a
 * line per check (docs/RENDER_HARNESS.md). Needs Playwright, so it isn't part
 * of `npm test`.
 */
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { FREE_WINE_LIMIT, FREE_WISHLIST_LIMIT, PRO_CONFIG } from '../../src/config.ts'
import { ACCOUNTS, APP_VERSION_FILE, BACKEND, createBackend, NOW, SECOND_USER_ID, USER_ID } from './backend.mjs'
import { assertClearOfTabBar, assertTheme, closeBrowser, expireSession, finishSignIn, isUnderTabBar, openApp, openedInBrowser, openPaywall, showToast } from './index.mjs'

const text = (page) => page.evaluate(() => document.body.innerText)
const segments = (page) => page.locator('.cellar-segment-btn').allInnerTexts()

/** The account's cellar as the app keeps it on the phone. */
const savedCopy = (page, userId = USER_ID) => page.evaluate((id) => localStorage.getItem(`decanti.cellar-cache.v1.${id}`), userId)

/** Both counts, and every wine in Tried and Want to try, in order. */
async function shownCellar(page) {
  const counts = await segments(page)
  const tried = await page.locator('.wine-list .wine-name').allInnerTexts()
  await page.locator('.cellar-segment-btn').nth(1).click()
  const wishlist = await page.locator('.wishlist-list .wine-name').allInnerTexts()
  await page.locator('.cellar-segment-btn').nth(0).click()
  return { counts, tried, wishlist }
}

const SETTINGS = 'GET /auth/v1/settings'
const SIGN_UP = 'POST /auth/v1/signup'
const TOKEN = 'POST /auth/v1/token'
const OFFLINE = 'You need a connection to sign in or try Decanti. Try again when you have signal.'
const SAVING = 'Saving your account needs a connection. Try again when you have signal.'
/** For a guest whose account isn't back yet, and for anyone else. */
const RECONNECTING = "Your guest wines are still here. They'll open once we reconnect, which can take a minute."
const ACCOUNT_RECONNECTING = "You're still signed in. Your cellar will open once we reconnect, which can take a minute."
const LEFT = "You've left that account. Sign in or try Decanti."
const APP_ONLY = 'Google and Apple sign-in work in the Decanti app.'
const WAYS_IN = ['Continue with Apple', 'Continue with Google', 'Try it first, no account needed']
const TAKEN = 'That login already has a Decanti account. Sign in to it instead, and we will offer to bring your wines over.'
const notice = (page) => page.locator('.auth-notice').innerText()
const tap = (page, name) => page.getByRole('button', { name }).click()
const later = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/** Taps a way in, waits for the answer and checks the words, and that nothing raw or red shows. */
async function expectNotice(page, button, words) {
  await tap(page, button)
  await page.locator('.auth-notice p').waitFor({ timeout: 12_000 })
  assert.equal(await notice(page), words)
  assert.equal(await page.locator('.auth-notice').getAttribute('role'), 'status')
  assert.equal(await page.locator('.auth-screen .form-error').count(), 0, 'no red error')
  assert.doesNotMatch(await page.locator('.auth-screen').innerText(), /supabase|failed to fetch|load failed|HTTP \d/i)
}

/** Counts requests that make or enter an account. */
function countSignIns(page) {
  const sent = []
  page.on('request', (request) => {
    const url = new URL(request.url())
    if (request.method() === 'POST' && (url.pathname === '/auth/v1/signup' || url.search.includes('grant_type=password') || url.search.includes('grant_type=id_token'))) sent.push(url.pathname)
  })
  return sent
}

const savedRefreshToken = (page) => page.evaluate(() => {
  const key = Object.keys(localStorage).find((name) => name.endsWith('-auth-token'))
  return key ? JSON.parse(localStorage.getItem(key)).refresh_token : null
})

/** Moves the page's clock on, so auth-js's minute between failed refreshes needn't be waited out. Then presses `press`, if given. */
const skipAhead = (page, ms, press = null) => page.evaluate(([ahead, button]) => {
  const Before = window.Date
  window.Date = new Proxy(Before, { get: (target, key) => (key === 'now' ? () => Before.now() + ahead : Reflect.get(target, key)) })
  if (button) document.querySelector(button).click()
}, [ms, press])

/** A guest whose token ran out overnight, relaunched without signal: the welcome screen (#452). */
async function relaunchExpired(page) {
  await expireSession(page)
  await page.context().setOffline(true)
  await page.reload()
  await page.locator('.auth-choices').waitFor()
}

/** Signs out from Settings. */
async function signOut(page) {
  await page.locator('.tabs-dock button').last().click()
  const settings = page.getByRole('button', { name: /^(Account )?[Ss]ettings/ })
  if (await settings.count()) await settings.first().click()
  await page.getByRole('button', { name: 'Sign out' }).click()
}

const GUEST_STAYS = 'Your guest wines are still here. To use another account, go to More, then Save your account.'
const ACCOUNT_STAYS = "You're still signed in. To use another account, sign out first."
const LEAVE = 'Use another account'
/** "Use another account" waits for a minute of failed renewals: moves the clock on in steps until it shows. */
async function waitToLeave(page) {
  const leave = page.getByRole('button', { name: LEAVE })
  for (let i = 0; i < 20 && !(await leave.isVisible()); i++) {
    await skipAhead(page, 30_000)
    await later(3000)
  }
  await leave.waitFor({ timeout: 1000 })
  return leave
}
/**
 * As `waitToLeave`, when renewals get no answer: the minute before one is dropped
 * passes on the page's clock too (`watchRenewals`), and each drop comes just
 * after a connection check, which is what makes it count.
 */
async function waitToLeaveUnanswered(page) {
  const leave = page.getByRole('button', { name: LEAVE })
  for (let i = 0; i < 20 && !(await leave.isVisible()); i++) {
    const checked = page.waitForResponse((response) => response.url().endsWith('/auth/v1/settings'))
    await skipAhead(page, 30_000)
    await page.evaluate(() => window.dispatchEvent(new Event('online')))
    await checked
    await later(500)
    await page.evaluate(() => window.dropOverdue())
    await later(500)
  }
  await leave.waitFor({ timeout: 1000 })
  return leave
}
/**
 * Call before the app loads. Notes each renewal sent since the server became
 * reachable and, each time "Use another account" comes into view, what had been
 * sent by then. `dropOverdue` runs the app's one-minute timers that are due.
 */
const watchRenewals = (page) => page.addInitScript((label) => {
  let reachable = false
  let renewals = []
  window.offers = []
  const send = window.fetch.bind(window)
  window.fetch = (input, init) => {
    const url = String(input?.url ?? input)
    if (url.includes('grant_type=refresh_token')) renewals.push(Date.now())
    const reply = send(input, init)
    if (url.endsWith('/auth/v1/settings')) {
      reply.then(({ ok }) => {
        if (ok && !reachable) renewals = []
        reachable = ok
      }, () => { reachable = false })
    }
    return reply
  }
  window.addEventListener('offline', () => { reachable = false })

  const drops = new Map()
  const set = window.setTimeout.bind(window)
  const clear = window.clearTimeout.bind(window)
  window.setTimeout = (run, ms, ...args) => {
    if (ms !== 60_000) return set(run, ms, ...args)
    const fire = () => {
      if (!drops.delete(id)) return
      clear(id)
      run(...args)
    }
    const id = set(fire, ms)
    drops.set(id, { due: Date.now() + ms, fire })
    return id
  }
  window.clearTimeout = (id) => {
    drops.delete(id)
    clear(id)
  }
  window.dropOverdue = () => [...drops.values()].forEach(({ due, fire }) => due <= Date.now() && fire())

  let shown = false
  new MutationObserver(() => {
    const now = [...document.querySelectorAll('button')].some((button) => button.textContent.trim() === label && button.checkVisibility({ visibilityProperty: true }))
    if (now && !shown) window.offers.push({ at: Date.now(), renewals: [...renewals] })
    shown = now
  }).observe(document, { subtree: true, childList: true, attributes: true })
}, LEAVE)
/** Every time it was offered: at least two renewals had been sent, the first a minute or more before. */
async function assertOfferedInTime(page, name) {
  const offers = await page.evaluate(() => window.offers)
  assert.ok(offers.length, `${name}: never offered`)
  for (const { at, renewals } of offers) {
    assert.ok(renewals.length >= 2, `${name}: offered after ${renewals.length} renewal(s)`)
    assert.ok(at - renewals[0] >= 60_000, `${name}: offered ${at - renewals[0]}ms after the first renewal`)
  }
}
/** Where these buttons are, and which other control, if any, a tap there would now reach. */
const spots = (page, selector) => page.evaluate((query) => [...document.querySelectorAll(query)].map((button) => {
  const { x, y, width, height } = button.getBoundingClientRect()
  return { label: button.innerText, x, y, width, height }
}), selector)
const strangersAt = (page, before) => page.evaluate((places) => places.flatMap(({ label, x, y, width, height }) => {
  const found = new Set()
  for (const across of [0.1, 0.3, 0.5, 0.7, 0.9]) for (let down = 0.05; down < 1; down += 0.1) {
    const control = document.elementFromPoint(x + width * across, y + height * down)?.closest('button, a, input')
    // The code form counts down on its button.
    if (control && control.innerText.replace(/\d+/, '') !== label.replace(/\d+/, '')) found.add(`${label} -> ${control.innerText || control.name}`)
  }
  return [...found]
}), before)
/** The email forms, by the button that sends each. */
const EMAIL_FORMS = ['Sign in', 'Create account', 'Send code']
const PASSWORD_SIGN_IN = '/auth/v1/token?grant_type=password'
const DEAD = { status: 400, body: { code: 'refresh_token_not_found', message: 'Invalid Refresh Token' } }

/** Counts every email request: sign-in, sign-up, reset and reset code. */
function countEmail(page) {
  const sent = []
  page.on('request', (request) => {
    const url = new URL(request.url())
    if (request.method() !== 'POST') return
    if (/\/auth\/v1\/(signup|recover|verify|otp)$/.test(url.pathname) || url.search.includes('grant_type=password')) sent.push(url.pathname + url.search)
  })
  return sent
}

/** Opens one of the email forms from the welcome choices and fills it in. */
async function fillEmail(page, button = 'Sign in') {
  await tap(page, 'Continue with email')
  if (button === 'Create account') {
    await tap(page, 'Need an account? Sign up')
    await page.locator('[name="displayName"]').fill('Sam Vale')
  }
  if (button === 'Send code') await tap(page, 'Forgot password?')
  await page.locator('[name="email"]').fill('second@example.com')
  if (button !== 'Send code') await page.locator('[name="password"]').fill('not-a-secret')
}
const submit = (page) => page.locator('.auth-submit').click()
const typed = (page) => page.locator('.auth-form input').evaluateAll((inputs) => inputs.map((input) => input.value))
const savedUser = (page) => page.evaluate(() => {
  const key = Object.keys(localStorage).find((name) => name.endsWith('-auth-token'))
  return key ? JSON.parse(localStorage.getItem(key)).user.id : null
})

/** Routes that answer the first person's renewals with `refuse()`, while it gives an answer. */
const renewing = (refuse) => ({
  [TOKEN]: ({ url, body }) => (url.searchParams.get('grant_type') === 'refresh_token' && body.refresh_token.startsWith('harness-1') ? refuse() : undefined),
})

/** Everything that shows a free plan (#462). */
const FREE_SIGNS = '.limit-banner, .cellar-summary-limit, .predicted-score.is-locked, .stats-teaser, .pro-paywall, [aria-label="Stats (Pro feature)"]'
const PROFILES = '/rest/v1/profiles'
const DOWN = { status: 500, body: { message: 'down' } }

/** An account whose profile the check can change, or stop answering (`down` is the answer; null drops it). */
function planServer(account) {
  const backend = createBackend({ account })
  const server = {
    down: undefined,
    reads: 0,
    set: (body) => backend.handle({ method: 'PATCH', url: `${BACKEND}${PROFILES}?id=eq.${USER_ID}`, body }),
    routes: {
      [PROFILES]: (request) => {
        if (request.method !== 'GET') return backend.handle(request)
        if (server.down !== undefined) return server.down
        server.reads++
        return backend.handle(request)
      },
    },
  }
  return server
}

/**
 * Holds back one read of the whole profile from a `planServer`: `at(n)` picks the nth from now,
 * `asked` settles when it is made and `release()` answers it with what it would
 * have said then, or with `answer`; `release(true)` with what the server says now.
 */
function holdReads(server) {
  const route = server.routes[PROFILES]
  const held = {
    left: 0,
    at(n, answer) {
      held.left = n
      held.answer = answer
      held.asked = new Promise((resolve) => (held.made = resolve))
    },
  }
  server.routes[PROFILES] = async (request) => {
    // The table is also read for single columns (scan bonus, taste quiz, progress).
    const whole = request.method === 'GET' && new URL(request.url).searchParams.get('select')?.includes('referral_code')
    if (!whole || held.left === 0 || --held.left > 0) return route(request)
    const answer = held.answer ?? structuredClone(await route(request))
    return new Promise((resolve) => {
      held.release = async (now) => resolve(now ? await route(request) : answer)
      held.made()
    })
  }
  return held
}

const savedPlan = (page) => page.evaluate(() => ({ flag: localStorage.getItem('decanti.pro.v1'), plan: JSON.parse(localStorage.getItem('decanti.pro-plan.v1')) }))
const setPlan = (page, change) => page.evaluate((next) => localStorage.setItem('decanti.pro-plan.v1', JSON.stringify({ ...JSON.parse(localStorage.getItem('decanti.pro-plan.v1')), ...next })), change)

/** Waits until this open has been counted as one that couldn't read the profile, and gives the start of the 7 days. */
async function clockStarted(page, opens = 1) {
  await page.waitForFunction((n) => JSON.parse(localStorage.getItem('decanti.pro-plan.v1'))?.unconfirmedOpens === n, opens, { timeout: 15_000 })
  return (await savedPlan(page)).plan.unconfirmedSince
}

/** From the next load on, notes every free-plan sign that is ever drawn, however briefly. */
const watchForFree = (page) => page.addInitScript((signs) => {
  window.freeSeen = []
  new MutationObserver(() => {
    for (const sign of document.querySelectorAll(signs)) window.freeSeen.push(sign.className || sign.ariaLabel)
  }).observe(document, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'aria-label'] })
}, FREE_SIGNS)
const assertNeverFree = async (page) => assert.deepEqual(await page.evaluate(() => window.freeSeen), [], 'a free-plan sign was drawn')

const OFFLINE_CELLAR = "You're offline. Showing the wines saved on this phone."
async function relaunch(page, message = OFFLINE_CELLAR) {
  await page.reload()
  await page.locator('.cellar-load-error').filter({ hasText: message }).waitFor()
}
const isPro = (page) => page.getByRole('button', { name: 'Stats', exact: true }).waitFor({ timeout: 8000 })
/** Free at its limits: the banner and the Stats lock. */
async function isFree(page) {
  await page.getByRole('button', { name: 'Stats (Pro feature)' }).waitFor({ timeout: 8000 })
  await page.locator('.limit-banner').first().waitFor()
}

/** Walks every place a free plan shows, for a Pro account with 24 tried wines that can't reach its profile. */
async function assertProEverywhere(page, savedNote) {
  await isPro(page)
  await page.locator('.cellar-segment-btn').nth(1).click()
  await page.locator('.wishlist-list .predicted-score').first().waitFor()
  await page.getByRole('button', { name: 'Mark as tried' }).first().click()
  await page.locator('.wine-form-modal').waitFor()
  assert.doesNotMatch(await page.locator('.wine-form-modal').innerText(), /free AI scan/)
  await page.locator('.wine-form-modal').getByRole('button', { name: 'Close' }).click()
  await page.locator('.wine-form-modal').waitFor({ state: 'detached' })
  // A tapped "How was it?" reminder for the first bottle to try.
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('decanti:how-was-it', { detail: '33333333-0000-4000-8000-000000000001' })))
  await page.locator('.wine-form-modal').waitFor()
  await page.locator('.wine-form-modal').getByRole('button', { name: 'Close' }).click()
  await page.locator('.wine-form-modal').waitFor({ state: 'detached' })
  await page.getByRole('button', { name: 'Stats', exact: true }).click()
  await page.locator('.insights').waitFor()
  await page.locator('.tab-fab').click()
  await page.locator('.menu-scan').waitFor()
  assert.doesNotMatch(await text(page), /free AI scan/)
  await page.getByRole('button', { name: 'Type it in' }).click()
  const form = page.locator('.wine-form-modal')
  await form.waitFor()
  assert.doesNotMatch(await form.innerText(), /free AI scan/)
  await form.getByLabel('Wine name').fill('Offline Pro Wine')
  await form.getByRole('radio', { name: 'Red', exact: true }).click()
  await form.getByRole('button', { name: 'Add to cellar' }).click()
  await page.locator('.toast').filter({ hasText: savedNote }).waitFor()
  assert.equal(await page.locator('.pro-paywall').count(), 0)
  await assertNeverFree(page)
}

/** A Pro account and, once `other` is set, a second one (B) on the same phone whose profile never loads. */
function twoAccounts() {
  const OTHER = '99999999-9999-4999-8999-999999999999'
  const server = planServer('pro')
  const backend = createBackend({ account: 'pro' })
  const sessionOfB = () => {
    const session = backend.session()
    const [head, claims, sig] = session.access_token.split('.')
    const mine = { ...JSON.parse(Buffer.from(claims, 'base64url')), sub: OTHER }
    return { ...session, access_token: [head, Buffer.from(JSON.stringify(mine)).toString('base64url'), sig].join('.'), user: { ...session.user, id: OTHER } }
  }
  const phone = {
    other: false,
    routes: {
      [TOKEN]: () => ({ status: 200, body: phone.other ? sessionOfB() : backend.session() }),
      'GET /auth/v1/user': () => ({ status: 200, body: phone.other ? sessionOfB().user : backend.session().user }),
      [PROFILES]: (request) => (phone.other ? DOWN : server.routes[PROFILES](request)),
    },
  }
  return phone
}

/** Signs in with an email, from the welcome screen. */
async function signIn(page) {
  await tap(page, 'Continue with email')
  const swap = page.getByRole('button', { name: /sign in/i })
  if (!(await page.locator('input[autocomplete="current-password"]').count())) await swap.first().click()
  await page.locator('input[type="email"]').fill('someone@example.com')
  await page.locator('input[type="password"]').fill('correct horse 9')
  await page.locator('form button[type="submit"]').click()
  await page.locator('.tabs-dock').waitFor()
}

const DAY = 86_400_000
/** A clock that ran out: 8 days since the first open that couldn't read the profile. */
const RUN_OUT = { seenAt: NOW - DAY, unconfirmedSince: NOW - 8 * DAY, unconfirmedOpens: 3 }
const comeBack = (page) => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
const goOnline = (page) => page.evaluate(() => window.dispatchEvent(new Event('online')))
/** The saved plan is Pro with no 7 days running. */
async function assertConfirmed(page, where) {
  const { flag, plan } = await savedPlan(page)
  assert.deepEqual([flag, plan?.accountId, plan?.unconfirmedSince, plan?.unconfirmedOpens], ['active', USER_ID, null, 0], where)
}
const openEditProfile = async (page) => {
  await page.locator('.tabs-dock button').last().click()
  await page.getByRole('button', { name: /Edit profile|Account/ }).first().click()
  return page.getByLabel('Display name')
}

/**
 * Holds the launch's store checks of a `store: true` page: `asked(n)` settles when
 * the nth is made, and `answer(n, paid)` answers it.
 */
async function holdStoreChecks(page) {
  const asked = []
  const calls = []
  const call = (n) => (calls[n] ??= Promise.withResolvers())
  await page.exposeFunction('harnessReconcile', () => {
    const answer = Promise.withResolvers()
    asked.push(answer)
    call(asked.length).resolve()
    return answer.promise
  })
  return { asked: (n) => call(n).promise, answer: (n, paid) => asked[n - 1].resolve(paid) }
}

/** Opens the app, runs the check on it and closes it. */
async function withApp(options, run) {
  const page = await openApp(options)
  try {
    return await run(page)
  } finally {
    await page.close()
  }
}

const gate = (page) => page.getByRole('dialog', { name: 'Time to update' })
const APP_STORE = 'https://apps.apple.com/app/id6829230183'
const PLAY_STORE = 'https://play.google.com/store/apps/details?id=com.northline.decanti'
/** The file on our site, for the stand-in phone's build 100. `answer` can change while the app runs. */
function versionFile(answer) {
  const server = { answer, asked: 0 }
  const file = (minBuild, more) => ({ ios: { minBuild, ...more }, android: { minBuild, ...more } })
  server.block = () => void (server.answer = file(101))
  server.allow = () => void (server.answer = file(100))
  server.routes = { [APP_VERSION_FILE]: async () => (server.asked++, typeof server.answer === 'function' ? server.answer() : { status: 200, headers: {}, body: server.answer }) }
  if (!answer) server.block()
  return server
}
const sessions = new WeakMap()
/** The buttons VoiceOver would find. Playwright's own roles don't leave out `inert`. */
async function readableButtons(page) {
  // Kept open: detaching puts an offline page back online.
  if (!sessions.has(page)) sessions.set(page, await page.context().newCDPSession(page))
  const { nodes } = await sessions.get(page).send('Accessibility.getFullAXTree')
  return nodes.filter((node) => !node.ignored && node.role?.value === 'button').map((node) => node.name?.value)
}
/** Checks that nothing but the update screen can be seen, tapped, focused or read out. */
async function expectOnlyGate(page, where) {
  await gate(page).waitFor({ timeout: 5000 })
  const found = await page.evaluate(() => {
    const screen = document.querySelector('.update-gate')
    const missed = []
    for (let x = 1; x < innerWidth; x += 12) for (let y = 1; y < innerHeight; y += 12) if (!screen.contains(document.elementFromPoint(x, y))) missed.push([x, y])
    const outside = [...document.body.children].filter((element) => !element.contains(screen) && !(element.inert && element.getAttribute('aria-hidden') === 'true') && element.getClientRects().length)
    const { backgroundColor, opacity } = getComputedStyle(screen)
    return { missed: missed.length, outside: outside.length, backgroundColor, opacity }
  })
  assert.deepEqual([found.missed, found.outside, found.opacity], [0, 0, '1'], where)
  assert.match(found.backgroundColor, /^rgb\(/, `${where}: solid`)
  assert.deepEqual(await readableButtons(page), ['Update Decanti'], where)
  // Whatever is pressed, the screen stays, and focus never lands on something behind it.
  for (const key of ['Escape', 'Tab', 'Enter', 'Tab', 'Shift+Tab']) {
    if (key !== 'Enter') await page.keyboard.press(key)
    assert.ok(await page.evaluate(() => document.activeElement === document.body || document.querySelector('.update-gate').contains(document.activeElement)), `${where}: ${key}`)
  }
  assert.ok(await gate(page).isVisible(), where)
}

const GOOGLE = 'Continue with Google'
const APPLE = 'Continue with Apple'
const SAVED = 'Account saved. Your cellar is safe.'
/** What the redirect says when that login already has an account; the sheet then says `TAKEN`. */
const LINKED = 'Identity is already linked to another user'
const saveSheet = (page) => page.getByRole('dialog', { name: 'Save your account' })
/** A guest's way to the sheet: More, then Save your account. */
async function openSaveSheet(page) {
  await page.locator('.tabs-dock button').last().click()
  await page.getByRole('button', { name: /^Save your account/ }).click()
  await saveSheet(page).waitFor()
  // Risen all the way.
  await saveSheet(page).locator('.auth-card').evaluate((card) => Promise.all(card.getAnimations().map((rise) => rise.finished)))
}
/** All a sign-in screen shows: its words, what is typed, and each button's place and whether it works. */
const authState = (page) => page.evaluate(() => {
  const screen = document.querySelector('.auth-screen')
  return {
    words: screen.innerText,
    typed: [...screen.querySelectorAll('input')].map((input) => input.value),
    buttons: [...screen.querySelectorAll('button')].map((button) => [button.innerText || button.ariaLabel, button.disabled, Math.round(button.getBoundingClientRect().top)]),
    messages: [...screen.querySelectorAll('.form-error, .auth-info')].map((message) => message.innerText),
  }
})
/**
 * Starts a browser sign-in with a double tap and a tap on the other provider:
 * one address opens, and no button works until the browser is closed.
 */
async function startSignIn(page, button) {
  const before = (await openedInBrowser(page)).length
  await page.evaluate(async (label) => {
    const buttons = [...document.querySelectorAll('.auth-screen .btn')]
    // At large text a title can take two lines.
    const title = (shown) => shown.innerText.replace(/\s+/g, ' ')
    const tapped = buttons.find((shown) => title(shown) === label)
    // Two taps are never one event on a phone.
    const nextTap = () => new Promise((resolve) => setTimeout(resolve))
    tapped.click()
    await nextTap()
    tapped.click()
    await nextTap()
    buttons.find((shown) => /^(Continue|Sign in) with (Apple|Google)$/.test(title(shown)))?.click()
  }, button)
  await page.waitForFunction((count) => window.harnessPhone.opened.length > count, before)
  await later(300)
  const opened = (await openedInBrowser(page)).slice(before)
  assert.equal(opened.length, 1, `${button}: opened ${opened.length}`)
  assert.match(opened[0], new RegExp(`provider=${/Apple/.test(button) ? 'apple' : 'google'}`))
  assert.equal(await page.getByRole('button', { name: 'Connecting…' }).count(), 1)
  assert.equal(await page.locator('.auth-screen .oauth:enabled').count(), 0)
  return opened[0]
}
/**
 * Closes the browser without finishing: within 2 seconds the screen is as it was before the tap,
 * with nothing said but the `messages` that were already there.
 */
async function cancelSignIn(page, before, messages = []) {
  await closeBrowser(page)
  await page.locator('.auth-screen .oauth.google:enabled').waitFor({ timeout: 2000 })
  assert.deepEqual(before.messages, messages)
  assert.deepEqual(before.buttons.filter(([, disabled]) => disabled), [])
  assert.deepEqual(await authState(page), before)
  await later(1500)
  assert.deepEqual(await authState(page), before, 'still so later')
  assert.equal(await page.locator('.toast').count(), 0)
}
/** The redirect says that login has an account: its button now reads "Sign in with …", where it was. Returns that title. */
async function refuseLogin(page, button) {
  const place = () => page.locator(`.auth-oauth .${/Apple/.test(button) ? 'apple' : 'google'}`).evaluate((shown) => shown.getBoundingClientRect().top)
  const was = await place()
  await finishSignIn(page, { error: LINKED })
  const signInTitle = button.replace('Continue', 'Sign in')
  await page.getByRole('button', { name: signInTitle, exact: true }).waitFor()
  assert.ok(Math.abs(await place() - was) <= 1, `${signInTitle}: moved from ${was} to ${await place()}`)
  assert.equal(await page.getByRole('button', { name: button }).count(), 0)
  return signInTitle
}
/** Counts codes traded for a session. */
function countExchanges(page) {
  const sent = []
  page.on('request', (request) => { if (request.method() === 'POST' && request.url().includes('grant_type=pkce')) sent.push(request.postDataJSON().auth_code) })
  return sent
}
/** From now on, notes each toast, and each time a sign-in button works while it is on screen. */
const watchSignIn = (page) => page.evaluate(() => {
  window.toastsSeen = []
  window.readySeen = 0
  const toasts = new WeakSet()
  new MutationObserver(() => {
    if (document.querySelector('.auth-screen .oauth.google:enabled')) window.readySeen++
    for (const toast of document.querySelectorAll('.toast')) {
      if (toasts.has(toast)) continue
      toasts.add(toast)
      window.toastsSeen.push(toast.innerText.split('\n')[0])
    }
  }).observe(document, { childList: true, subtree: true, attributes: true })
})
/** The guest is saved: same person and wines, no sheet, and told once. */
async function assertSaved(page, cellar, name) {
  await page.locator('.toast').filter({ hasText: SAVED }).waitFor({ timeout: 5000 })
  await saveSheet(page).waitFor({ state: 'detached' })
  await later(1500)
  assert.deepEqual([await savedUser(page), await page.evaluate(() => window.toastsSeen)], [USER_ID, [SAVED]], name)
  await page.locator('.tabs-dock button').first().click()
  assert.deepEqual(await shownCellar(page), cellar, name)
}

const checks = {
  '1 account: guest, free at its limits, pro': async () => {
    await withApp({ account: 'guest' }, async (page) => {
      assert.match(await text(page), /You're using Decanti as a guest/)
      await page.locator('.tab-fab').click()
      await page.locator('.menu-scan-note').filter({ hasText: '2 free AI scans left' }).waitFor()
    })
    await withApp({ account: 'free' }, async (page) => {
      assert.deepEqual(await segments(page), [`Tried (${FREE_WINE_LIMIT})`, `Want to try (${FREE_WISHLIST_LIMIT})`])
      await page.locator('.tab-fab').click()
      await page.locator('.menu-scan').waitFor()
      // Shown only when no free AI scans are left; otherwise the page counts them.
      assert.match(await page.locator('.menu-scan').innerText(), /Upgrade for more AI menu and shelf scans/)
      await page.getByRole('button', { name: 'Type it in' }).click()
      await page.getByRole('dialog', { name: 'Your cellar is full' }).waitFor()
    })
    await withApp({ account: 'pro' }, async (page) => {
      assert.equal(await page.getByRole('button', { name: 'Stats', exact: true }).count(), 1, 'Stats is unlocked')
      assert.equal(await page.locator('.limit-banner, .cellar-summary-limit').count(), 0)
      await page.locator('.tab-fab').click()
      await page.getByRole('button', { name: 'Type it in' }).click()
      await page.locator('.wine-form-modal').waitFor()
    })
  },
  '2 theme: red is classic, white is light, a mismatch throws': async () => {
    for (const [theme, id, other] of [['red', 'classic', 'white'], ['white', 'light', 'red']]) {
      await withApp({ theme }, async (page) => {
        assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), id)
        await assert.rejects(assertTheme(page, other), /data-theme/)
      })
    }
    await assert.rejects(openApp({ theme: 'classic' }), /theme must be one of/)
  },
  '3 size: 375x667 and 430x932': async () => {
    for (const size of ['375x667', '430x932']) {
      await withApp({ size }, async (page) => assert.equal(await page.evaluate(() => `${innerWidth}x${innerHeight}`), size))
    }
  },
  '4 text: 150 gives a 24px root': async () => {
    await withApp({ textScale: 150 }, async (page) => {
      assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).fontSize), '24px')
    })
    for (const textScale of [87, 151, 200]) await assert.rejects(openApp({ textScale }), /from 87.5 to 150 percent/)
  },
  '5 offline: cold start, navigator.onLine false, backend fails, offline UI': async () => {
    await withApp({ offline: true }, async (page) => {
      assert.equal(await page.evaluate(() => navigator.onLine), false)
      const reached = await page.evaluate(() => fetch('https://decanti-harness.supabase.co/auth/v1/settings').then(() => true, () => false))
      assert.equal(reached, false)
      assert.match(await text(page), /Showing the wines saved on this phone/)
      assert.ok(await page.locator('.offline-banner').isVisible())
    })
  },
  '6 tab bar: 83px inset, opaque 83px bar on top of the page, covered controls found': async () => {
    await withApp({ tabBar: 'ios' }, async (page) => {
      const seen = await page.evaluate(() => {
        const bar = document.getElementById('harness-tab-bar')
        const box = bar.getBoundingClientRect()
        return {
          inset: getComputedStyle(document.documentElement).getPropertyValue('--safe-bottom').trim(),
          height: box.height, bottom: innerHeight - box.bottom,
          onTop: bar.contains(document.elementFromPoint(innerWidth / 2, innerHeight - 40)),
          dock: getComputedStyle(document.querySelector('.tabs-dock')).display,
          // Opaque: a see-through color would be rgba() or end in "/ alpha)".
          solid: !/rgba|\//.test(getComputedStyle(bar).backgroundColor),
        }
      })
      assert.deepEqual(seen, { inset: '83px', height: 83, bottom: 0, onTop: true, dock: 'none', solid: true })
      await page.getByRole('navigation', { name: 'Tab bar' }).getByRole('button', { name: 'Add' }).click()
      await page.locator('.scan-hub').waitFor()
      await assertClearOfTabBar(page.getByRole('button', { name: 'Type it in' }))
      // A button pinned to the bottom edge of the screen is covered.
      await page.evaluate(() => {
        const low = document.createElement('button')
        low.id = 'harness-check-low'
        low.textContent = 'Low'
        low.style.cssText = 'position:fixed;bottom:0;left:0'
        document.body.append(low)
      })
      assert.equal(await isUnderTabBar(page.locator('#harness-check-low')), true)
      await assert.rejects(assertClearOfTabBar(page.locator('#harness-check-low')), /under the tab bar/)
    })
  },
  '7 toast: a real app toast, held until dismissed': async () => {
    await withApp({}, async (page) => {
      await showToast(page)
      // The app hides a toast after 4.5s; the harness holds it so a slow check still sees it.
      await page.waitForTimeout(5000)
      assert.ok(await page.locator('.toast-info').isVisible())
      await page.locator('.toast-dismiss').click()
      await page.locator('.toast').waitFor({ state: 'detached' })
    })
  },
  '8 paywall: plans, prices, button, terms and Restore; Buy and Restore show an error, or ask a guest to save the account': async () => {
    for (const button of ['Save your account to continue', 'Restore purchases']) {
      await withApp({ account: 'guest' }, async (page) => {
        await openPaywall(page)
        await page.locator('.pro-paywall').getByRole('button', { name: button }).click()
        await page.getByRole('heading', { name: 'Save your account' }).waitFor()
        assert.equal(await page.evaluate(() => localStorage.getItem('decanti.pro.v1')), null, 'still not Pro')
      })
    }
    await withApp({ account: 'pro' }, async (page) => assert.rejects(openPaywall(page), /Pro accounts never see it/))
    // Offline the cellar still shows its wines, so the way to the sheet is there too (#429).
    await withApp({ account: 'free', offline: true }, openPaywall)
    await withApp({ account: 'free', tabBar: 'ios' }, async (page) => {
      await openPaywall(page)
      const sheet = page.locator('.pro-paywall')
      const shown = await sheet.innerText()
      for (const part of ['Yearly', 'Monthly', PRO_CONFIG.annualPriceLabel, PRO_CONFIG.monthlyPriceLabel, 'auto-renews until you cancel']) assert.ok(shown.includes(part), part)
      assert.doesNotMatch(shown, /unavailable/)
      await assertClearOfTabBar(sheet.getByRole('button', { name: 'Continue with yearly' }))
      await assertClearOfTabBar(sheet.getByRole('button', { name: 'Restore purchases' }))
      await sheet.getByRole('button', { name: 'Continue with yearly' }).click()
      assert.equal(await sheet.locator('.form-error').innerText(), 'Purchases are unavailable in this build.')
      await sheet.getByRole('button', { name: 'Restore purchases' }).click()
      await sheet.locator('.form-error').filter({ hasText: 'not configured' }).waitFor()
      assert.equal(await page.evaluate(() => localStorage.getItem('decanti.pro.v1')), null, 'still not Pro')
    })
  },
  '9 repeatable: the same flags give the same page text': async () => {
    for (const account of ['guest', 'free', 'pro']) {
      const first = await withApp({ account }, text)
      assert.equal(await withApp({ account }, text), first)
    }
  },
  '10 way in, offline launch: a message only after a tap, it clears by itself, then one tap makes one guest (#428)': () => Promise.all([
    withApp({ account: 'signed-out', offline: true }, async (page) => {
      const sent = countSignIns(page)
      assert.equal(await notice(page), '')
      assert.equal(await page.locator('.auth-config-error').count(), 0)
      for (const button of WAYS_IN) await expectNotice(page, button, OFFLINE)
      assert.ok(await page.locator('.offline-banner').isVisible())
      await page.context().setOffline(false)
      const start = Date.now()
      await page.locator('.auth-notice p').waitFor({ state: 'detached', timeout: 6000 })
      assert.ok(Date.now() - start < 6000)
      await later(1500)
      assert.deepEqual(sent, [], 'reconnecting alone signs nobody in')
      assert.ok(await page.locator('.auth-choices').isVisible())
      for (const button of WAYS_IN.slice(0, 2)) {
        await tap(page, button)
        await page.locator('.form-error').filter({ hasText: APP_ONLY }).waitFor()
      }
      await tap(page, WAYS_IN[2])
      await page.locator('.tabs-dock').waitFor()
      assert.deepEqual(sent, ['/auth/v1/signup'])
      assert.match(await text(page), /Tried \(0\)/)
    }),
    // Offline after launch; then a tap straight after reconnecting, before the message has cleared.
    withApp({ account: 'signed-out' }, async (page) => {
      const sent = countSignIns(page)
      await page.context().setOffline(true)
      await later(300)
      assert.equal(await notice(page), '')
      await expectNotice(page, WAYS_IN[2], OFFLINE)
      await page.evaluate(() => { window.addEventListener('online', (event) => event.stopImmediatePropagation(), true) })
      await page.context().setOffline(false)
      await tap(page, WAYS_IN[2])
      await page.locator('.tabs-dock').waitFor()
      assert.deepEqual(sent, ['/auth/v1/signup'])
    }),
  ]),
  '11 way in, online but unreachable: dropped, 5xx, 429 and an answer slower than 8s all give the message (#428)': async () => {
    const answers = { dropped: () => null, 503: () => ({ status: 503, body: {} }), 429: () => ({ status: 429, body: {} }), slow: () => later(20_000).then(() => null) }
    await Promise.all(Object.values(answers).map(async (answer) => {
      let up = true
      await withApp({ account: 'signed-out', routes: { [SETTINGS]: () => (up ? { status: 200, body: {} } : answer()) } }, async (page) => {
        const sent = countSignIns(page)
        up = false
        await expectNotice(page, WAYS_IN[2], OFFLINE)
        assert.equal(await page.evaluate(() => navigator.onLine), true)
        assert.deepEqual(sent, [])
        // Changing to email clears it; the server coming back clears it without an online event.
        await tap(page, 'Continue with email')
        assert.equal(await notice(page), '')
        await expectNotice(page, WAYS_IN[0], OFFLINE)
        up = true
        await page.locator('.auth-notice p').waitFor({ state: 'detached', timeout: 6000 })
        assert.deepEqual(sent, [])
      })
    }))
  },
  '12 way in, repeated taps: "Connecting…", everything disabled, one sign-up (#428)': async () => {
    const { session } = createBackend({ account: 'signed-out' })
    await withApp({ account: 'signed-out', routes: { [SIGN_UP]: () => later(1500).then(() => ({ status: 200, body: session() })) } }, async (page) => {
      const sent = countSignIns(page)
      await page.evaluate(() => { for (let i = 0; i < 10; i++) document.querySelector('.auth-guest').click() })
      await later(700)
      assert.deepEqual(sent, ['/auth/v1/signup'], 'the sign-up is on its way')
      assert.deepEqual(await page.locator('.auth-commit button').allInnerTexts(), ['Continue with Apple', 'Continue with Google', 'Continue with email', 'Connecting…'])
      assert.equal(await page.locator('.auth-commit button:not(:disabled)').count(), 0)
      await page.evaluate(() => { for (const button of document.querySelectorAll('.auth-commit button')) button.click() })
      await page.locator('.tabs-dock').waitFor()
      assert.deepEqual(sent, ['/auth/v1/signup'])
    })
    const failures = [
      [{ status: 500, body: { message: 'Database error creating anonymous user' } }, "That didn't work. Try again in a moment."],
      [{ status: 422, body: { code: 'anonymous_provider_disabled', message: 'Anonymous sign-ins are disabled' } }, "Trying Decanti without an account isn't available right now. Sign in or create an account to continue."],
    ]
    for (const [answer, words] of failures) {
      await withApp({ account: 'signed-out', routes: { [SIGN_UP]: () => answer } }, async (page) => {
        await tap(page, WAYS_IN[2])
        await page.locator('.form-error').waitFor()
        assert.equal(await page.locator('.form-error').innerText(), words)
        assert.equal(await page.locator('.auth-commit button:disabled').count(), 0)
      })
    }
    // The check passed but the sign-up got no answer: said plainly, and rechecks don't take it away.
    await withApp({ account: 'signed-out', routes: { [SIGN_UP]: () => null } }, async (page) => {
      await tap(page, WAYS_IN[2])
      await page.locator('.form-error').waitFor()
      await later(6500)
      assert.equal(await page.locator('.form-error').innerText(), "That didn't work. Try again in a moment.")
      assert.equal(await notice(page), '')
    })
  },
  '13 way in, a saved account: put back or kept, never replaced; only a dead one gives way (#428)': async () => {
    // Out of reach, then back: the app opens by itself with the same cellar.
    const outOfReach = withApp({ account: 'guest' }, async (page) => {
      const sent = countSignIns(page)
      await relaunchExpired(page)
      const saved = await savedRefreshToken(page)
      assert.ok(saved)
      for (const button of WAYS_IN) await expectNotice(page, button, RECONNECTING)
      assert.equal(await savedRefreshToken(page), saved)
      await page.context().setOffline(false)
      await skipAhead(page, 90_000)
      await page.locator('.tabs-dock').waitFor({ timeout: 20_000 })
      await page.getByText('Barolo Riserva').first().waitFor()
      assert.deepEqual(sent, [])
    })
    // The server answers, but not about the session: kept, whatever the refusal.
    const refused = [{ status: 503, body: {} }, { status: 429, body: { message: 'Too many requests' } }, { status: 403, body: '<html>Sign in to the Wi-Fi</html>' }, { status: 403, body: { message: 'blocked by network policy' } }].map(async (answer) => {
      let refuse = null
      await withApp({ account: 'guest', routes: { [TOKEN]: () => refuse ?? { status: 200, body: createBackend({ account: 'guest' }).session() } } }, async (page) => {
        const sent = countSignIns(page)
        await relaunchExpired(page)
        const saved = await savedRefreshToken(page)
        assert.ok(saved)
        refuse = answer
        await page.context().setOffline(false)
        await expectNotice(page, WAYS_IN[2], RECONNECTING)
        assert.equal(await savedRefreshToken(page), saved, `kept after a ${answer.status}`)
        // One tap once the server is well again.
        refuse = null
        await skipAhead(page, 90_000)
        await page.locator('.tabs-dock').waitFor({ timeout: 20_000 })
        assert.deepEqual(sent, [])
      })
    })
    // Dead: the same tap carries on and makes a guest.
    let dead = false
    const gone = withApp({ account: 'guest', routes: { [TOKEN]: () => (dead ? { status: 400, body: { code: 'refresh_token_not_found', message: 'Invalid Refresh Token: Refresh Token Not Found' } } : { status: 200, body: createBackend({ account: 'guest' }).session() }) } }, async (page) => {
      const sent = countSignIns(page)
      await relaunchExpired(page)
      dead = true
      await page.context().setOffline(false)
      await tap(page, WAYS_IN[2])
      await page.locator('.tabs-dock').waitFor({ timeout: 12_000 })
      assert.deepEqual(sent, ['/auth/v1/signup'])
    })
    await Promise.all([outOfReach, ...refused, gone])
  },
  '14 the save sheet: its own message, cleared by itself (#428)': async () => {
    await withApp({ account: 'guest' }, async (page) => {
      await tap(page, 'Save account')
      await page.context().setOffline(true)
      for (const button of WAYS_IN.slice(0, 2)) await expectNotice(page, button, SAVING)
      await page.context().setOffline(false)
      await page.locator('.auth-notice p').waitFor({ state: 'detached', timeout: 6000 })
      assert.ok(await page.getByRole('heading', { name: 'Save your account' }).isVisible())
    })
  },
  '15 signing out sticks offline, on a 429 and on a proxy page; a way in then starts afresh (#428)': async () => {
    const failures = [null, { status: 429, body: { message: 'Too many requests' } }, { status: 403, body: '<html>Sign in to the Wi-Fi</html>' }]
    await Promise.all(failures.flatMap((failure) => [false, true].map(async (tapAfter) => {
      let refuse = false
      const { session } = createBackend({ account: 'free' })
      await withApp({ account: 'free', routes: { [TOKEN]: () => (refuse ? failure : { status: 200, body: session() }) } }, async (page) => {
        const sent = countSignIns(page)
        await expireSession(page)
        const old = await savedRefreshToken(page)
        assert.ok(old)
        refuse = true
        if (!failure) await page.context().setOffline(true)
        await signOut(page)
        await page.locator('.auth-choices').waitFor({ timeout: 2000 })
        assert.equal(await savedRefreshToken(page), null, 'off the phone at once')
        refuse = false
        await page.context().setOffline(false)
        if (tapAfter) {
          await tap(page, WAYS_IN[0])
          await page.locator('.form-error').filter({ hasText: APP_ONLY }).waitFor()
          await tap(page, WAYS_IN[2])
          await page.locator('.tabs-dock').waitFor()
          await later(1500)
          assert.deepEqual(sent, ['/auth/v1/signup'])
          assert.notEqual(await savedRefreshToken(page), old, 'a new account')
        } else {
          await skipAhead(page, 90_000)
          await later(35_000)
          assert.ok(await page.locator('.auth-choices').isVisible(), 'the account does not open by itself')
          assert.equal(await savedRefreshToken(page), null)
        }
      })
    })))
  },
  '16 the ways in stay where they are when the message clears, until the next tap or mode change (#428)': async () => {
    const places = (page) => page.evaluate(() => [...document.querySelectorAll('.auth-commit button')].map((button) => button.getBoundingClientRect().top))
    const cases = ['375x667', '430x932'].flatMap((size) => ['red', 'white'].flatMap((theme) => [100, 150].flatMap((textScale) => ['offline', 'dead', 'email', 'sheet'].map((kind) => ({ size, theme, textScale, kind })))))
    const check = async ({ kind, ...look }) => {
      let up = true
      await withApp({ account: kind === 'sheet' ? 'guest' : 'signed-out', ...look, routes: { [SETTINGS]: () => ({ status: up ? 200 : 503, body: {} }) } }, async (page) => {
        const name = `${kind} ${Object.values(look).join(' ')}`
        if (kind === 'sheet') await tap(page, 'Save account')
        if (kind === 'email') await tap(page, 'Continue with email')
        // Where the buttons are in the page, however far it is scrolled.
        const layout = async () => (await places(page)).map((top, i, all) => Math.round(top - all[0]))
        const untouched = await layout()
        if (kind === 'dead') up = false
        else await page.context().setOffline(true)
        await expectNotice(page, WAYS_IN[0], kind === 'sheet' ? SAVING : OFFLINE)
        await later(300)
        const before = await places(page)
        up = true
        await page.context().setOffline(false)
        await page.locator('.auth-notice p').waitFor({ state: 'detached', timeout: 6000 })
        await later(300)
        assert.deepEqual(await places(page), before, `${name}: nothing moved`)
        assert.equal(await notice(page), '', `${name}: nothing left to read out`)
        if (kind === 'sheet') return
        // A mode change lets the room go.
        await tap(page, kind === 'email' ? 'Back' : 'Continue with email')
        await tap(page, kind === 'email' ? 'Continue with email' : 'Back')
        assert.deepEqual(await layout(), untouched, `${name}: back to normal`)
      })
    }
    for (let i = 0; i < cases.length; i += 8) await Promise.all(cases.slice(i, i + 8).map(check))
  },
  '17 one odd answer to the check never locks the ways in; a refused key is named (#428)': async () => {
    const odd = [{ status: 403, body: '<html>Blocked</html>' }, { status: 404, body: '<html>Not found</html>' }, { status: 403, body: { message: 'blocked by network policy' } }]
    await Promise.all(odd.map(async (answer) => {
      let strange = false
      await withApp({ account: 'signed-out', routes: { [SETTINGS]: () => (strange ? answer : { status: 200, body: {} }) } }, async (page) => {
        strange = true
        await expectNotice(page, WAYS_IN[2], OFFLINE)
        strange = false
        await tap(page, WAYS_IN[2])
        await page.locator('.tabs-dock').waitFor()
      })
    }))
    let refused = true
    await withApp({ account: 'signed-out', routes: { [SETTINGS]: () => (refused ? { status: 401, body: { message: 'Invalid API key' } } : { status: 200, body: {} }) } }, async (page) => {
      await page.locator('.auth-config-error').filter({ hasText: 'Invalid Supabase API key' }).waitFor()
      await tap(page, WAYS_IN[2])
      await page.locator('.form-error:not(.auth-config-error)').filter({ hasText: 'Invalid Supabase API key' }).waitFor()
      refused = false
      await tap(page, WAYS_IN[2])
      await page.locator('.tabs-dock').waitFor()
    })
  },
  '18 closed: an unmocked request fails the run and is named': async () => {
    const script = `
      import { openApp } from ${JSON.stringify(new URL('./index.mjs', import.meta.url).href)}
      const page = await openApp()
      await page.evaluate(() => Promise.allSettled([
        fetch('https://decanti-harness.supabase.co/rest/v1/table_nobody_mocked'), fetch('https://example.com/away')]))
      await page.close()
      process.exitCode = 0`
    const run = spawnSync(process.execPath, ['--input-type=module', '-e', script], { encoding: 'utf8' })
    assert.equal(run.status, 1, run.stderr)
    assert.match(run.stderr, /HARNESS FAIL: 2 unmocked/)
    assert.match(run.stderr, /GET https:\/\/decanti-harness\.supabase\.co\/rest\/v1\/table_nobody_mocked/)
    assert.match(run.stderr, /GET https:\/\/example\.com\/away/)
  },
  '19 saved cellar: an offline cold start, and one where the profile request fails, keep every wine and the saved copy': async () => {
    for (const account of ['pro', 'free']) {
      for (const size of ['375x667', '430x932']) {
        for (const theme of ['red', 'white']) {
          const online = await withApp({ account, size, theme }, async (page) => ({ cellar: await shownCellar(page), copy: await savedCopy(page) }))
          const wines = JSON.parse(online.copy).length
          assert.ok(wines > 0)
          assert.equal(online.cellar.tried.length + online.cellar.wishlist.length, wines)

          const keepsWines = async (page, message) => {
            await page.locator('.cellar-load-error').filter({ hasText: message }).waitFor()
            assert.equal(await page.locator('.modal-backdrop').count(), 0, 'a sheet covers the wines')
            assert.deepEqual(await shownCellar(page), online.cellar)
            assert.equal(await savedCopy(page), online.copy, 'the saved copy changed')
          }
          const offline = "You're offline. Showing the wines saved on this phone."
          await withApp({ account, size, theme, offline: true }, async (page) => {
            await keepsWines(page, offline)
            for (let launch = 2; launch <= 3; launch++) {
              await page.reload()
              await keepsWines(page, offline)
            }
          })
          await withApp({ account, size, theme }, async (page) => {
            await page.route('**/rest/v1/profiles?*', (route) => route.request().method() === 'GET'
              ? route.fulfill({ status: 500, headers: { 'access-control-allow-origin': '*' }, json: { message: 'down' } })
              : route.fallback())
            await page.reload()
            await keepsWines(page, "Couldn't reach your account. Showing the wines saved on this phone.")
          })
        }
      }
    }
  },
  '20 plan, offline: Pro stays Pro on every screen and relaunch, and nothing free is ever drawn (#462)': async () => {
    const looks = ['375x667', '430x932'].flatMap((size) => ['red', 'white'].map((theme) => ({ size, theme })))
    await Promise.all(looks.map((look) => withApp({ account: 'pro', ...look }, async (page) => {
      await watchForFree(page)
      const before = await savedPlan(page)
      await page.context().setOffline(true)
      await relaunch(page)
      await assertNeverFree(page)
      const started = await clockStarted(page)
      await relaunch(page)
      await clockStarted(page, 2)
      const { flag, plan } = await savedPlan(page)
      assert.equal(flag, 'active')
      assert.deepEqual([plan.accountId, plan.paid, plan.unconfirmedOpens], [USER_ID, true, 2])
      assert.equal(plan.unconfirmedSince, started, "the second launch doesn't restart the 7 days")
      await assertProEverywhere(page, 'Saved on this phone')
      assert.deepEqual([before.flag, before.plan.accountId, before.plan.paid, before.plan.unconfirmedSince], ['active', USER_ID, true, null])
    })))
  },
  '21 plan, online: the same when the profile request fails or is dropped (#462)': async () => {
    await Promise.all([DOWN, null].map(async (down) => {
      const server = planServer('pro')
      await withApp({ account: 'pro', routes: server.routes }, async (page) => {
        await watchForFree(page)
        server.down = down
        await relaunch(page, down ? "Couldn't reach your account." : '')
        await assertNeverFree(page)
        await isPro(page)
        assert.equal((await savedPlan(page)).flag, 'active')
        await page.locator('.cellar-segment-btn').nth(1).click()
        await page.getByRole('button', { name: 'Mark as tried' }).first().click()
        await page.locator('.wine-form-modal').waitFor()
        await assertNeverFree(page)
      })
    }))
    // Free stays free, with nothing saved.
    const server = planServer('free')
    await withApp({ account: 'free', routes: server.routes }, async (page) => {
      server.down = DOWN
      await relaunch(page, "Couldn't reach your account.")
      await isFree(page)
      assert.deepEqual(await savedPlan(page), { flag: null, plan: null })
    })
  },
  '22 plan: an answer of free counts at once and on the next offline launch (#462)': async () => {
    const server = planServer('pro')
    await withApp({ account: 'pro', routes: server.routes }, async (page) => {
      server.set({ is_pro: false })
      await page.reload()
      await isFree(page)
      assert.deepEqual(await savedPlan(page), { flag: null, plan: null })
      await page.context().setOffline(true)
      await relaunch(page)
      await isFree(page)
    })
  },
  '23 plan: back online, "Try again" or back in the app, the profile loads without a relaunch (#462)': async () => {
    const online = (page) => page.context().setOffline(false)
    const tryAgain = (page) => page.locator('.cellar-load-error').getByRole('button', { name: 'Try again' }).click()
    const comeBack = (page) => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
    const cases = [online, tryAgain, comeBack].flatMap((how) => [true, false].map((pro) => ({ how, pro })))
    await Promise.all(cases.map(async ({ how, pro }) => {
      const server = planServer('pro')
      await withApp({ account: 'pro', routes: server.routes }, async (page) => {
        if (how === online) await page.context().setOffline(true)
        else server.down = DOWN
        await relaunch(page, how === online ? OFFLINE_CELLAR : "Couldn't reach your account.")
        await isPro(page)
        await clockStarted(page)
        // Wrongly free on this phone, or Pro that ended meanwhile.
        if (pro) {
          await page.evaluate(() => localStorage.removeItem('decanti.pro.v1'))
          await relaunch(page, how === online ? OFFLINE_CELLAR : "Couldn't reach your account.")
          await isFree(page)
        } else server.set({ is_pro: false })
        server.down = undefined
        await how(page)
        if (!pro) return isFree(page)
        await isPro(page)
        const { flag, plan } = await savedPlan(page)
        assert.equal(flag, 'active')
        assert.deepEqual([plan.unconfirmedSince, plan.unconfirmedOpens], [null, 0], 'the 7 days are cleared')
        // Loaded: coming back again asks nothing more.
        await later(1000)
        const reads = server.reads
        await comeBack(page)
        await later(500)
        assert.equal(server.reads, reads)
      })
    }))
  },
  "24 plan: one account's Pro is never shown to the next, from its first frame (#462)": async () => {
    const phone = twoAccounts()
    await withApp({ account: 'pro', routes: phone.routes }, async (page) => {
      await signOut(page)
      await page.locator('.auth-choices').waitFor()
      phone.other = true
      // Every plan the Stats tab is ever drawn with.
      await page.evaluate(() => {
        window.statsSeen = []
        new MutationObserver(() => {
          const tab = document.querySelector('.tabs-dock [aria-label^="Stats"]')?.ariaLabel
          if (tab && window.statsSeen.at(-1) !== tab) window.statsSeen.push(tab)
        }).observe(document, { childList: true, subtree: true, attributes: true })
      })
      await signIn(page)
      await later(1500)
      assert.deepEqual(await page.evaluate(() => window.statsSeen), ['Stats (Pro feature)'])
      assert.equal((await savedPlan(page)).plan.accountId, USER_ID, "still the first account's")
      await page.context().setOffline(true)
      await page.reload()
      await page.getByRole('button', { name: 'Stats (Pro feature)' }).waitFor()
      await page.context().setOffline(false)
      await signOut(page)
      await page.locator('.auth-choices').waitFor()
      phone.other = false
      await signIn(page)
      await isPro(page)
    })
  },
  '25 plan: 7 days from the first open that can\'t read the profile, and a flag from an older build (#462)': async () => {
    const DAY = 86_400_000
    const paid = { accountId: USER_ID, paid: true, proUntil: null, seenAt: NOW - 9 * DAY, unconfirmedSince: null, unconfirmedOpens: 0 }
    const since = (days) => ({ seenAt: NOW - DAY, unconfirmedSince: NOW - days * DAY, unconfirmedOpens: 3 })
    const invite = (days) => ({ seenAt: NOW - DAY, paid: false, proUntil: new Date(NOW + days * DAY).toISOString() })
    const cases = [
      // Last confirmed 9 or 90 days ago, and never unread since.
      [{}, true], [{ seenAt: NOW - 90 * DAY }, true],
      [since(6), true], [since(8), false],
      // The phone's clock was set back, a start in the future, and too many opens.
      [{ seenAt: NOW + 2 * DAY }, false], [{ unconfirmedSince: NOW + 2 * DAY, unconfirmedOpens: 1 }, false], [{ ...since(1), unconfirmedOpens: 140 }, false],
      [invite(1), true], [invite(-1), false], [{ accountId: 'someone-else' }, false],
    ]
    const server = planServer('pro')
    await withApp({ account: 'pro', routes: server.routes }, async (page) => {
      await page.context().setOffline(true)
      for (const [change, pro] of cases) {
        await setPlan(page, { ...paid, ...change })
        await relaunch(page)
        await (pro ? isPro(page) : isFree(page))
      }
      // An older build's flag: Pro, with the 7 days starting at this first unread open.
      await page.evaluate(() => localStorage.removeItem('decanti.pro-plan.v1'))
      await relaunch(page)
      await isPro(page)
      assert.ok(Math.abs(await clockStarted(page) - NOW) < DAY / 2)
      assert.equal((await savedPlan(page)).plan.accountId, USER_ID)
      // Run out, then a load that says paid: Pro again, and nothing counting.
      await setPlan(page, { ...paid, ...since(8) })
      await relaunch(page)
      await isFree(page)
      await page.context().setOffline(false)
      await isPro(page)
      assert.equal((await savedPlan(page)).plan.unconfirmedSince, null)
      // Online, 9 days after the last load: Pro while the profile is still on its way.
      const held = holdReads(server)
      await setPlan(page, paid)
      await watchForFree(page)
      held.at(1)
      await page.reload()
      await held.asked
      await isPro(page)
      await later(1000)
      assert.equal((await savedPlan(page)).plan.unconfirmedSince, null, 'not unread yet')
      // No answer for 10 seconds counts as unread; the answer clears it.
      await clockStarted(page)
      held.release()
      await page.waitForFunction(() => JSON.parse(localStorage.getItem('decanti.pro-plan.v1')).unconfirmedSince === null, null, { timeout: 8000 })
      await assertNeverFree(page)
    })
  },
  '26 plan: a promo code holds when the reload after it fails; saving a name keeps invite Pro (#462)': async () => {
    const settings = async (page, section) => {
      await page.locator('.tabs-dock button').last().click()
      await page.getByRole('button', { name: section }).first().click()
    }
    const free = planServer('free')
    free.routes['POST /functions/v1/redeem-pro'] = () => {
      free.down = DOWN
      return { status: 200, body: { ok: true } }
    }
    await withApp({ account: 'free', routes: free.routes }, async (page) => {
      await settings(page, /Decanti Pro|Subscription/)
      await tap(page, 'Promo code')
      await page.getByLabel('Promo code').fill('HARNESS')
      await tap(page, 'Redeem')
      await page.getByText('Pro unlocked on your account.').waitFor()
      await isPro(page)
      assert.equal((await savedPlan(page)).plan.accountId, USER_ID)
      await relaunch(page, "Couldn't reach your account.")
      await isPro(page)
    })
    const invited = planServer('pro')
    invited.set({ is_pro: false, pro_until: new Date(NOW + 10 * 86_400_000).toISOString() })
    await withApp({ account: 'pro', routes: invited.routes }, async (page) => {
      const saveName = async (name) => {
        await page.getByLabel('Display name').fill(name)
        await page.locator('.account-profile-form button[type="submit"]').click()
        await page.getByText('Display name saved.').waitFor()
      }
      await isPro(page)
      await settings(page, /Edit profile|Account/)
      await saveName('Harper N')
      await later(1000)
      await isPro(page)
      assert.equal((await savedPlan(page)).plan.paid, false)
      // The month ended: the read after the next save says so.
      invited.set({ pro_until: new Date(NOW - 86_400_000).toISOString() })
      await saveName('Harper')
      await page.getByRole('button', { name: 'Stats (Pro feature)' }).waitFor()
    })
  },
  '27 plan: a read that started before Pro was unlocked can\'t take it away again (#462)': async () => {
    // The reload after the unlock answers, or fails too.
    for (const reloadFails of [false, true]) {
      const free = planServer('free')
      const held = holdReads(free)
      free.routes['POST /functions/v1/redeem-pro'] = () => {
        free.set({ is_pro: true })
        if (reloadFails) free.down = DOWN
        return { status: 200, body: { ok: true } }
      }
      await withApp({ account: 'free', routes: free.routes }, async (page) => {
        // A launch asks twice; the second answer, still free, is slow.
        held.at(2)
        await page.reload()
        await held.asked
        await page.locator('.tabs-dock button').last().click()
        await page.getByRole('button', { name: /Decanti Pro|Subscription/ }).first().click()
        await tap(page, 'Promo code')
        await page.getByLabel('Promo code').fill('HARNESS')
        await tap(page, 'Redeem')
        await page.getByText('Pro unlocked on your account.').waitFor()
        await isPro(page)
        held.release()
        await later(1000)
        await isPro(page)
        const { flag, plan } = await savedPlan(page)
        assert.equal(flag, 'active')
        assert.equal(plan.accountId, USER_ID)
        free.down = DOWN
        await relaunch(page, "Couldn't reach your account.")
        await isPro(page)
        // A current read that says free still downgrades at once.
        free.down = undefined
        free.set({ is_pro: false })
        await page.reload()
        await page.getByRole('button', { name: 'Stats (Pro feature)' }).waitFor()
        assert.equal((await savedPlan(page)).flag, null)
      })
    }
  },
  '28 plan: a failed retry keeps a profile that arrived another way (#462)': async () => {
    const server = planServer('pro')
    const held = holdReads(server)
    const changed = (page) => page.evaluate(() => window.dispatchEvent(new CustomEvent('decanti:profile-changed')))
    const comeBack = (page) => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
    await withApp({ account: 'pro', routes: server.routes }, async (page) => {
      const name = async () => {
        await page.locator('.tabs-dock button').last().click()
        await page.getByRole('button', { name: /Edit profile|Account/ }).first().click()
        return page.getByLabel('Display name').inputValue()
      }
      const real = await name()
      for (const retryInFlight of [false, true]) {
        server.down = DOWN
        await page.reload()
        await page.locator('.cellar-load-error').waitFor()
        server.down = undefined
        if (retryInFlight) {
          held.at(1, DOWN)
          await comeBack(page)
          await held.asked
        }
        await changed(page)
        await later(1000)
        if (retryInFlight) held.release()
        else {
          server.down = DOWN
          await comeBack(page)
        }
        await later(1000)
        assert.equal(await name(), real, retryInFlight ? 'the retry that was waiting' : 'a later return')
        server.down = undefined
      }
    })
  },
  '29 plan: a restore the server never heard of survives a slow launch read (#462)': async () => {
    // Which launch read is still out, and how the restore's own reload ends.
    for (const [slow, reload] of [[2, 'slower'], [2, 'fails'], [1, 'slower']]) {
      const free = planServer('free')
      const launch = holdReads(free)
      const own = holdReads(free)
      await withApp({ account: 'free', store: true, routes: free.routes }, async (page) => {
        launch.at(slow)
        await page.reload()
        await launch.asked
        await openPaywall(page)
        own.at(1, reload === 'fails' ? DOWN : undefined)
        await tap(page, 'Restore purchases')
        await own.asked
        await isPro(page)
        if (reload === 'fails') own.release()
        await later(500)
        launch.release()
        await later(1000)
        if (reload === 'slower') own.release()
        await later(1000)
        const where = `launch read ${slow}, reload ${reload}`
        assert.equal((await savedPlan(page)).flag, 'active', where)
        assert.equal(await page.getByRole('button', { name: 'Stats (Pro feature)' }).count(), 0, where)
        // The next start asks again, and free is free.
        await page.reload()
        await isFree(page)
        assert.equal((await savedPlan(page)).flag, null, where)
      })
    }
  },
  '30 email and a saved account, no connection: ten submits of each form send nothing, then the account opens by itself (#452)': async () => {
    await Promise.all(EMAIL_FORMS.map((button) => withApp({ account: 'guest', emailAccount: 'pro' }, async (page) => {
      const cellar = await shownCellar(page)
      const copy = await savedCopy(page, USER_ID)
      const sent = countEmail(page)
      await relaunchExpired(page)
      const saved = await savedRefreshToken(page)
      await fillEmail(page, button)
      const fields = await typed(page)
      for (let i = 0; i < 10; i++) await expectNotice(page, new RegExp(`^${button}$`), RECONNECTING)
      assert.deepEqual([sent, await savedRefreshToken(page), await typed(page)], [[], saved, fields])
      assert.equal(await page.getByRole('button', { name: LEAVE }).count(), 0, 'no way to give the account up without a connection')
      await page.context().setOffline(false)
      await skipAhead(page, 90_000)
      await page.locator('.toast').filter({ hasText: GUEST_STAYS }).waitFor({ timeout: 20_000 })
      await page.locator('.tabs-dock').waitFor()
      assert.deepEqual([sent, await savedUser(page)], [[], USER_ID])
      assert.deepEqual(await shownCellar(page), cellar)
      // Their wines are still the ones on the phone (#461).
      assert.equal(await savedCopy(page, USER_ID), copy)
      await page.context().setOffline(true)
      await page.reload()
      await page.locator('.cellar-load-error').waitFor()
      assert.deepEqual(await shownCellar(page), cellar)
    })))
    // The code step, which a saved account can only meet by coming back while it is open.
    await withApp({ account: 'signed-out', routes: { 'POST /auth/v1/recover': {} } }, async (page) => {
      await fillEmail(page, 'Send code')
      await submit(page)
      await page.getByRole('heading', { name: 'Enter the code' }).waitFor()
      const sent = countEmail(page)
      const { session } = createBackend({ account: 'guest' })
      await page.evaluate((saved) => localStorage.setItem('sb-decanti-harness-auth-token', saved), JSON.stringify({ ...session(), expires_at: 1 }))
      await page.context().setOffline(true)
      await page.locator('.reset-code-input').fill('123456')
      await page.locator('.auth-notice p').waitFor()
      assert.deepEqual([await notice(page), await page.locator('.reset-code-input').inputValue(), sent], [RECONNECTING, '123456', []])
    })
  },
  '31 email at once after reconnecting: the saved account opens with a toast, or a dead one gives way (#452)': async () => {
    for (const [account, words] of [['guest', GUEST_STAYS], ['free', ACCOUNT_STAYS]]) {
      await Promise.all(EMAIL_FORMS.map(async (button) => {
        // Held back until the submit, so the app doesn't open by itself first.
        let hold = false
        await withApp({ account, emailAccount: 'pro', routes: renewing(() => (hold ? null : undefined)) }, async (page) => {
          const cellar = await shownCellar(page)
          const sent = countEmail(page)
          hold = true
          await relaunchExpired(page)
          await fillEmail(page, button)
          await page.context().setOffline(false)
          await later(300)
          hold = false
          await skipAhead(page, 90_000, '.auth-submit')
          await page.locator('.toast').filter({ hasText: words }).waitFor({ timeout: 20_000 })
          await page.locator('.tabs-dock').waitFor()
          assert.deepEqual([sent, await savedUser(page)], [[], USER_ID], `${account}, ${button}`)
          assert.deepEqual(await shownCellar(page), cellar)
        })
      }))
    }
    // The same on the phone's own clock, while the app still remembers failing without a connection: 4s into the
    // launch it is between two tries, 32s in it has given up for a minute.
    await Promise.all([['guest', GUEST_STAYS], ['free', ACCOUNT_STAYS]].flatMap(([account, words]) => [4000, 32_000].map(async (offlineFor) => {
      let running = 0
      let most = 0
      const { session } = createBackend({ account })
      // Slow enough for two renewals at once to show.
      const slow = renewing(async () => {
        most = Math.max(most, ++running)
        await later(400)
        running--
        return { status: 200, body: session() }
      })
      await withApp({ account, emailAccount: 'pro', routes: slow }, async (page) => {
        const name = `${account}, ${offlineFor / 1000}s offline`
        const sent = countEmail(page)
        await relaunchExpired(page)
        await fillEmail(page)
        await later(offlineFor)
        let renewals = 0
        const old = await savedRefreshToken(page)
        page.on('request', (request) => { if (request.url().includes('grant_type=refresh_token') && request.postDataJSON()?.refresh_token === old) renewals++ })
        most = 0
        await page.context().setOffline(false)
        await submit(page)
        const toast = page.locator('.toast').filter({ hasText: words })
        await toast.waitFor({ timeout: 4000 })
        await page.locator('.tabs-dock').waitFor()
        assert.deepEqual([sent, await savedUser(page), renewals, most], [[], USER_ID, 1, 1], name)
        assert.equal(await page.getByRole('button', { name: LEAVE }).count(), 0, name)
        // Long enough to read, or until OK. Any other toast is as short as before.
        await later(10_000)
        assert.ok(await toast.isVisible(), `${name}: still there after 10 seconds`)
        await toast.getByRole('button', { name: 'Dismiss' }).click()
        await toast.waitFor({ state: 'detached', timeout: 1000 })
        await page.locator('.cellar-share-top button').click()
        const other = page.locator('.toast').filter({ hasText: 'Copied your top list.' })
        await other.waitFor()
        await later(3500)
        assert.ok(await other.isVisible())
        await other.waitFor({ state: 'detached', timeout: 2000 })
      })
    })))
    let dead = false
    await withApp({ account: 'guest', emailAccount: 'pro', routes: renewing(() => (dead ? DEAD : undefined)) }, async (page) => {
      const sent = countEmail(page)
      await relaunchExpired(page)
      await fillEmail(page)
      dead = true
      await page.context().setOffline(false)
      await submit(page)
      await page.locator('.tabs-dock').waitFor({ timeout: 20_000 })
      assert.deepEqual([sent, await savedUser(page), await page.locator('.toast').count()], [[PASSWORD_SIGN_IN], SECOND_USER_ID, 0])
    })
  },
  '32 a server that answers but not about the session: kept, the form comes back, and "Use another account" asks before it ends it (#452)': async () => {
    const answers = { 503: () => ({ status: 503, body: {} }), 'a code nobody knows': () => ({ status: 400, body: { code: 'something_new', message: 'No' } }), 'a proxy page': () => ({ status: 403, body: '<html>Sign in to the Wi-Fi</html>' }), 'no answer': () => new Promise(() => {}) }
    await Promise.all(Object.entries(answers).flatMap(([name, answer]) => ['guest', 'free'].map(async (account) => {
      let refuse = false
      await withApp({ account, emailAccount: 'pro', routes: renewing(() => (refuse ? answer() : undefined)) }, async (page) => {
        const sent = countEmail(page)
        await watchRenewals(page)
        await relaunchExpired(page)
        const saved = await savedRefreshToken(page)
        const copy = await savedCopy(page, USER_ID)
        await fillEmail(page)
        const fields = await typed(page)
        refuse = true
        await page.context().setOffline(false)
        await submit(page)
        await page.locator('.auth-notice p').waitFor({ timeout: 20_000 })
        const words = account === 'guest' ? RECONNECTING : ACCOUNT_RECONNECTING
        assert.equal(await notice(page), words)
        assert.equal(await page.getByRole('button', { name: LEAVE }).count(), 0, `${name}: not after the first try`)
        const silent = name === 'no answer'
        const leave = await (silent ? waitToLeaveUnanswered : waitToLeave)(page)
        await assertOfferedInTime(page, `${name}, ${account}`)
        assert.equal(await notice(page), words)
        assert.equal(await page.locator('.auth-commit button:disabled').count(), 0, `${name}: the form can be used again`)
        // Gone while there is no connection, with its room kept.
        if (!silent) {
          const tops = () => page.evaluate(() => [...document.querySelectorAll('.auth-commit .btn')].map((button, i, all) => button.getBoundingClientRect().top - all[0].getBoundingClientRect().top))
          const before = await tops()
          await page.context().setOffline(true)
          await leave.waitFor({ state: 'hidden', timeout: 2000 })
          assert.deepEqual(await tops(), before)
          // Back, the minute starts again.
          await page.context().setOffline(false)
          await later(6000)
          assert.equal(await leave.isVisible(), false, `${name}: not straight after the connection returns`)
          await waitToLeave(page)
          await assertOfferedInTime(page, `${name}, ${account}, back online`)
          assert.deepEqual(await tops(), before)
        }

        const dialog = page.getByRole('alertdialog')
        await leave.click()
        assert.match(await dialog.innerText(), account === 'guest' ? /won't be able to get back to it, or to anything saved only in it/ : /signed out on this phone\. You can sign in to this account again later/)
        assert.equal(await page.evaluate(() => document.activeElement.innerText), 'Cancel')
        await dialog.getByRole('button', { name: 'Cancel' }).click()
        await dialog.waitFor({ state: 'detached' })
        assert.deepEqual([sent, await savedRefreshToken(page), await typed(page), await notice(page)], [[], saved, fields, words])
        await leave.click()
        await dialog.getByRole('button', { name: account === 'guest' ? 'Leave guest account' : 'Sign out' }).click()
        await page.locator('.auth-notice p').filter({ hasText: LEFT }).waitFor()
        assert.equal(await leave.count(), 0)
        await later(500)
        assert.deepEqual([sent, await savedRefreshToken(page), await typed(page)], [[], null, fields], 'ended, and nothing sent by itself')
        await submit(page)
        await page.locator('.tabs-dock').waitFor({ timeout: 12_000 })
        await later(1500)
        assert.deepEqual([sent, await savedUser(page)], [[PASSWORD_SIGN_IN], SECOND_USER_ID], name)
        assert.match(await text(page), /Tried \(24\)/)
        assert.equal(await savedCopy(page, USER_ID), copy, "the first account's copy is left alone")
      })
    })))
  },
  '33 the message, "Use another account" and the line after leaving never move the button that was tapped, or put another in its place (#452)': async () => {
    const cases = ['375x667', '430x932'].flatMap((size) => ['red', 'white'].flatMap((theme) => [100, 150].flatMap((textScale) => ['choices', ...EMAIL_FORMS].map((kind) => ({ size, theme, textScale, kind })))))
    const check = async ({ kind, ...look }) => {
      const name = `${kind} ${Object.values(look).join(' ')}`
      let answer
      await withApp({ account: 'guest', ...look, routes: renewing(() => answer) }, async (page) => {
        await relaunchExpired(page)
        if (kind !== 'choices') await fillEmail(page, kind)
        answer = { status: 503, body: {} }
        const tapped = kind === 'choices' ? page.getByRole('button', { name: WAYS_IN[2] }) : page.locator('.auth-submit')
        await tapped.scrollIntoViewIfNeeded()
        await later(300)
        const ways = kind === 'choices' ? '.auth-commit .btn, .auth-guest' : '.auth-submit'
        const untouched = await spots(page, ways)
        const still = async (when) => {
          const now = await spots(page, ways)
          now.forEach(({ label, y }, i) => assert.ok(Math.abs(y - untouched[i].y) < 1.5, `${name}: ${label} moved ${y - untouched[i].y}px ${when}`))
          assert.deepEqual(await strangersAt(page, untouched), [], `${name}: ${when}`)
        }
        // First without a connection, with the banner up.
        await tapped.click()
        await page.locator('.auth-notice p').waitFor({ timeout: 12_000 })
        await later(300)
        await still('with the message')
        await page.context().setOffline(false)
        const leave = await waitToLeave(page)
        await later(300)
        await still('with "Use another account"')
        // All of the message and the button are on screen without scrolling by hand.
        for (const part of [page.locator('.auth-notice p'), leave]) {
          const box = await part.boundingBox()
          assert.ok(box.y >= 0 && box.y + box.height <= page.viewportSize().height, `${name}: on screen`)
        }
        const box = await leave.boundingBox()
        assert.ok(box.height >= 44, `${name}: 44px`)
        // A second, impatient tap: nothing moves while it runs, or after.
        await page.touchscreen.tap(untouched.at(-1).x + untouched.at(-1).width / 2, untouched.at(-1).y + untouched.at(-1).height / 2)
        await later(100)
        assert.equal(await page.getByRole('alertdialog').count(), 0, name)
        await still('during another try')
        await page.locator('.auth-notice p').waitFor({ timeout: 20_000 })
        const places = () => page.evaluate(() => [...document.querySelectorAll('.auth-commit .btn, .auth-guest')].map((button) => button.getBoundingClientRect().top))
        const before = await places()
        await later(6000)
        assert.deepEqual(await places(), before, `${name}: nothing moved while it showed`)
        await still('after another try')
        if (look.theme === 'white') {
          await waitToLeave(page)
          await leave.click()
          await page.getByRole('alertdialog').getByRole('button', { name: 'Leave guest account' }).click()
          await page.locator('.auth-notice p').filter({ hasText: LEFT }).waitFor()
          await later(300)
          await still('after leaving')
          return
        }
        // Dead now: the message goes, and its room and the button's stay.
        answer = DEAD
        await skipAhead(page, 90_000)
        await page.locator('.auth-notice p').waitFor({ state: 'detached', timeout: 20_000 })
        await later(300)
        assert.deepEqual(await places(), before, `${name}: nothing moved when it cleared`)
        assert.equal(await leave.count(), 0, `${name}: the button went too`)
      })
    }
    for (let i = 0; i < cases.length; i += 8) await Promise.all(cases.slice(i, i + 8).map(check))
  },
  '34 two people on one phone: signing out offline, then in by email, shows each only their own wines (#452, #461)': async () => {
    await Promise.all(['pro', 'signed-out'].flatMap((emailAccount) => [false, true].map((expired) => withApp({ account: 'free', emailAccount }, async (page) => {
      const first = await shownCellar(page)
      const copy = await savedCopy(page, USER_ID)
      if (expired) await expireSession(page)
      await page.context().setOffline(true)
      if (!expired) {
        await page.reload()
        await page.locator('.cellar-load-error').waitFor()
        assert.deepEqual(await shownCellar(page), first)
      }
      await signOut(page)
      await page.locator('.auth-choices').waitFor({ timeout: 2000 })
      assert.equal(await savedUser(page), null)
      const sent = countEmail(page)
      await page.context().setOffline(false)
      await fillEmail(page)
      await submit(page)
      await page.locator('.tabs-dock').waitFor({ timeout: 12_000 })
      await later(1500)
      assert.deepEqual([sent, await savedUser(page), await page.locator('.toast').count()], [[PASSWORD_SIGN_IN], SECOND_USER_ID, 0])
      const own = emailAccount === 'pro' ? 24 : 0
      const seen = async () => {
        await page.locator('.tabs-dock button').first().click()
        assert.equal(JSON.parse(await savedCopy(page, SECOND_USER_ID)).length, ACCOUNTS[emailAccount].tried + ACCOUNTS[emailAccount].wishlist)
        const shown = await text(page)
        if (own) assert.match(shown, /Tried \(24\)/)
        else assert.doesNotMatch(shown, new RegExp(first.tried[0]))
        assert.doesNotMatch(shown, /Bring your wines|Upload/i)
        assert.equal(await savedCopy(page, USER_ID), copy, "the first person's copy is left alone")
      }
      await seen()
      // Launched again without signal, it is still the second person's.
      await page.context().setOffline(true)
      await page.reload()
      await page.locator('.cellar-load-error').waitFor()
      assert.equal(await savedUser(page), SECOND_USER_ID)
      await seen()
    }))))
  },
  '35 giving an account up, on the phone\'s own clock: offered after a minute, gone with the server, and the next sign-in opens at once (#452)': async () => {
    const visible = (page) => page.getByRole('button', { name: LEAVE }).isVisible()
    let refuse = false
    let quiet = false
    const offered = withApp({ account: 'guest', emailAccount: 'pro', routes: { ...renewing(() => (refuse ? { status: 503, body: {} } : undefined)), [SETTINGS]: () => (quiet ? later(60_000).then(() => null) : undefined) } }, async (page) => {
      await relaunchExpired(page)
      refuse = true
      await fillEmail(page)
      await page.context().setOffline(false)
      const start = Date.now()
      await submit(page)
      while (Date.now() - start < 58_000) {
        assert.equal(await visible(page), false, `offered after ${Date.now() - start}ms`)
        await later(500)
      }
      await page.getByRole('button', { name: LEAVE }).waitFor({ timeout: 60_000 })
      quiet = true
      const quietAt = Date.now()
      await page.getByRole('button', { name: LEAVE }).waitFor({ state: 'hidden', timeout: 20_000 })
      assert.ok(Date.now() - quietAt < 9500, `gone ${Date.now() - quietAt}ms after the server stopped answering`)
    })
    // Signed out 14 seconds into a launch that is still trying: nothing waits for it.
    const early = ['email', 'guest'].map((how) => {
      let down = false
      return withApp({ account: 'free', emailAccount: 'pro', routes: renewing(() => (down ? { status: 503, body: {} } : undefined)) }, async (page) => {
        down = true
        await page.reload()
        await page.locator('.tabs-dock').waitFor()
        await later(14_000)
        await signOut(page)
        await page.locator('.auth-choices').waitFor({ timeout: 2000 })
        if (how === 'email') await fillEmail(page)
        const start = Date.now()
        await (how === 'email' ? submit(page) : tap(page, WAYS_IN[2]))
        await page.locator('.tabs-dock').waitFor({ timeout: 20_000 })
        assert.ok(Date.now() - start < 3000, `${how}: ${Date.now() - start}ms`)
      })
    })
    await Promise.all([offered, ...early])
  },
  '36 plan: a free or guest person who comes in after a Pro member left through "Use another account" doesn\'t get Pro (#452, #462)': async () => {
    // Their profile answers free, or not at all: then the phone has only the plan it saved.
    await Promise.all(['free', 'guest'].flatMap((who) => [false, true].map(async (down) => {
      const name = `${who}, profile ${down ? 'down' : 'answering'}`
      const theirs = (request) => Buffer.from(request.headers.authorization?.split('.')[1] ?? '', 'base64url').toString().includes(SECOND_USER_ID)
      const routes = { ...renewing(() => ({ status: 503, body: {} })), [PROFILES]: (request) => (down && theirs(request) ? DOWN : undefined) }
      // "Try it first" after leaving: a guest account that isn't the first person's.
      if (who === 'guest') {
        routes[SIGN_UP] = () => {
          const session = createBackend({ account: 'signed-out', userId: SECOND_USER_ID }).session()
          return { status: 200, body: { ...session, user: { ...session.user, email: '', is_anonymous: true, app_metadata: {} } } }
        }
      }
      await withApp({ account: 'pro', emailAccount: who === 'free' ? 'free' : 'signed-out', routes }, async (page) => {
        await isPro(page)
        await relaunchExpired(page)
        if (who === 'free') await fillEmail(page)
        const comeIn = () => (who === 'free' ? submit(page) : tap(page, WAYS_IN[2]))
        await page.context().setOffline(false)
        await comeIn()
        await page.locator('.auth-notice p').waitFor({ timeout: 20_000 })
        const leave = await waitToLeave(page)
        await leave.click()
        await page.getByRole('alertdialog').getByRole('button', { name: 'Sign out' }).click()
        await page.locator('.auth-notice p').filter({ hasText: LEFT }).waitFor()
        // Every plan the Stats tab is ever drawn with from here.
        await page.evaluate(() => {
          window.statsSeen = []
          new MutationObserver(() => {
            const tab = document.querySelector('.tabs-dock [aria-label^="Stats"]')?.ariaLabel
            if (tab && window.statsSeen.at(-1) !== tab) window.statsSeen.push(tab)
          }).observe(document, { childList: true, subtree: true, attributes: true })
        })
        await comeIn()
        await page.locator('.tabs-dock').waitFor({ timeout: 12_000 })
        await later(1500)
        assert.equal(await savedUser(page), SECOND_USER_ID, name)
        assert.deepEqual(await page.evaluate(() => window.statsSeen), ['Stats (Pro feature)'], name)
        await page.context().setOffline(true)
        await page.reload()
        await page.getByRole('button', { name: 'Stats (Pro feature)' }).waitFor()
      })
    })))
  },
  '37 plan: a launch read that says paid counts at once, while the next is still out (#475)': async () => {
    // The clock has run out, or none is running.
    await Promise.all([true, false].map(async (ranOut) => {
      const server = planServer('pro')
      const held = holdReads(server)
      await withApp({ account: 'pro', routes: server.routes }, async (page) => {
        if (ranOut) await setPlan(page, RUN_OUT)
        held.at(2)
        await page.reload()
        await held.asked
        await isPro(page)
        await assertConfirmed(page, 'at once')
        if (ranOut) return
        await later(11_000)
        await assertConfirmed(page, 'after 10 seconds')
        // Closed before the second read ever answered.
        server.down = DOWN
        await relaunch(page, "Couldn't reach your account.")
        await isPro(page)
        assert.ok(Math.abs(await clockStarted(page) - NOW) < DAY / 2)
      })
    }))
  },
  '38 plan: a later step that fails takes nothing back, nor does it undo a name saved meanwhile (#475)': async () => {
    await Promise.all([DOWN, null].flatMap((down) => [true, false].map(async (rename) => {
      const server = planServer('pro')
      const held = holdReads(server)
      await withApp({ account: 'pro', routes: server.routes }, async (page) => {
        await setPlan(page, RUN_OUT)
        held.at(2)
        await page.reload()
        await held.asked
        await isPro(page)
        const input = await openEditProfile(page)
        await input.waitFor()
        assert.equal(await input.inputValue(), 'Harper Ness')
        if (rename) {
          await input.fill('Harper New')
          await page.locator('.account-profile-form button[type="submit"]').click()
          await page.getByText('Display name saved.').waitFor()
        }
        server.down = down
        await held.release(true)
        // The client asks again a few times before it calls a dropped request failed.
        await later(down ? 1000 : 10_000)
        await isPro(page)
        await assertConfirmed(page)
        await page.locator('.tabs-dock button').first().click()
        assert.equal(await (await openEditProfile(page)).inputValue(), rename ? 'Harper New' : 'Harper Ness')
      })
    })))
  },
  '39 plan: a paid answer survives "online" starting the load over (#475)': async () => {
    await Promise.all([
      // It had already come.
      async (page, server, held) => {
        held.at(2)
        await page.reload()
        await held.asked
        server.down = DOWN
        await goOnline(page)
        await later(1000)
        await held.release(true)
      },
      // It comes after the new load has failed.
      async (page, server, held) => {
        held.at(1)
        await page.reload()
        await held.asked
        server.down = DOWN
        await goOnline(page)
        await clockStarted(page, 4)
        await isFree(page)
        await held.release()
      },
    ].map(async (run, i) => {
      const server = planServer('pro')
      const held = holdReads(server)
      await withApp({ account: 'pro', routes: server.routes }, async (page) => {
        await setPlan(page, RUN_OUT)
        await run(page, server, held)
        await isPro(page)
        await later(1000)
        await isPro(page)
        await assertConfirmed(page, `case ${i}`)
        assert.equal(await (await openEditProfile(page)).inputValue(), 'Harper Ness')
      })
    }))
  },
  '40 plan: a late answer keeps a name saved while it was out (#475)': async () => {
    const server = planServer('pro')
    const held = holdReads(server)
    await withApp({ account: 'pro', routes: server.routes }, async (page) => {
      held.at(1)
      await page.reload()
      await held.asked
      // The load that replaces it gets nowhere; the profile comes another way and is edited.
      server.down = DOWN
      await goOnline(page)
      await clockStarted(page)
      server.down = undefined
      const input = await openEditProfile(page)
      await input.fill('Harper New')
      await page.locator('.account-profile-form button[type="submit"]').click()
      await page.getByText('Display name saved.').waitFor()
      await held.release()
      await later(1000)
      await assertConfirmed(page)
      await page.locator('.tabs-dock button').first().click()
      assert.equal(await (await openEditProfile(page)).inputValue(), 'Harper New')
    })
  },
  '41 plan: free counts when its load ends, and an older paid answer never undoes it (#475)': async () => {
    // The first read says paid and the second free, or both say free.
    for (const paidFirst of [true, false]) {
      const server = planServer('pro')
      const held = holdReads(server)
      await withApp({ account: 'pro', routes: server.routes }, async (page) => {
        if (!paidFirst) server.set({ is_pro: false })
        held.at(2)
        await page.reload()
        await held.asked
        await later(1000)
        await isPro(page)
        await assertConfirmed(page, 'free is not used before the load ends')
        server.set({ is_pro: false })
        await held.release(true)
        await isFree(page)
        assert.deepEqual(await savedPlan(page), { flag: null, plan: null })
      })
    }
    // A paid read from before, answering while the newer load that heard "free" is still going, then after it.
    for (const finished of [false, true]) {
      const server = planServer('pro')
      const older = holdReads(server)
      const newer = holdReads(server)
      await withApp({ account: 'pro', routes: server.routes }, async (page) => {
        await setPlan(page, RUN_OUT)
        older.at(1)
        await page.reload()
        await older.asked
        server.set({ is_pro: false })
        newer.at(2)
        await goOnline(page)
        await newer.asked
        if (finished) {
          await newer.release()
          await later(500)
        }
        const before = await savedPlan(page)
        await older.release()
        await later(1000)
        await isFree(page)
        assert.deepEqual(await savedPlan(page), before)
        if (!finished) await newer.release()
        await later(500)
        await isFree(page)
        assert.deepEqual(await savedPlan(page), { flag: null, plan: null })
      })
    }
  },
  '42 plan: a paid answer that comes after signing out, or for the account before, changes nothing (#475)': async () => {
    for (const next of [false, true]) {
      const phone = twoAccounts()
      const held = holdReads(phone)
      await withApp({ account: 'pro', routes: phone.routes }, async (page) => {
        await setPlan(page, RUN_OUT)
        held.at(1)
        await page.reload()
        await held.asked
        await signOut(page)
        await page.locator('.auth-choices').waitFor()
        if (next) {
          phone.other = true
          await signIn(page)
          await later(1000)
        }
        const before = await savedPlan(page)
        await held.release()
        await later(1500)
        assert.deepEqual(await savedPlan(page), before)
        if (next) {
          await page.getByRole('button', { name: 'Stats (Pro feature)' }).waitFor()
          assert.equal(await page.getByRole('button', { name: 'Stats', exact: true }).count(), 0)
        } else assert.ok(await page.locator('.auth-choices').isVisible())
      })
    }
  },
  '43 plan: Pro the store check confirms counts at once (#475)': async () => {
    // What the read after it says, and which step never ends. The last case is started over during the store check.
    const cases = [['paid', 'device'], ['fails', 'device'], ['paid', 'last'], ['fails', 'last'], ['held', 'confirming'], ['fails', 'store']]
    await Promise.all(cases.map(async ([confirming, stuck]) => {
      const where = `confirming read ${confirming}, ${stuck} step held`
      const server = planServer('free')
      const held = holdReads(server)
      let deviceHeld = false
      server.routes['POST /rest/v1/rpc/register_my_device'] = () => (deviceHeld ? new Promise(() => {}) : { status: 200, body: null })
      await withApp({ account: 'free', store: true, routes: server.routes }, async (page) => {
        let storeAsked
        const asked = new Promise((resolve) => (storeAsked = resolve))
        let storeSays
        const answered = new Promise((resolve) => (storeSays = resolve))
        await page.exposeFunction('harnessReconcile', async () => {
          storeAsked()
          await answered
          server.set({ is_pro: true })
          return true
        })
        deviceHeld = stuck === 'device'
        if (stuck === 'last') held.at(3)
        if (stuck === 'confirming') held.at(2)
        // Only the read that confirms fails: the first one asked from here on.
        const route = server.routes[PROFILES]
        let failNext = false
        server.routes[PROFILES] = async (request) => {
          const whole = request.method === 'GET' && new URL(request.url).searchParams.get('select')?.includes('referral_code')
          const answer = await route(request)
          if (!whole || !failNext) return answer
          if (stuck !== 'store') failNext = false
          return DOWN
        }
        await page.reload()
        await asked
        await isFree(page)
        failNext = confirming === 'fails'
        if (stuck === 'store') {
          await goOnline(page)
          await later(1000)
        }
        storeSays()
        await isPro(page).catch(() => assert.fail(`still free: ${where}`))
        if (stuck === 'last' || stuck === 'confirming') await held.asked
        await later(500)
        await isPro(page)
        await assertConfirmed(page, where)
      })
    }))
  },
  '44 plan: trying again in one open still counts it once (#462)': async () => {
    const server = planServer('pro')
    await withApp({ account: 'pro', routes: server.routes }, async (page) => {
      server.down = DOWN
      await relaunch(page, "Couldn't reach your account.")
      const started = await clockStarted(page)
      const tryAgain = () => page.locator('.cellar-load-error').getByRole('button', { name: 'Try again' }).click()
      for (const again of [comeBack, goOnline, tryAgain, comeBack]) {
        const asked = page.waitForRequest((request) => request.method() === 'GET' && request.url().includes(PROFILES))
        await again(page)
        await asked
        await later(1000)
        const { plan } = await savedPlan(page)
        assert.deepEqual([plan.unconfirmedSince, plan.unconfirmedOpens], [started, 1])
      }
      await relaunch(page, "Couldn't reach your account.")
      assert.equal(await clockStarted(page, 2), started)
    })
  },
  '45 plan: guests and free accounts stay free with nothing saved, whatever the reads do (#475)': async () => {
    await Promise.all(['guest', 'free'].map(async (account) => {
      const server = planServer(account)
      const held = holdReads(server)
      await withApp({ account, routes: server.routes }, async (page) => {
        const same = async () => {
          await page.getByRole('button', { name: 'Stats (Pro feature)' }).waitFor()
          assert.deepEqual(await savedPlan(page), { flag: null, plan: null })
        }
        await same()
        held.at(2)
        await page.reload()
        await held.asked
        await same()
        await goOnline(page)
        await later(1000)
        await held.release()
        await later(500)
        await same()
        server.down = DOWN
        await relaunch(page, "Couldn't reach your account.")
        await same()
        await page.context().setOffline(true)
        await relaunch(page)
        await same()
      })
    }))
  },
  '46 plan: the store check says yes and the next read free, and a restored Pro stays (#475)': async () => {
    const free = planServer('free')
    await withApp({ account: 'free', store: true, routes: free.routes }, async (page) => {
      const store = await holdStoreChecks(page)
      await page.reload()
      await store.asked(1)
      await openPaywall(page)
      await tap(page, 'Restore purchases')
      await isPro(page)
      await later(500)
      store.answer(1, true)
      await later(1500)
      await isPro(page)
      assert.equal((await savedPlan(page)).flag, 'active', 'the read after it says free')
    })
  },
  '47 plan: a load started over during the store check doesn\'t lose a restored Pro to its late "yes" (#475)': async () => {
    // "online" starts the load over, and the new one reads before the server has Pro.
    const server = planServer('free')
    const launch = holdReads(server)
    const own = holdReads(server)
    const again = holdReads(server)
    await withApp({ account: 'free', store: true, routes: server.routes }, async (page) => {
      const store = await holdStoreChecks(page)
      launch.at(1)
      await page.reload()
      await launch.asked
      await openPaywall(page)
      own.at(1, DOWN)
      await tap(page, 'Restore purchases')
      await own.asked
      await isPro(page)
      own.release()
      await later(500)
      launch.release()
      await store.asked(1)
      again.at(1)
      await goOnline(page)
      await again.asked
      store.answer(1, true)
      await later(500)
      server.down = DOWN
      again.release()
      await store.asked(2)
      store.answer(2, false)
      await later(1500)
      await isPro(page)
      assert.equal((await savedPlan(page)).flag, 'active', 'the load was started over')
    })
  },
  '48 plan: wines held back go up once, under their account, when the cellar is in and before the load ends (#475)': async () => {
    const server = planServer('pro')
    const held = holdReads(server)
    const cellar = createBackend({ account: 'pro' })
    let gate = Promise.resolve()
    const sent = []
    server.routes['GET /rest/v1/wines'] = (request) => gate.then(() => cellar.handle(request))
    server.routes['POST /rest/v1/wines'] = (request) => {
      sent.push(...[request.body].flat())
      return cellar.handle(request)
    }
    await withApp({ account: 'pro', routes: server.routes }, async (page) => {
      const name = 'Held Back Blanc'
      const id = '44444444-0000-4000-8000-000000000001'
      const [first] = JSON.parse(await savedCopy(page))
      await page.evaluate(([key, wines]) => localStorage.setItem(key, wines), [
        `decanti.held-back-wines.v1.${USER_ID}`,
        JSON.stringify([{ ...first, id, name, addedAt: NOW }]),
      ])
      let arrive
      gate = new Promise((resolve) => (arrive = resolve))
      held.at(2)
      await page.reload()
      await held.asked
      await later(1500)
      assert.equal(sent.length, 0, 'sent before the cellar came')
      arrive()
      await page.locator('.wine-name').filter({ hasText: name }).first().waitFor({ state: 'attached', timeout: 8000 })
      await later(1000)
      const one = () => assert.deepEqual(sent.map((row) => [row.id, row.user_id]), [[id, USER_ID]])
      one()
      await held.release()
      await later(1500)
      one()
      const shown = await shownCellar(page)
      assert.equal([...shown.tried, ...shown.wishlist].filter((wine) => wine.startsWith(name)).length, 1)
    })
  },
  '49 plan: a load that was started over never brings Pro back past a newer "free" (#475)': async () => {
    const server = planServer('free')
    await withApp({ account: 'free', store: true, routes: server.routes }, async (page) => {
      const store = await holdStoreChecks(page)
      await page.reload()
      await store.asked(1)
      await isFree(page)
      await goOnline(page)
      // The new load has read "free" after the first one asked the store.
      await store.asked(2)
      store.answer(2, false)
      await later(1000)
      store.answer(1, true)
      await later(1500)
      await isFree(page)
      assert.deepEqual(await savedPlan(page), { flag: null, plan: null })
    })
  },
  '50 save sheet: closing the browser without signing in makes it ready again within 2 seconds, silently, every time (#458)': async () => {
    await Promise.all(['ios', 'android'].flatMap((phone) => [GOOGLE, APPLE].map((button) => withApp({ account: 'guest', phone }, async (page) => {
      const cellar = await shownCellar(page)
      const exchanged = countExchanges(page)
      // Every way out of the sheet, each after its own cancel.
      const box = () => page.locator('.auth-save-grabber').boundingBox()
      const waysOut = {
        'Not now': () => tap(page, 'Not now'),
        close: () => saveSheet(page).getByRole('button', { name: 'Close' }).click(),
        scrim: () => page.locator('.auth-save-scrim').click({ position: { x: 20, y: 20 } }),
        drag: async () => {
          const { x, y } = await box()
          await page.mouse.move(x + 5, y + 2)
          await page.mouse.down()
          await page.mouse.move(x + 5, y + 400, { steps: 5 })
          await page.mouse.up()
        },
      }
      for (const [name, leave] of Object.entries(waysOut)) {
        await openSaveSheet(page)
        const before = await authState(page)
        await startSignIn(page, button)
        await cancelSignIn(page, before)
        if (name === 'Not now') {
          // Opened and closed again: ready again.
          await startSignIn(page, button)
          await cancelSignIn(page, before)
        }
        await leave()
        await saveSheet(page).waitFor({ state: 'detached', timeout: 2000 })
      }
      // The email step: what is typed stays, and its button works.
      await openSaveSheet(page)
      await tap(page, 'Continue with email')
      await page.locator('[name="displayName"]').fill('Sam Vale')
      await page.locator('[name="email"]').fill('second@example.com')
      const before = await authState(page)
      await startSignIn(page, button)
      await cancelSignIn(page, before)
      await tap(page, 'Not now')
      await page.locator('.tabs-dock button').first().click()
      assert.deepEqual([await shownCellar(page), await savedUser(page), exchanged], [cellar, USER_ID, []])
    }))))
  },
  '51 "Sign in with …": closing the browser keeps the button, its place and its explanation, the guest and the wines, with no toast and no offer to bring them (#458, #482)': async () => {
    await Promise.all([GOOGLE, APPLE].flatMap((button) => [100, 150].map((textScale) => withApp({ account: 'guest', emailAccount: 'pro', phone: 'android', textScale }, async (page) => {
      const cellar = await shownCellar(page)
      await openSaveSheet(page)
      await startSignIn(page, button)
      const signInTitle = await refuseLogin(page, button)
      const before = await authState(page)
      // Opened and closed twice: ready again each time.
      for (let i = 0; i < 2; i++) {
        const address = await startSignIn(page, signInTitle)
        assert.doesNotMatch(address, /link=1/)
        // While it connects, nothing moves and the explanation stays.
        const connecting = await authState(page)
        assert.deepEqual(connecting.messages, [TAKEN])
        assert.deepEqual(connecting.buttons.map(([, , top]) => top), before.buttons.map(([, , top]) => top))
        await cancelSignIn(page, before, [TAKEN])
      }
      await tap(page, 'Not now')
      await page.locator('.tabs-dock button').first().click()
      assert.deepEqual([await shownCellar(page), await savedUser(page)], [cellar, USER_ID])
      await page.reload()
      await page.locator('.tabs-dock').waitFor()
      await later(1500)
      assert.deepEqual(await shownCellar(page), cellar)
      assert.doesNotMatch(await text(page), /Bring your wines/)
    }))))

    // After a tap without signal, before or after the refusal: its message keeps hidden room, and closing the browser doesn't move the button either.
    await Promise.all([GOOGLE, APPLE].map((button) => withApp({ account: 'guest', phone: 'ios' }, async (page) => {
      const offlineTap = async (title, where) => {
        const message = page.locator(`${where} p`, { hasText: SAVING })
        await page.context().setOffline(true)
        await tap(page, title)
        await message.waitFor()
        await page.context().setOffline(false)
        await message.waitFor({ state: 'detached', timeout: 20_000 })
      }
      await openSaveSheet(page)
      await offlineTap(button, '.auth-notice')
      await startSignIn(page, button)
      // Closed first; the refusal comes late, and still turns the button.
      await closeBrowser(page)
      await page.locator('.auth-screen .oauth.google:enabled').waitFor({ timeout: 2000 })
      await refuseLogin(page, button)
      await tap(page, 'Not now')
      await openSaveSheet(page)
      await offlineTap(button, '.auth-notice')
      await startSignIn(page, button)
      const signInTitle = await refuseLogin(page, button)
      const before = await authState(page)
      await startSignIn(page, signInTitle)
      await cancelSignIn(page, before, [TAKEN, '']) // '' is the hidden room.
      await offlineTap(signInTitle, '.auth-taken')
      const after = await authState(page)
      await startSignIn(page, signInTitle)
      await cancelSignIn(page, after, [TAKEN])
    })))
  },
  '52 welcome screen: closing the browser makes it ready again, with no red message, and what was typed stays (#458)': async () => {
    await Promise.all(['ios', 'android'].flatMap((phone) => [GOOGLE, APPLE].flatMap((button) => ['choices', ...EMAIL_FORMS.slice(0, 2)].map((step) => withApp({ account: 'signed-out', phone }, async (page) => {
      if (step !== 'choices') await fillEmail(page, step)
      const before = await authState(page)
      for (let i = 0; i < 2; i++) {
        await startSignIn(page, button)
        await cancelSignIn(page, before)
      }
      assert.doesNotMatch(await text(page), /cancelled/i)
      assert.equal(await savedUser(page), null)
    })))))
  },
  '53 a redirect that arrives after the browser was closed still signs in: guest saved once, sheet open or not, and welcome opens (#458)': async () => {
    await Promise.all([
      ...[GOOGLE, APPLE].flatMap((button) => [false, true].map((left) => withApp({ account: 'guest', phone: 'android' }, async (page) => {
        const cellar = await shownCellar(page)
        const exchanged = countExchanges(page)
        await openSaveSheet(page)
        const before = await authState(page)
        await startSignIn(page, button)
        await cancelSignIn(page, before)
        if (left) await tap(page, 'Not now')
        await watchSignIn(page)
        await finishSignIn(page)
        await assertSaved(page, cellar, `${button}, left ${left}`)
        assert.equal(exchanged.length, 1)
      }))),
      withApp({ account: 'signed-out', emailAccount: 'pro', phone: 'android' }, async (page) => {
        const before = await authState(page)
        await startSignIn(page, GOOGLE)
        await cancelSignIn(page, before)
        await finishSignIn(page)
        await page.locator('.tabs-dock').waitFor({ timeout: 5000 })
        await page.locator('.cellar-segment-btn').filter({ hasText: 'Tried (24)' }).waitFor()
        assert.equal(await savedUser(page), SECOND_USER_ID)
      }),
      // Signing in to the other account: the guest's wines are still offered there.
      ...[GOOGLE, APPLE].map((button) => withApp({ account: 'guest', emailAccount: 'pro', phone: 'android' }, async (page) => {
        await openSaveSheet(page)
        await startSignIn(page, button)
        const signInTitle = await refuseLogin(page, button)
        const before = await authState(page)
        await startSignIn(page, signInTitle)
        await cancelSignIn(page, before, [TAKEN])
        await finishSignIn(page)
        await page.getByText('Bring your wines with you?').waitFor({ timeout: 8000 })
        assert.equal(await savedUser(page), SECOND_USER_ID)
      })),
    ])
  },
  '54 a sign-in that works never shows the sheet ready on the way, and one that fails acts as before (#458)': async () => {
    const ways = {
      'redirect, then the browser closes': async (page) => { await finishSignIn(page); await closeBrowser(page) },
      'the browser closes, then the redirect': async (page) => { await closeBrowser(page); await later(400); await finishSignIn(page) },
      'a slow exchange': async (page) => { await finishSignIn(page); await closeBrowser(page) },
    }
    await Promise.all(Object.entries(ways).map(([name, finish]) => withApp({ account: 'guest', phone: 'ios' }, async (page) => {
      const cellar = await shownCellar(page)
      const exchanged = countExchanges(page)
      if (name === 'a slow exchange') await page.route(/grant_type=pkce/, (route) => later(3000).then(() => route.fallback()))
      await openSaveSheet(page)
      await startSignIn(page, GOOGLE)
      await watchSignIn(page)
      await finish(page)
      await assertSaved(page, cellar, name)
      assert.deepEqual([exchanged.length, await page.evaluate(() => window.readySeen)], [1, 0], name)
    })))
    await withApp({ account: 'signed-out', phone: 'ios' }, async (page) => {
      await startSignIn(page, GOOGLE)
      await finishSignIn(page, { error: 'Something odd' })
      await page.locator('.auth-screen .form-error').waitFor()
      assert.equal(await page.locator('.auth-screen button:disabled').count(), 0)
    })
  },
  '55 connection lost with the browser open: ready once it closes, and the next tap says a connection is needed and opens nothing; cancelling a later try takes that notice away (#458)': async () => {
    await Promise.all([['guest', SAVING], ['signed-out', OFFLINE]].flatMap(([account, words]) => [false, true].map((expired) => withApp({ account, phone: 'ios' }, async (page) => {
      if (account === 'guest') await openSaveSheet(page)
      const before = await authState(page)
      await startSignIn(page, GOOGLE)
      // An hour in the browser: the token has run out, so reading the session would wait for the network.
      if (expired) await skipAhead(page, 25 * 3_600_000)
      await page.context().setOffline(true)
      await later(300)
      await closeBrowser(page)
      await page.locator('.auth-screen .oauth.google:enabled').waitFor({ timeout: 2000 })
      assert.deepEqual((await authState(page)).words, before.words)
      const opened = (await openedInBrowser(page)).length
      await expectNotice(page, GOOGLE, words)
      assert.equal((await openedInBrowser(page)).length, opened)
      // Back online, one more try and a cancel: the old notice goes, with the room it held.
      await page.context().setOffline(false)
      await startSignIn(page, GOOGLE)
      await cancelSignIn(page, before)
      assert.equal(await page.locator('.auth-notice > *').count(), 0, 'the old notice is gone')
    }))))
  },
  '56 closing an ordinary page in the browser changes nothing, even while an email sign-in is running (#458)': async () => {
    await withApp({ account: 'signed-out', emailAccount: 'pro', phone: 'ios' }, async (page) => {
      const before = await authState(page)
      await page.getByText('Privacy policy').click()
      await page.waitForFunction(() => window.harnessPhone.opened.length === 1)
      await closeBrowser(page)
      await later(1500)
      assert.deepEqual(await authState(page), before)
      // A cancelled sign-in leaves nothing behind for a later close to cancel.
      await startSignIn(page, GOOGLE)
      await cancelSignIn(page, before)
      await page.route(/grant_type=password/, (route) => later(3000).then(() => route.fallback()))
      await fillEmail(page)
      await submit(page)
      await closeBrowser(page)
      await later(1500)
      assert.equal(await page.locator('.auth-submit').innerText(), 'Please wait…')
      assert.ok(await page.locator('.auth-submit').isDisabled())
      await page.locator('.tabs-dock').waitFor({ timeout: 8000 })
    })
  },
  '57 update: a build that is too old shows only "Time to update", in every account state and over everything open (#454)': async () => {
    await Promise.all(Object.keys(ACCOUNTS).flatMap((account) => ['ios', 'android'].map((phone) => withApp({ account, phone, routes: versionFile().routes }, async (page) => {
      await expectOnlyGate(page, `${account} ${phone}`)
      assert.equal(await gate(page).innerText().then((words) => words.replace(/\s+/g, ' ').trim()), 'Time to update This version of Decanti is too old to keep working. Update to carry on. Your wines stay where they are. Update Decanti')
    }))))
    // A cold start says the title first.
    await withApp({ phone: 'ios', routes: versionFile().routes }, async (page) => {
      await page.reload()
      await page.locator('.app-launch-overlay').waitFor({ state: 'detached' })
      assert.equal(await page.evaluate(() => document.activeElement.textContent), 'Time to update')
    })
    const open = {
      'the Pro sheet': (page) => openPaywall(page),
      // The top list opens the share sheet on a phone, so this one is from saving the account.
      'a toast': async (page) => {
        await page.evaluate(() => (window.harnessHoldToasts = true))
        await openSaveSheet(page)
        await startSignIn(page, GOOGLE)
        await finishSignIn(page)
        await page.locator('.toast').filter({ hasText: SAVED }).waitFor()
      },
      'the add form': async (page) => {
        await page.locator('.tab-fab').click()
        await page.getByRole('button', { name: 'Type it in' }).click()
        await page.locator('.wine-form-body').waitFor()
      },
      'wine details': async (page) => {
        await page.locator('.wine-list .wine-name').first().click()
        await page.locator('.wine-detail-sheet').waitFor()
      },
      'the guide': async (page) => {
        await page.locator('.tabs-dock button').last().click()
        await page.getByRole('button', { name: /App tour/ }).click()
        await page.locator('[aria-modal="true"]').waitFor()
      },
      'the save sheet': (page) => openSaveSheet(page),
    }
    await Promise.all(Object.entries(open).map(([name, show]) => {
      const server = versionFile()
      server.allow()
      return withApp({ account: 'guest', phone: 'ios', routes: server.routes }, async (page) => {
        await show(page)
        const before = await page.locator('#root').innerHTML()
        server.block()
        await comeBack(page)
        await expectOnlyGate(page, name)
        // Something the app adds later is held back too.
        await page.evaluate(() => document.body.append(Object.assign(document.createElement('button'), { textContent: 'late' })))
        await later(50)
        assert.deepEqual(await readableButtons(page), ['Update Decanti'], name)
        // The offline pill comes on underneath.
        await page.context().setOffline(true)
        await page.locator('.offline-banner').waitFor({ state: 'attached' })
        await expectOnlyGate(page, `${name}, offline`)
        await page.context().setOffline(false)
        await page.locator('.offline-banner').waitFor({ state: 'detached' })
        // Escape didn't close it.
        if (name !== 'a toast') assert.equal((await page.locator('#root [aria-modal="true"]').count()) > 0, before.includes('aria-modal="true"'), name)
      })
    }))
  },
  '58 update: the app opens as usual when the check cannot answer, and the web never asks (#454)': async () => {
    const down = { status: 200, headers: {}, body: { ios: { minBuild: 101 }, android: { minBuild: 101 } } }
    const answers = {
      'request error': () => null,
      '404': () => ({ ...down, status: 404 }),
      '500': () => ({ ...down, status: 500 }),
      'not JSON': () => ({ ...down, body: '<html></html>' }),
      'no entry': () => ({ ...down, body: {} }),
      'bad minimum': () => ({ ...down, body: { ios: { minBuild: '101' } } }),
      'the same build': () => ({ ...down, body: { ios: { minBuild: 100 }, android: { minBuild: 999 } } }),
      'bad test build': () => ({ ...down, body: { ios: { minBuild: 100, testBuild: '100' } } }),
      // Later than the 5 seconds it has.
      'a late answer': () => later(6000).then(() => down),
    }
    const usual = await withApp({ account: 'free', phone: 'ios' }, shownCellar)
    const opensAsUsual = async (page, name) => {
      // Offline, the saved copy shows once the load has given up.
      await page.locator('.wine-list .wine-name').first().waitFor()
      assert.equal(await gate(page).count(), 0, name)
      assert.equal(await page.locator('[inert]').count(), 0, name)
      assert.deepEqual(await shownCellar(page), usual, name)
      assert.equal(await page.locator('.toast').count(), 0, name)
    }
    await Promise.all(Object.entries(answers).map(([name, answer]) => {
      const server = versionFile(answer)
      return withApp({ account: 'free', phone: 'ios', routes: server.routes }, async (page) => {
        assert.ok(server.asked > 0, name)
        await opensAsUsual(page, name)
      })
    }))
    await Promise.all([null, '', '1.0', '99b'].map((build) => withApp({ account: 'free', phone: 'ios', build, routes: versionFile().routes }, (page) => opensAsUsual(page, `build ${build}`))))
    // Blocked, then relaunched with no connection: the answer wasn't kept.
    await withApp({ account: 'free', phone: 'ios', routes: versionFile().routes }, async (page) => {
      await gate(page).waitFor()
      await page.context().setOffline(true)
      await page.reload()
      await page.locator('.app-launch-overlay').waitFor({ state: 'detached' })
      await page.locator('.offline-banner').waitFor()
      await opensAsUsual(page, 'offline launch')
    })
    const server = versionFile()
    await withApp({ account: 'free', routes: server.routes }, async (page) => {
      await comeBack(page)
      await page.evaluate(() => window.dispatchEvent(new Event('online')))
      await later(500)
      await opensAsUsual(page, 'web')
      assert.equal(server.asked, 0)
    })
  },
  '59 update: checked again on return and on reconnect; a failed one keeps the screen, a good one brings the app back as it was (#454)': async () => {
    const server = versionFile()
    server.allow()
    await withApp({ account: 'guest', phone: 'android', routes: server.routes }, async (page) => {
      const kept = () => page.evaluate(() => JSON.stringify(Object.entries(localStorage).sort()))
      await page.locator('.tab-fab').click()
      await page.getByRole('button', { name: 'Type it in' }).click()
      const field = page.locator('.wine-form-body input[type="text"], .wine-form-body input:not([type])').first()
      await field.fill('Half typed')
      const before = await kept()
      server.block()
      await comeBack(page)
      await gate(page).waitFor()
      for (const [name, answer] of Object.entries({ error: () => null, 404: () => ({ status: 404, body: '' }), 'not JSON': () => ({ status: 200, body: '<html>' }) })) {
        const { asked } = server
        server.answer = answer
        await comeBack(page)
        await later(300)
        assert.ok(server.asked > asked, name)
        await expectOnlyGate(page, name)
      }
      await page.context().setOffline(true)
      await comeBack(page)
      await later(300)
      await expectOnlyGate(page, 'offline')
      server.allow()
      // Reconnecting is enough.
      await page.context().setOffline(false)
      await gate(page).waitFor({ state: 'detached', timeout: 3000 })
      assert.equal(await page.locator('[inert], body > [aria-hidden]').count(), 0)
      assert.equal(await field.inputValue(), 'Half typed')
      assert.equal(await kept(), before)
      await field.fill('Typed again')
    })
  },
  '60 update: the button opens this phone\'s store listing, and says so if it stays shut (#454)': async () => {
    const phones = { ios: [APP_STORE, "Couldn't open the App Store. Open it and search for Decanti."], android: [PLAY_STORE, "Couldn't open Google Play. Open it and search for Decanti."] }
    await Promise.all(Object.entries(phones).map(([phone, [listing, words]]) => withApp({ phone, routes: versionFile().routes }, async (page) => {
      const button = page.getByRole('button', { name: 'Update Decanti' })
      const line = gate(page).getByRole('status')
      const place = await button.boundingBox()
      await button.click()
      assert.deepEqual(await openedInBrowser(page), [listing])
      assert.equal(await line.innerText(), '')
      await line.filter({ hasText: words }).waitFor({ timeout: 5000 })
      assert.equal(await line.innerText(), words)
      assert.deepEqual(await button.boundingBox(), place, 'the button stays where it was')
      // It still works, and leaving for the store needs no line, then or on return.
      await button.click()
      assert.deepEqual(await openedInBrowser(page), [listing, listing])
      await page.evaluate(() => {
        Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true })
        document.dispatchEvent(new Event('visibilitychange'))
      })
      await later(3500)
      assert.equal(await line.innerText(), '')
      await page.evaluate(() => {
        delete document.visibilityState
        document.dispatchEvent(new Event('visibilitychange'))
        // A phone that refuses outright.
        window.open = () => { throw new Error('refused') }
      })
      await button.click()
      await line.filter({ hasText: words }).waitFor({ timeout: 1000 })
    })))
  },
  '61 update: whole at both sizes, themes and up to 150% text, and still there when the app has crashed (#454)': async () => {
    await Promise.all(['375x667', '430x932'].flatMap((size) => ['red', 'white'].flatMap((theme) => [100, 125, 150].map((textScale) => withApp({ size, theme, textScale, phone: 'ios', routes: versionFile().routes }, async (page) => {
      const where = `${size} ${theme} ${textScale}`
      await gate(page).waitFor()
      const { hidden, button, room } = await page.evaluate(() => {
        const inside = (box) => box.left >= 0 && box.top >= 0 && box.right <= innerWidth && box.bottom <= innerHeight
        const parts = [...document.querySelectorAll('.update-gate :is(img, h1, p, button)')]
        const { height, bottom } = document.querySelector('.update-gate-btn').getBoundingClientRect()
        const body = document.querySelector('.update-gate-body')
        return { hidden: parts.filter((part) => !inside(part.getBoundingClientRect()) || part.scrollWidth > part.clientWidth + 1).length, button: [height, bottom], room: body.clientHeight - body.scrollHeight }
      })
      assert.equal(hidden, 0, where)
      assert.ok(button[0] >= 44, `${where}: ${button[0]}px high`)
      assert.ok(room >= 0, `${where}: nothing needs scrolling`)
      await assertTheme(page, theme)
      // Held sideways, the title, message and button are all still there, by scrolling if need be.
      const [width, height] = size.split('x').map(Number)
      await page.setViewportSize({ width: height, height: width })
      for (const part of ['h1', '.update-gate-copy p', '.update-gate-btn']) {
        const found = page.locator(`.update-gate ${part}`)
        await found.scrollIntoViewIfNeeded()
        assert.ok(await found.evaluate((element) => {
          const box = element.getBoundingClientRect()
          const body = document.querySelector('.update-gate-body')
          const room = body.contains(element) ? body.getBoundingClientRect() : { top: 0, bottom: innerHeight }
          return box.top >= room.top - 1 && box.bottom <= room.bottom + 1
        }), `${where} sideways: ${part}`)
      }
      if (textScale === 100) assert.ok(await page.evaluate(() => {
        const body = document.querySelector('.update-gate-body')
        return body.scrollHeight <= body.clientHeight
      }), `${where} sideways: nothing needs scrolling`)
    })))))
    const server = versionFile()
    server.allow()
    await withApp({ account: 'free', phone: 'ios', routes: server.routes }, async (page) => {
      // Any render crash will do: a name that isn't text.
      await page.route(/rest\/v1\/wines/, (route) => route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*' }, contentType: 'application/json', body: JSON.stringify([{ id: '1', name: { broken: true }, status: 'tried' }]) }))
      server.block()
      await page.reload()
      await page.locator('.app-crash').waitFor({ state: 'attached' })
      await expectOnlyGate(page, 'crashed')
    })
  },
  '62 save sheet: a login that already has an account turns its own button into "Sign in with …" (#482)': async () => {
    // A browser can't finish Apple or Google, so the app's own "sign-in failed" event stands in for the answer.
    const refuse = (page) => page.evaluate((detail) => window.dispatchEvent(new CustomEvent('decanti:oauth-error', { detail })), TAKEN)
    const titles = (page) => page.locator('.auth-oauth button').allInnerTexts()
    const box = (page) => page.locator('.auth-oauth button').evaluateAll((buttons) => buttons.map((b) => [b.getBoundingClientRect().top, b.offsetHeight]))
    const rect = (locator) => locator.evaluate((element) => element.getBoundingClientRect().toJSON())
    const message = (page) => page.locator('.auth-taken p').innerText()
    /** The sheet's messages that can be seen. */
    const shown = (page) => page.locator('.auth-save :is(.auth-info, .form-error)').filter({ visible: true }).allInnerTexts()
    /** Notes each message put into a live region that was already on the page, and each region added or taken away. */
    const watchAnnouncements = (page) => page.evaluate(() => {
      window.heard = []
      window.hearing?.disconnect()
      window.hearing = new MutationObserver((changes) => {
        for (const { target, addedNodes, removedNodes } of changes) {
          for (const node of [...addedNodes, ...removedNodes]) if (node.matches?.('.auth-taken')) window.heard.push('region moved')
          for (const node of addedNodes) if (target.matches('.auth-taken[role="status"]') && node.isConnected) window.heard.push(node.innerText)
        }
      })
      window.hearing.observe(document.querySelector('.auth-oauth'), { childList: true, subtree: true })
    })
    /** A screen reader hears the explanation once, and each "Sign in with …" button is described by it. */
    const assertAnnounced = async (page, tapped) => {
      assert.deepEqual(await page.evaluate(() => window.heard), [TAKEN], `${tapped}: announced`)
      const described = await page.locator('.auth-oauth button').evaluateAll((buttons) => buttons.map((button) => [button.innerText.startsWith('Sign in'), document.getElementById(button.getAttribute('aria-describedby'))?.innerText]))
      for (const [signsIn, words] of described) assert.equal(words, signsIn ? TAKEN : undefined, `${tapped}: described by`)
    }
    const openSheet = async (page) => {
      await page.getByRole('button', { name: /^Save your account/ }).first().click()
      await page.locator('.auth-save').waitFor()
    }
    for (const [tapped, after] of [['Apple', ['Sign in with Apple', 'Continue with Google']], ['Google', ['Continue with Apple', 'Sign in with Google']]]) {
      let hold = false
      await withApp({ account: 'guest', routes: { [SETTINGS]: () => (hold ? later(1500).then(() => ({ status: 200, body: {} })) : { status: 200, body: {} }) } }, async (page) => {
        await page.locator('.tabs-dock button').last().click()
        await openSheet(page)
        assert.deepEqual(await titles(page), WAYS_IN.slice(0, 2))
        await tap(page, `Continue with ${tapped}`)
        await page.locator('.auth-oauth button:not(:disabled)').first().waitFor()
        await watchAnnouncements(page)
        await refuse(page)
        await page.getByRole('button', { name: `Sign in with ${tapped}`, exact: true }).waitFor()
        await assertAnnounced(page, tapped)
        assert.deepEqual(await titles(page), after)
        assert.equal(await message(page), TAKEN)
        assert.equal(await page.locator('.auth-save .form-error').count(), 0, 'guidance, not an error')
        assert.equal(await page.locator('.auth-commit button', { hasText: 'instead' }).count(), 0)

        // It signs in rather than linking, after keeping the guest's wines to bring along; the message stays, and nothing moves.
        const carried = () => page.evaluate(() => Object.keys(localStorage).filter((key) => /carry/i.test(key)).length)
        assert.equal(await carried(), 0)
        const before = await box(page)
        hold = true
        await tap(page, `Sign in with ${tapped}`)
        await page.getByRole('button', { name: 'Connecting…' }).waitFor()
        assert.deepEqual(await box(page), before)
        assert.equal(await page.locator('.auth-commit button:not(:disabled)').count(), 0)
        assert.equal(await message(page), TAKEN)
        assert.equal(await carried(), 1)
        hold = false
        await page.locator('.auth-oauth button:not(:disabled)').first().waitFor()

        // A tap without signal says so in the message's place, and the explanation is back with the signal.
        await page.context().setOffline(true)
        await tap(page, `Sign in with ${tapped}`)
        await page.locator('.auth-taken p', { hasText: 'connection' }).waitFor()
        assert.equal((await shown(page)).length, 1, 'one message')
        await page.context().setOffline(false)
        await page.locator('.auth-taken p', { hasText: 'connection' }).waitFor({ state: 'detached', timeout: 20000 })
        assert.deepEqual(await titles(page), after)
        assert.equal(await message(page), TAKEN)
        assert.equal((await shown(page)).length, 1, 'one message')

        await tap(page, 'Not now')
        await page.locator('.auth-save').waitFor({ state: 'detached' })
        await openSheet(page)
        assert.deepEqual(await titles(page), WAYS_IN.slice(0, 2))
        assert.equal(await page.locator('.auth-taken p').count(), 0)
      })
    }

    // The tapped button stays under the finger, with the message against it and readable.
    for (const size of ['375x667', '430x932']) {
      for (const textScale of [87.5, 100, 150]) {
        await withApp({ account: 'guest', size, textScale }, async (page) => {
          await page.locator('.tabs-dock button').last().click()
          for (const [name, email] of [['Apple', false], ['Apple', true], ['Google', false], ['Google', true]]) {
            const at = `${size} ${textScale}% ${name}${email ? ', email open' : ''}`
            const provider = page.locator(`.auth-oauth .${name.toLowerCase()}`)
            // A first tap tells the app which provider it was. Reopening drops the browser's own "use the app" error.
            await openSheet(page)
            await provider.click()
            await page.locator('.auth-oauth button:not(:disabled)').first().waitFor()
            await tap(page, 'Not now')
            await page.locator('.auth-save').waitFor({ state: 'detached' })
            await openSheet(page)
            await page.waitForTimeout(350) // The sheet's slide up.
            if (email) await tap(page, 'Continue with email')
            await provider.scrollIntoViewIfNeeded()
            const was = await rect(provider)
            await refuse(page)
            await page.locator('.auth-taken p').waitFor()
            const stays = async (when) => {
              const now = await rect(provider)
              assert.ok(Math.abs(now.top - was.top) <= 1 && Math.abs(now.height - was.height) <= 1, `${at}, ${when}: moved from ${was.top}/${was.height} to ${now.top}/${now.height}`)
              const note = await rect(page.locator('.auth-taken p'))
              const gap = note.top > now.top ? note.top - now.bottom : now.top - note.bottom
              assert.ok(gap >= 0 && gap <= 16, `${at}, ${when}: ${gap}px between the message and its button`)
              const pinned = await rect(page.locator('.auth-save-pinned'))
              assert.ok(note.top >= pinned.bottom - 1 && note.bottom <= Number(size.split('x')[1]), `${at}, ${when}: the message is cut off`)
              assert.ok((await rect(page.locator('.auth-save-pinned button'))).top >= 0, `${at}, ${when}: Close is off screen`)
              assert.equal((await shown(page)).length, 1, `${at}, ${when}: one message`)
            }
            await stays('refused')
            await page.context().setOffline(true)
            await provider.click()
            await page.locator('.auth-taken p', { hasText: 'connection' }).waitFor()
            await stays('offline')
            await page.context().setOffline(false)

            // Scrolled to the end, "Not now" is in reach and the title hasn't gone.
            const notNow = page.getByRole('button', { name: 'Not now' })
            await page.locator('.auth-save .auth-card').evaluate((card) => { card.scrollTop = card.scrollHeight })
            const title = await rect(page.locator('#auth-save-title'))
            const sheet = await rect(page.locator('.auth-save .auth-card'))
            assert.ok(title.top >= sheet.top && title.bottom <= sheet.bottom, `${at}: the title scrolled away`)
            if (!email) await notNow.click({ trial: true })
            await tap(page, 'Not now')
            await page.locator('.auth-save').waitFor({ state: 'detached' })
          }
        })
      }
    }

    // The second login refused too, in either order: announced again, with the one message between the two.
    for (const order of [['Apple', 'Google'], ['Google', 'Apple']]) {
      await withApp({ account: 'guest' }, async (page) => {
        await page.locator('.tabs-dock button').last().click()
        await openSheet(page)
        for (const name of order) {
          await tap(page, `Continue with ${name}`)
          await page.locator('.auth-oauth button:not(:disabled)').first().waitFor()
          // Not measured before this: the browser's own error sits under the buttons, where a phone has none.
          await watchAnnouncements(page)
          await refuse(page)
          await page.getByRole('button', { name: `Sign in with ${name}` }).waitFor()
          await assertAnnounced(page, order.join(', then '))
        }
        assert.equal((await shown(page)).length, 1)
        const [apple, note, google] = await Promise.all(['.auth-oauth .apple', '.auth-taken p', '.auth-oauth .google'].map((selector) => rect(page.locator(selector))))
        assert.ok(note.top > apple.bottom && note.bottom < google.top)
      })
    }
  },
  "63 provider buttons: the email button's height, centred, and Apple's logo as tall as its button (#482)": async () => {
    for (const account of ['signed-out', 'guest']) {
      await withApp({ account }, async (page) => {
        if (account === 'guest') {
          await page.locator('.tabs-dock button').last().click()
          await page.getByRole('button', { name: /^Save your account/ }).first().click()
          await page.locator('.auth-save').waitFor()
        }
        for (const size of [{ width: 375, height: 667 }, { width: 430, height: 932 }]) for (const textScale of [87.5, 100, 130, 150]) {
          await page.setViewportSize(size)
          const [apple, google, email] = await page.evaluate((px) => {
            document.documentElement.style.fontSize = `${px}px`
            return [...document.querySelectorAll('.btn.oauth')].map((button) => {
              const box = button.getBoundingClientRect()
              const logo = button.querySelector('.oauth-logo')?.getBoundingClientRect()
              const words = document.createRange()
              words.selectNodeContents(button.querySelector('.oauth-title') ?? button)
              const right = box.right - Math.max(...[...words.getClientRects()].map((line) => line.right))
              return { height: box.height, width: box.width, right, logo: logo && { left: logo.left - box.left, height: logo.height } }
            })
          }, 16 * textScale / 100)
          const at = `${account} ${size.width}px ${textScale}%`
          for (const button of apple.logo ? [apple, google] : [google]) {
            assert.ok(Math.abs(button.height - email.height) < 0.2, `${at}: ${button.height}px against ${email.height}px`)
            assert.ok(button.right >= button.width * 0.08, `${at}: ${button.right}px after the title`)
          }
          assert.ok(Math.abs(google.logo.left - google.right) < 1, `${at}: Google is off centre`)
          if (!apple.logo) continue // Not fetched here: the build has already said so.
          assert.ok(Math.abs(apple.logo.height - apple.height) < 0.2, `${at}: the logo is ${apple.logo.height}px in ${apple.height}px`)
          // Apple's file has 7.75 of its 44 units empty before the logo.
          assert.ok(Math.abs(apple.logo.left + (apple.height * 7.75) / 44 - apple.right) < 1, `${at}: Apple is off centre`)
        }
      })
    }
  },
}

let failed = 0
// `npm run harness:check -- 31 33` runs just those, and `-- plan` the checks with "plan" in their name.
const wanted = process.argv.slice(2)
const running = Object.entries(checks).filter(([name]) => wanted.length === 0 || wanted.some((asked) => (/^\d+$/.test(asked) ? name.split(' ')[0] === asked : name.includes(asked))))
for (const [name, check] of running) {
  try {
    await check()
    console.log(`HARNESS_CHECK PASS ${name}`)
  } catch (error) {
    failed++
    console.log(`HARNESS_CHECK FAIL ${name}\n  ${error.message.replaceAll('\n', '\n  ')}`)
  }
}
console.log(failed ? `HARNESS_CHECK ${failed} failed` : `HARNESS_CHECK ${wanted.length ? '' : 'all '}${running.length} passed`)
process.exitCode = failed ? 1 : 0
