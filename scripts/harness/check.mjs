/**
 * `npm run harness:check`: proves each harness state in Chromium and prints a
 * line per check (docs/RENDER_HARNESS.md). Needs Playwright, so it isn't part
 * of `npm test`.
 */
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { FREE_WINE_LIMIT, FREE_WISHLIST_LIMIT, PRO_CONFIG } from '../../src/config.ts'
import { ACCOUNTS, APP_VERSION_FILE, BACKEND, createBackend, NOW, SECOND_USER_ID, USER_ID } from './backend.mjs'
import { assertClearOfTabBar, assertTheme, closeBrowser, expireSession, finishSignIn, isAccountData, isUnderTabBar, openApp, openedInBrowser, openPaywall, showToast, TAB_BAR_PX } from './index.mjs'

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

/**
 * The welcome screen with a saved account that ran out, without signal. No
 * launch leads here any more: a saved account opens its cellar (the offline opening checks).
 * These checks keep the screen's own way back safe, for a session that turns up
 * while it is open, so this puts one in the storage of a phone that had none.
 */
async function welcomeWithSaved(page) {
  await expireSession(page)
  const [key, saved] = await page.evaluate(() => {
    const name = Object.keys(localStorage).find((stored) => stored.endsWith('-auth-token'))
    const value = localStorage.getItem(name)
    localStorage.removeItem(name)
    return [name, value]
  })
  await page.context().setOffline(true)
  await page.reload()
  await page.locator('.auth-choices').waitFor()
  await page.evaluate(([name, value]) => localStorage.setItem(name, value), [key, saved])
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
    // The code form counts down on its button, and the button that was tapped says it is busy.
    if (control && !/^(Please wait|Connecting)…$/.test(control.innerText) && control.innerText.replace(/\d+/, '') !== label.replace(/\d+/, '')) found.add(`${label} -> ${control.innerText || control.name}`)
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

/** Every request for account data from now on, in order (`GET /rest/v1/wines`), with the body for a write. */
function recordData(page) {
  const sent = []
  page.on('request', (request) => {
    if (request.method() !== 'OPTIONS' && isAccountData(request.url())) sent.push({ what: `${request.method()} ${new URL(request.url()).pathname}`, url: request.url(), body: request.postData() })
  })
  return sent
}
const whatOf = (sent) => sent.map(({ what }) => what)

/** From the next load on: when the first wine showed, and every welcome screen, example cellar, first-run sheet and offline line that was ever drawn. */
const watchLaunch = (page) => page.addInitScript(() => {
  const began = performance.now()
  window.launch = { wines: null, seen: [] }
  const signs = ['.auth-welcome', '.auth-choices', '.cellar-example', '.user-guide', '.taste-quiz', '.taste-quiz-prompt:not(.guest-save-cellar)', '.ranking-onboarding', '[aria-labelledby="upload-local-title"]', '.cellar-load-error']
  new MutationObserver(() => {
    if (window.launch.wines === null && document.querySelector('.wine-list .wine-name')) window.launch.wines = performance.now() - began
    for (const sign of signs) if (document.querySelector(sign) && !window.launch.seen.includes(sign)) window.launch.seen.push(sign)
  }).observe(document, { childList: true, subtree: true })
})
const launchOf = (page) => page.evaluate(() => window.launch)

/** Opened an hour or more later: without signal, or with the server failing once `fail` has run. */
async function reopenLater(page, fail = null) {
  await expireSession(page)
  if (fail) fail()
  else await page.context().setOffline(true)
  await page.reload()
  // A server that never answers is told apart from a slow one after about nine seconds.
  await page.locator('.cellar-load-error').waitFor({ timeout: 13_000 })
}
const UNREACHABLE_CELLAR = "Couldn't reach your account. Showing the wines saved on this phone."
const NO_COPY = "Your cellar will show when you're back online."
const NEEDS_CONNECTION = 'Connect to the internet to do this.'
const outbox = (page, userId = USER_ID) => page.evaluate((id) => JSON.parse(localStorage.getItem(`decanti.cellar-outbox.v1.${id}`) ?? '[]').map((entry) => `${entry.op} ${entry.wine?.name ?? entry.id}`), userId)
/** What a finger gets on the cellar: each control above the list has to be 44px tall where
 *  a tap lands on it (not its box, which a clipped or covered tap layer overstates). */
async function shortTaps(page) {
  return page.evaluate(() => {
    const parts = ['.load-error-retry', '.limit-banner .btn', '.cellar-segment-btn', '.cellar-search-input', '.cellar-sort-trigger--bar', '.cellar-chip', '.cellar-summary-item', '.cellar-summary-limit']
    const small = parts.flatMap((part) => [...document.querySelectorAll(part)].flatMap((element) => {
      const box = element.getBoundingClientRect()
      const x = box.left + Math.min(box.width / 2, 30)
      // Running off the side of the chip row, or a top wine the free counter has
      // squeezed to no width at all (as on main).
      if (box.right > innerWidth || box.width < 1) return []
      const hit = (y) => element.contains(document.elementFromPoint(x, y))
      let top = box.top + box.height / 2
      let bottom = top
      if (hit(top)) {
        while (hit(top - 0.1)) top -= 0.1
        while (hit(bottom + 0.1)) bottom += 0.1
      }
      // Hit testing snaps a box on a fraction of a pixel, so a 44px one can read 43.7.
      return bottom - top < 43.5 ? [`${part} "${element.textContent}" is ${(bottom - top).toFixed(1)}px to tap`] : []
    }))
    // The tabs keep every point of their 44px: no tap area from the row below reaches in.
    for (const tab of document.querySelectorAll('.cellar-segment-btn')) {
      const box = tab.getBoundingClientRect()
      const taken = []
      // Clear of the seam between the two tabs, which snaps to either.
      for (let x = box.left + 1.5; x <= box.right - 1.5; x += 1) {
        for (const y of [box.top + 0.6, box.bottom - 1.4, box.bottom - 0.6]) {
          const got = document.elementFromPoint(x, y)
          // The segment behind a rounded corner does nothing when tapped.
          if (!tab.contains(got) && got !== tab.parentElement) taken.push(got?.className || got?.tagName)
        }
      }
      if (taken.length) small.push(`the tab "${tab.textContent}" loses ${taken.length} edge points to ${[...new Set(taken)].join(', ')}`)
    }
    // Aiming at the top wine and landing just low must not open a sales sheet.
    const best = document.querySelector('.cellar-summary-best')
    const upgrade = document.querySelector('.limit-banner .btn')
    if (best && upgrade) {
      const words = document.createRange()
      words.selectNodeContents(best)
      const text = words.getBoundingClientRect()
      const box = best.getBoundingClientRect()
      for (let x = box.left + 1; x < box.right; x += 3) {
        if (upgrade.contains(document.elementFromPoint(x, text.bottom + 8))) {
          small.push('a tap just under the top wine lands on Upgrade')
          break
        }
      }
    }
    return small
  })
}

const looks = ['375x667', '430x932'].flatMap((size) => ['red', 'white'].flatMap((theme) => (size === '375x667' ? [100, 150] : [100]).map((textScale) => ({ size, theme, textScale }))))
const tab = (page, name) => page.locator('.tabs-dock button').filter({ hasText: name }).evaluate((button) => button.click())

/** Opens the form to type a wine in, and types its name. */
async function typeWine(page, name) {
  await page.locator('.tab-fab, .tabs-dock button').filter({ hasText: 'Add' }).first().evaluate((button) => button.click())
  await page.getByRole('button', { name: 'Type it in' }).click()
  await page.getByPlaceholder('e.g. Barolo Riserva').fill(name)
  await page.locator('.wine-form-modal .type-chips').getByText('Red', { exact: true }).click()
}
async function saveWine(page) {
  await page.locator('.wine-form-submit').click()
  await page.locator('.wine-form-modal').waitFor({ state: 'detached' })
  // The reveal of where it ranks.
  const reveal = page.locator('.rank-reveal-panel')
  if (await reveal.waitFor({ timeout: 700 }).then(() => true, () => false)) await reveal.getByRole('button').last().click()
  await tab(page, 'Cellar')
}
async function deleteWine(page, name) {
  await page.locator('.wine-name').filter({ hasText: name }).first().click()
  await page.getByRole('button', { name: new RegExp(`^Delete ${name}`) }).click()
  await page.getByRole('alertdialog').getByRole('button').first().click()
  await page.locator('.wine-detail-sheet').waitFor({ state: 'detached' })
}

/** The line about changes the account hasn't taken (#524). */
const UNSENT = /hasn't reached your account yet|haven't reached your account yet/
const unsentLine = (page) => page.locator('.cellar-load-error').filter({ hasText: UNSENT })
const unsentWords = (count) => (count === 1 ? "1 change hasn't reached your account yet. It's saved on this phone." : `${count} changes haven't reached your account yet. They're saved on this phone.`)
const expectUnsent = (page, count, timeout = 12_000) => page.locator('.cellar-load-error .load-error-message').getByText(unsentWords(count), { exact: true }).waitFor({ timeout })
const unsentGone = (page, timeout = 12_000) => unsentLine(page).waitFor({ state: 'detached', timeout })
const BUSY = { status: 503, body: { message: 'Service Unavailable' } }
/** Notes which wine and photo requests the app cancelled, and each time it says points were earned. */
const watchSends = (page) => page.evaluate(() => {
  window.cancelled = []
  const send = window.fetch
  window.fetch = (input, init) => {
    const what = /\/(wine-photos|wines)(?=\/|\?|$)/.exec(String(input))?.[1]
    if (what && init?.method === 'POST') init.signal?.addEventListener('abort', () => window.cancelled.push(what))
    return send(input, init)
  }
  window.pointsSaid = []
  const seen = new WeakSet()
  new MutationObserver(() => {
    for (const toast of document.querySelectorAll('.xp-toast')) {
      if (seen.has(toast) || !/point/i.test(toast.textContent)) continue
      seen.add(toast)
      window.pointsSaid.push(toast.textContent)
    }
  }).observe(document, { childList: true, subtree: true })
})
/** From the next load on: whether the unsent line was ever drawn, and what the screen reader's status said. */
const watchUnsent = (page) => page.addInitScript(() => {
  window.unsentSeen = false
  window.saidUnsent = []
  let last = ''
  new MutationObserver(() => {
    const now = [...document.querySelectorAll('.load-error-message')].some((line) => /reached your account yet/.test(line.textContent))
    if (now) window.unsentSeen = true
    const said = [...document.querySelectorAll('[role=status], [role=alert]')].map((region) => region.textContent).filter((words) => /reached your account yet/.test(words)).join('|')
    if (said && said !== last) window.saidUnsent.push(said)
    last = said
  }).observe(document, { childList: true, subtree: true, characterData: true })
})
/** Writes to the wines table: `refuse(name or id)` answers a try, and undefined lets it through. `arrived` has each one that did. */
function wineWrites(refuse) {
  const tries = []
  const arrived = []
  const take = (what, request) => {
    tries.push({ what, at: Date.now(), who: JSON.parse(Buffer.from(request.headers.authorization.split('.')[1], 'base64url')).sub })
    const settle = (answer) => {
      if (answer === undefined) arrived.push(what)
      return answer
    }
    const answer = refuse(what)
    return answer instanceof Promise ? answer.then(settle) : settle(answer)
  }
  return {
    tries,
    arrived,
    routes: {
      'POST /rest/v1/wines': (request) => take([request.body].flat().map((row) => row.name).join(), request),
      'DELETE /rest/v1/wines': (request) => take('removal', request),
    },
  }
}
/** Puts changes in the account's queue on the phone, as earlier failed saves left them. */
const fillOutbox = (page, names, photos = []) => page.evaluate(([key, cache, names, photos]) => {
  const model = JSON.parse(localStorage.getItem(cache))[0]
  localStorage.setItem(key, JSON.stringify(names.map((name, n) => ({ op: 'upsert', wine: { ...model, id: crypto.randomUUID(), name, photos }, queuedAt: n + 1 }))))
}, [`decanti.cellar-outbox.v1.${USER_ID}`, `decanti.cellar-cache.v1.${USER_ID}`, names, photos])
const hide = (page, hidden) => page.evaluate((state) => {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state })
  document.dispatchEvent(new Event('visibilitychange'))
}, hidden ? 'hidden' : 'visible')
const TINY_PHOTO = 'data:image/png;base64,iVBORw0KGgo='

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
 * the nth is made, and `answer(n, answer)` answers it (`scripts/harness/store.ts`).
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
  // A store that is never asked fails the check instead of hanging the run.
  const within = (n) => new Promise((resolve, reject) => {
    const limit = setTimeout(() => reject(new Error(`the store was never asked a ${n}. time`)), 20_000)
    void call(n).promise.then(() => resolve(clearTimeout(limit)))
  })
  return { asked: within, answer: (n, answer) => asked[n - 1].resolve(answer) }
}

/**
 * A member whose purchase the server missed (#525): it says free, at every free
 * limit, and this phone has the Pro plan saved from an earlier run. The page is
 * closed after `run`; nothing is reloaded yet.
 */
const missedMember = (options, run) => {
  const server = planServer('free')
  const route = server.routes[PROFILES]
  // The second person's reads are answered by their own backend.
  server.routes[PROFILES] = (request) => (Buffer.from(request.headers.authorization?.split('.')[1] ?? '', 'base64url').toString().includes(SECOND_USER_ID) ? undefined : route(request))
  const { extraRoutes, ...rest } = options
  return withApp({ account: 'free', emailAccount: 'free', store: true, routes: { ...server.routes, ...extraRoutes }, ...rest }, async (page) => {
    await page.evaluate(() => {
      const key = Object.keys(localStorage).find((name) => localStorage.getItem(name)?.includes('refresh_token'))
      window.sessionStorage.setItem('harness.first', JSON.stringify([key, localStorage.getItem(key)]))
    })
    // The first launch is over: it must neither end the plan saved here nor count as the store being asked.
    await page.waitForLoadState('networkidle')
    const store = await holdStoreChecks(page)
    await page.evaluate(([accountId, seenAt]) => {
      localStorage.setItem('decanti.pro.v1', 'active')
      localStorage.setItem('decanti.pro-plan.v1', JSON.stringify({ accountId, seenAt, paid: true, proUntil: null, unconfirmedSince: null, unconfirmedOpens: 0 }))
    }, [USER_ID, NOW])
    return run(page, store, server)
  })
}
/**
 * The app is handed the second person's session with no sign-out in between, as it
 * would be by another tab of this browser.
 */
const switchToSecondPerson = (page) => page.evaluate(async (backend) => {
  const key = Object.keys(localStorage).find((name) => localStorage.getItem(name)?.includes('refresh_token'))
  const session = await (await fetch(`${backend}/auth/v1/token?grant_type=password`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'someone@example.com', password: 'correct horse 9' }) })).json()
  localStorage.setItem(key, JSON.stringify(session))
  new BroadcastChannel(key).postMessage({ event: 'SIGNED_IN', session })
}, BACKEND)

/** And back: the session `missedMember` started with. */
const signInFirstPersonAgain = (page) => page.evaluate(() => {
  const [key, saved] = JSON.parse(window.sessionStorage.getItem('harness.first'))
  localStorage.setItem(key, saved)
  new BroadcastChannel(key).postMessage({ event: 'SIGNED_IN', session: JSON.parse(saved) })
})

/** Saves a wine already in the cellar, after which the app reads the profile again. */
async function favorite(page) {
  const read = page.waitForResponse((response) => response.request().method() === 'GET' && response.url().includes(PROFILES) && response.url().includes('referral_code'))
  await page.locator('.wine-list').getByRole('button', { name: /^(Unf|F)avorite / }).first().click()
  await read
  await later(500)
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

/** The free cap as the database keeps it (#564): the 20 wines it has can change, one more is refused. `busy` answers the next saves 503. */
function fullCellar() {
  const cap = { full: true, busy: 0, reject: null, refused: 0 }
  const writes = wineWrites(() => undefined)
  cap.arrived = writes.arrived
  cap.routes = {
    ...writes.routes,
    'POST /rest/v1/wines': (request) => {
      if (cap.busy > 0 && cap.busy--) return BUSY
      const rows = [request.body].flat()
      if (rows.some((row) => row.name === cap.reject)) return { status: 400, body: { code: '23514', message: 'new row violates check constraint' } }
      if (cap.full && rows.some((row) => row.status === 'tried' && !row.id.startsWith('22222222-0000'))) {
        cap.refused++
        return { status: 400, body: { code: 'P0001', message: 'Free cellar is full.' } }
      }
      return writes.routes['POST /rest/v1/wines'](request)
    },
  }
  return cap
}
const NAME_21 = 'Twenty First'
const wineCard = (page, name) => page.locator('.wine-list .wine-card').filter({ has: page.locator('.wine-name', { hasText: name }) })
/** Opens a `missedMember` page as Pro on the store's word. `window.said` has every toast from each load on. */
async function startMissed(page, store) {
  await watchForFree(page)
  await page.addInitScript(() => {
    window.said = []
    const seen = new WeakSet()
    new MutationObserver(() => {
      for (const toast of document.querySelectorAll('.toast, .xp-toast, .badge-toast')) {
        if (seen.has(toast)) continue
        seen.add(toast)
        window.said.push(toast.textContent)
      }
    }).observe(document, { childList: true, subtree: true })
  })
  await page.reload()
  await store.asked(1)
  store.answer(1, 'unconfirmed')
  await later(1500)
  await isPro(page)
}

/** When the nth store check was made. */
const askedAt = async (store, n) => {
  await store.asked(n)
  return Date.now()
}
/** A `free` account with nothing saved, or a `member` the server missed; the page's store checks are held either way. */
const withSilentStore = (who, options, run) => missedMember(options, async (page, store, server) => {
  if (who === 'free') await page.evaluate(() => ['decanti.pro.v1', 'decanti.pro-plan.v1'].forEach((key) => localStorage.removeItem(key)))
  return run(page, store, server)
})
const openProfile = (page) => page.getByRole('button', { name: 'Profile', exact: true }).evaluate((button) => button.click())
const rankingQuestion = (page) => page.getByRole('dialog', { name: 'Personalize your rankings' })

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
      assert.equal(await page.locator('.offline-banner').count(), 0, 'said once')
      await page.locator('.wine-name').first().click()
      await page.locator('.offline-banner').waitFor()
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
      await welcomeWithSaved(page)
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
        await welcomeWithSaved(page)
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
      await welcomeWithSaved(page)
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
      await welcomeWithSaved(page)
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
          await welcomeWithSaved(page)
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
        await welcomeWithSaved(page)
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
      await welcomeWithSaved(page)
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
        await welcomeWithSaved(page)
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
        await welcomeWithSaved(page)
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
      await welcomeWithSaved(page)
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
      // The look on its way or the next one, 5 seconds later, gets no answer for 8 seconds.
      assert.ok(Date.now() - quietAt < 14_500, `gone ${Date.now() - quietAt}ms after the server stopped answering`)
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
        await welcomeWithSaved(page)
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
      // A photo save brings the profile; until then there is no name to edit (#564).
      await page.context().route('**/storage/v1/object/public/**', (route) => route.fulfill({ status: 204 }))
      const png = await page.screenshot({ clip: { x: 0, y: 0, width: 8, height: 8 } })
      await page.locator('.account-panel input[type="file"]').setInputFiles({ name: 'me.png', mimeType: 'image/png', buffer: png })
      await page.getByText('Profile photo updated.').waitFor()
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
      await page.locator('.cellar-load-error').waitFor()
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
  '64 offline open: a guest, free and Pro account show every saved wine within 1.5 seconds, never the welcome screen, three times over, and send nothing (#452 B1, B3, B4, B7)': async () => {
    for (const look of looks) {
      await Promise.all(['guest', 'free', 'pro'].map((account) => withApp({ account, tabBar: 'ios', ...look }, async (page) => {
        const name = `${account} ${Object.values(look).join(' ')}`
        const cellar = await shownCellar(page)
        const copy = await savedCopy(page)
        await watchLaunch(page)
        const sent = recordData(page)
        await expireSession(page)
        await page.context().setOffline(true)
        for (let launch = 1; launch <= 3; launch++) {
          await page.reload()
          await page.locator('.wine-list .wine-name').first().waitFor()
          await page.locator('.cellar-load-error').filter({ hasText: OFFLINE_CELLAR }).waitFor()
          assert.deepEqual(await shownCellar(page), cellar, name)
          await later(3000)
          const { wines, seen } = await launchOf(page)
          assert.ok(wines < 1500, `${name}: ${Math.round(wines)}ms`)
          assert.deepEqual(seen, ['.cellar-load-error'], `${name}: nothing else was ever drawn`)
          assert.deepEqual([whatOf(sent), await savedCopy(page), await savedUser(page)], [[], copy, USER_ID], name)
        }
        for (const part of ['.cellar-load-error p', '.cellar-load-error button']) await assertClearOfTabBar(page.locator(part).first())
        assert.equal(await page.locator('.offline-banner').count(), 0, `${name}: one message, not two`)
      })))
    }
  },
  '65 connected but out of reach: the same within 4 seconds on a 503, a 429, a proxy page and no answer; a working launch shows neither (#452 B2, B4, B7)': async () => {
    const failures = { 503: { status: 503, body: {} }, 429: { status: 429, body: { message: 'Too many requests' } }, 'a proxy page': { status: 403, body: '<html>Sign in to the Wi-Fi</html>' }, dropped: null, hung: 'hung' }
    for (const account of ['guest', 'free', 'pro']) {
      await Promise.all(Object.entries(failures).map(([name, failure]) => {
        let down = false
        const fail = () => (!down ? undefined : failure === 'hung' ? new Promise(() => {}) : failure)
        // Everything on that network fails, not only signing in.
        const routes = Object.fromEntries([SETTINGS, TOKEN, PROFILES, '/rest/v1/wines'].map((path) => [path, fail]))
        return withApp({ account, routes }, async (page) => {
          const cellar = await shownCellar(page)
          await watchLaunch(page)
          const sent = recordData(page)
          await reopenLater(page, () => { down = true })
          await page.locator('.cellar-load-error').filter({ hasText: UNREACHABLE_CELLAR }).waitFor()
          await page.locator('.wine-list .wine-name').first().waitFor()
          const { wines, seen } = await launchOf(page)
          assert.ok(wines < 4000, `${account}, ${name}: ${Math.round(wines)}ms`)
          assert.deepEqual(seen, ['.cellar-load-error'])
          assert.deepEqual(await shownCellar(page), cellar)
          await later(6000)
          assert.deepEqual([whatOf(sent), await savedUser(page)], [[], USER_ID], `${account}, ${name}`)
        })
      }))
      // The token still good, but nothing answers for the account.
      let hung = false
      const hang = () => (hung ? new Promise(() => {}) : undefined)
      await withApp({ account, routes: Object.fromEntries([SETTINGS, TOKEN, PROFILES, '/rest/v1/wines'].map((path) => [path, hang])) }, async (page) => {
        const cellar = await shownCellar(page)
        await watchLaunch(page)
        hung = true
        await page.reload()
        await page.locator('.cellar-load-error').filter({ hasText: UNREACHABLE_CELLAR }).waitFor()
        const { wines, seen } = await launchOf(page)
        assert.ok(wines < 4000, `${account}, good token: ${Math.round(wines)}ms`)
        assert.deepEqual(seen, ['.cellar-load-error'])
        assert.deepEqual(await shownCellar(page), cellar)
      })
      // Working: with a good token and one that ran out, even with a renewal that takes a second.
      for (const expired of [false, true]) {
        const { session } = createBackend({ account })
        await withApp({ account, routes: { [TOKEN]: async () => (await later(1000), { status: 200, body: session() }) } }, async (page) => {
          const cellar = await shownCellar(page)
          await watchLaunch(page)
          if (expired) await expireSession(page)
          await page.reload()
          await page.locator('.wine-list .wine-name').first().waitFor()
          await later(3000)
          assert.deepEqual((await launchOf(page)).seen, [], `${account}: a working launch looks as before`)
          assert.deepEqual(await shownCellar(page), cellar)
        })
      }
    }
  },
  '66 no copy on the phone: said plainly, with no example cellar, counts or "nothing yet"; a cellar that is really empty shows its usual start (#452 B5)': async () => {
    await Promise.all(looks.map((look) => withApp({ account: 'free', tabBar: 'ios', ...look }, async (page) => {
      const name = Object.values(look).join(' ')
      await watchLaunch(page)
      await page.evaluate(() => addEventListener('pagehide', () => { for (const key of Object.keys(localStorage)) if (key.includes('cellar-cache')) localStorage.removeItem(key) }))
      await reopenLater(page)
      await page.locator('.cellar-load-error').filter({ hasText: NO_COPY }).waitFor()
      for (const segment of [0, 1]) {
        await page.locator('.cellar-segment-btn').nth(segment).click()
        assert.deepEqual(await segments(page), ['Tried', 'Want to try'], name)
        assert.doesNotMatch(await text(page), /nothing|first wine|\b0 wines|example/i, name)
      }
      await tab(page, 'Stats')
      await page.getByText(NO_COPY).waitFor()
      assert.deepEqual((await launchOf(page)).seen, ['.cellar-load-error'], name)
      assert.equal(await savedCopy(page), null, 'an unknown cellar is not saved as an empty one')
    })))
    await withApp({ account: 'signed-out' }, async (page) => {
      await tap(page, WAYS_IN[2])
      await page.locator('.tabs-dock').waitFor()
      const close = page.getByRole('button', { name: /^(Close|Skip|Not now)/ })
      await later(1500)
      if (await close.count()) await close.first().click()
      assert.equal(await savedCopy(page), '[]')
      const online = await page.locator('.content').innerText()
      await reopenLater(page)
      await page.locator('.cellar-load-error').filter({ hasText: OFFLINE_CELLAR }).waitFor()
      const offline = (await page.locator('.content').innerText()).replace(OFFLINE_CELLAR, '').replace('Try again', '')
      assert.equal(offline.replace(/\s+/g, ' ').trim(), online.replace(/\s+/g, ' ').trim(), 'the same start as online')
    })
  },
  '67 added, edited, rated, "Had it again" and deleted offline: each survives a force-close and reaches the account once, in order, with the screen left alone (#452 B6, B13, B14, B15)': async () => {
    await Promise.all(['offline', 'unreachable'].map(async (how) => {
      let down = false
      const fail = () => (down ? { status: 503, body: {} } : undefined)
      await withApp({ account: 'pro', routes: { [SETTINGS]: fail, [TOKEN]: fail } }, async (page) => {
        await reopenLater(page, how === 'offline' ? null : () => { down = true })
        const sent = recordData(page)
        await typeWine(page, 'Offline Gamay')
        await saveWine(page)
        await page.locator('.wine-name').filter({ hasText: 'Offline Gamay' }).waitFor()
        await page.reload()
        await page.locator('.wine-name').filter({ hasText: 'Offline Gamay' }).waitFor()
        assert.deepEqual(await outbox(page), ['upsert Offline Gamay'])
        await deleteWine(page, 'Whispering Angel')
        await page.locator('.wine-name').filter({ hasText: 'Catena Malbec' }).click()
        await page.getByRole('button', { name: 'Had it again' }).click()
        await later(500)
        await page.keyboard.press('Escape')
        await page.locator('.wine-detail-sheet').waitFor({ state: 'detached' })
        await page.locator('.wine-name').filter({ hasText: 'Meiomi' }).click()
        await page.locator('.wine-detail-edit').click()
        await page.getByPlaceholder('e.g. Barolo Riserva').fill('Meiomi Coastal')
        await saveWine(page)
        await page.reload()
        await page.locator('.cellar-load-error').waitFor()
        assert.deepEqual((await outbox(page)).sort(), ['delete 22222222-0000-4000-8000-000000000002', 'upsert Catena Malbec', 'upsert Meiomi Coastal', 'upsert Offline Gamay'])
        const names = await page.locator('.wine-name').allInnerTexts()
        assert.ok(names.some((name) => name.includes('Meiomi Coastal')) && !names.some((name) => name.includes('Whispering Angel')))
        // Search, filter and sort work as usual.
        await page.getByPlaceholder('Search your cellar').fill('gamay')
        await page.waitForFunction(() => document.querySelectorAll('.wine-list .wine-name').length === 1)
        await page.getByPlaceholder('Search your cellar').fill('')
        await later(15_000)
        assert.deepEqual(whatOf(sent), [], `${how}: nothing sent, however long it takes`)

        // Back, with a wine half typed: it stays, and the queue goes up first.
        await typeWine(page, 'Half typed')
        down = false
        const back = Date.now()
        await page.context().setOffline(false)
        while ((await outbox(page)).length) {
          assert.ok(Date.now() - back < 60_000, `${how}: not sent within a minute`)
          await later(200)
        }
        await later(2500)
        assert.equal(await page.getByPlaceholder('e.g. Barolo Riserva').inputValue(), 'Half typed')
        const order = whatOf(sent)
        const writes = sent.filter(({ what }) => /^(POST|DELETE) \/rest\/v1\/wines/.test(what))
        assert.equal(writes.length, 4, `${how}: each once: ${order}`)
        const cellarRead = order.findIndex((what) => what === 'GET /rest/v1/wines')
        const lastWrite = order.findLastIndex((what) => /^(POST|DELETE) \/rest\/v1\/wines/.test(what))
        assert.match(sent[0].url, /profiles.*progress_generation/, `the reset check is first: ${sent.map(({ url }) => url.split('/v1/')[1])}`)
        assert.ok(lastWrite < cellarRead, `${how}: the cellar is read after the queue: ${order}`)
        const profileRead = sent.findIndex(({ url }) => url.includes('/profiles') && url.includes('referral_code'))
        assert.ok(profileRead > cellarRead, `${how}: the profile after the cellar: ${order}`)
        await page.locator('.wine-form-modal').getByRole('button', { name: 'Close' }).click()
        if (await page.getByRole('alertdialog').count()) await page.getByRole('alertdialog').getByRole('button').first().click()
        await page.reload()
        await page.locator('.wine-list .wine-name').first().waitFor()
        await tab(page, 'Cellar')
        assert.equal(await page.locator('.cellar-load-error').count(), 0)
        const final = await page.locator('.wine-name').allInnerTexts()
        assert.equal(final.filter((name) => name.includes('Offline Gamay')).length, 1)
        assert.ok(!final.some((name) => name.includes('Whispering Angel')), 'deleted stays deleted')
        assert.deepEqual(await segments(page), ['Tried (24)', 'Want to try (8)'])
      })
    }))
    // A load that fails after reconnecting keeps the saved wines on screen, and the place on it.
    let broken = false
    await withApp({ account: 'pro', routes: { 'GET /rest/v1/wines': () => (broken ? DOWN : undefined) } }, async (page) => {
      const cellar = await shownCellar(page)
      await reopenLater(page)
      broken = true
      await page.context().setOffline(false)
      await page.locator('.cellar-load-error').filter({ hasText: UNREACHABLE_CELLAR }).waitFor({ timeout: 40_000 })
      assert.deepEqual(await shownCellar(page), cellar)
      broken = false
      await page.locator('.cellar-load-error').getByRole('button', { name: 'Try again' }).click()
      await page.locator('.cellar-load-error').waitFor({ state: 'detached' })
    })
    // In Chromium, and as in an iPhone's web view, which doesn't keep the place by itself.
    for (const anchors of [true, false]) await withApp({ account: 'pro' }, async (page) => {
      if (!anchors) {
        await page.addInitScript(() => {
          const supports = CSS.supports.bind(CSS)
          CSS.supports = (...asked) => asked[0] !== 'overflow-anchor' && supports(...asked)
          document.addEventListener('DOMContentLoaded', () => document.head.append(Object.assign(document.createElement('style'), { textContent: '* { overflow-anchor: none !important }' })))
        })
      }
      await reopenLater(page)
      const target = page.locator('.wine-list .wine-name').nth(12)
      await target.scrollIntoViewIfNeeded()
      const before = (await target.boundingBox()).y
      await page.context().setOffline(false)
      await page.locator('.cellar-load-error').waitFor({ state: 'detached', timeout: 60_000 })
      await later(1500)
      assert.ok(Math.abs((await target.boundingBox()).y - before) < 2, `the list moved ${(await target.boundingBox()).y - before}px`)
    })
    // "Try again" brings the account back at once, without waiting for the next look.
    let down = false
    const fail = () => (down ? { status: 503, body: {} } : undefined)
    await withApp({ account: 'free', routes: { [SETTINGS]: fail, [TOKEN]: fail } }, async (page) => {
      await reopenLater(page, () => { down = true })
      await later(20_000)
      down = false
      const start = Date.now()
      await page.locator('.cellar-load-error').getByRole('button', { name: /Try/ }).click()
      await page.locator('.cellar-load-error').waitFor({ state: 'detached', timeout: 20_000 })
      assert.ok(Date.now() - start < 12_000, `${Date.now() - start}ms`)
    })
  },
  '68 the token runs out while the app is open: nothing is sent whatever is tapped, and it goes on once renewed (#452 B7)': async () => {
    await Promise.all(['guest', 'free', 'pro'].map(async (account) => {
      let down = false
      const fail = () => (down ? { status: 503, body: {} } : undefined)
      await withApp({ account, routes: { [SETTINGS]: fail, [TOKEN]: fail } }, async (page) => {
        const cellar = await shownCellar(page)
        const saved = await savedRefreshToken(page)
        down = true
        const sent = recordData(page)
        await skipAhead(page, 25 * 3_600_000)
        await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
        // At once, before the app has noticed.
        await deleteWine(page, 'Barolo Riserva')
        await page.locator('.cellar-load-error').filter({ hasText: UNREACHABLE_CELLAR }).waitFor({ timeout: 45_000 })
        for (const name of ['Social', 'Add', 'Stats', 'More', 'Cellar']) {
          await tab(page, name)
          await later(300)
        }
        await page.evaluate(() => { for (const name of ['focus', 'online']) dispatchEvent(new Event(name)) })
        // auth-js gives up a renewal after 30 seconds, and supabase-js then falls back to the public key.
        await later(35_000)
        assert.deepEqual([whatOf(sent), await savedRefreshToken(page), await savedUser(page)], [[], saved, USER_ID], account)
        assert.deepEqual(await outbox(page), ['delete 22222222-0000-4000-8000-000000000001'])
        assert.equal((await segments(page))[0], cellar.counts[0].replace(/\d+/, (n) => n - 1))
        down = false
        await page.locator('.cellar-load-error').waitFor({ state: 'detached', timeout: 60_000 })
        await later(1000)
        assert.deepEqual([await outbox(page), whatOf(sent).filter((what) => what.startsWith('DELETE'))], [[], ['DELETE /rest/v1/wines']], account)
      })
    }))
  },
  '69 what needs a connection says so, sends nothing and clears nothing; Social and notifications never say there is nobody; a scan offers the basic one (#452 B8, B9, B10, B12)': async () => {
    const refused = async (page, press) => {
      await press()
      await page.locator('.toast').filter({ hasText: NEEDS_CONNECTION }).waitFor()
      await page.locator('.toast').getByRole('button', { name: 'Dismiss' }).click()
      await page.locator('.toast').waitFor({ state: 'detached' })
    }
    await Promise.all(['offline', 'unreachable'].flatMap((how) => ['guest', 'free', 'pro'].map(async (account) => {
      let down = false
      const fail = () => (down ? { status: 503, body: {} } : undefined)
      await withApp({ account, routes: { [SETTINGS]: fail, [TOKEN]: fail } }, async (page) => {
        const name = `${account}, ${how}`
        await watchLaunch(page)
        const sent = recordData(page)
        await reopenLater(page, how === 'offline' ? null : () => { down = true })
        if (account === 'guest') {
          await refused(page, () => tap(page, 'Save account'))
        } else {
          await tab(page, 'Social')
          await page.getByText("Connect to the internet to see your friends and what they're drinking.").waitFor()
          await page.getByRole('button', { name: 'Notifications' }).click()
          await page.getByText('Connect to the internet to see your notifications.').waitFor()
          assert.doesNotMatch(await text(page), /no friends|no activity|no notifications|all caught up/i, name)
          await page.keyboard.press('Escape')
        }
        await tab(page, 'Cellar')
        await refused(page, () => page.locator('.cellar-share-top button').click())
        // Sharing one wine, from its sheet.
        if (account === 'pro') {
          await page.locator('.wine-name').first().click()
          await page.locator('.wine-detail-sheet').getByRole('button', { name: /share/i }).first().click()
          await later(500)
          await refused(page, () => page.locator('.share-destination-btn').first().click())
          await page.reload()
          await page.locator('.cellar-load-error').waitFor()
        }
        // A scan that can't connect offers the one on the phone, and says nothing about signing in.
        if (account !== 'free') {
          await page.locator('.tabs-dock button').filter({ hasText: 'Add' }).evaluate((button) => button.click())
          await page.getByRole('button', { name: 'Type it in' }).click()
          const photo = await page.screenshot()
          await page.locator('.wine-form-modal input[type=file]').first().setInputFiles({ name: 'label.png', mimeType: 'image/png', buffer: photo })
          const card = page.locator('.scan-failed-card')
          await card.waitFor({ timeout: 20_000 })
          assert.match(await card.innerText(), how === 'offline' ? /You're offline[^]*Use basic scan/ : /Couldn't connect[^]*Use basic scan/, name)
          assert.doesNotMatch(await page.locator('.wine-form-modal').innerText(), /sign in/i, name)
          await page.reload()
          await page.locator('.cellar-load-error').waitFor()
        }
        // Buying, restoring and a promo code.
        if (account === 'free') {
          await page.locator('.limit-banner').getByRole('button', { name: 'Upgrade' }).click()
          const sheet = page.locator('.pro-paywall')
          await refused(page, () => sheet.locator('.pro-paywall-cta').click())
          await refused(page, () => sheet.getByRole('button', { name: 'Restore purchases' }).click())
          assert.equal(await sheet.locator('.form-error').count(), 0, name)
          await sheet.getByRole('button', { name: 'Promo code' }).click()
          if (!(await page.locator('.sub-code-row').count())) await page.locator('.content').getByRole('button', { name: 'Promo code' }).click()
          await page.getByLabel('Promo code').fill('SOMECODE')
          await refused(page, () => page.getByRole('button', { name: 'Redeem' }).click())
          assert.equal(await page.getByLabel('Promo code').inputValue(), 'SOMECODE', `${name}: the code stays`)
          await page.reload()
          await page.locator('.cellar-load-error').waitFor()
        }
        await tab(page, 'More')
        await later(300)
        if (account !== 'guest') {
          await page.locator('.content button').filter({ hasText: 'Edit profile' }).click()
          // Started without the account, the name was never read: nothing to edit or save (#564). Read first, then offline: 114.
          assert.equal(await page.getByLabel('Display name').inputValue(), '', name)
          assert.equal(await page.locator('.account-hero-name').count(), 0, `${name}: no made-up name`)
          // Faded, and a tap still says why: Playwright won't click what reads as disabled unless forced.
          const save = page.getByRole('button', { name: 'Save name' })
          assert.ok(await save.isDisabled(), name)
          await refused(page, () => save.click({ force: true }))
          await refused(page, () => tap(page, 'Add photo'))
          await refused(page, () => tap(page, 'Delete account'))
          assert.equal(await page.getByRole('button', { name: 'Delete forever' }).count(), 0, `${name}: nothing to confirm yet`)
          await tab(page, 'Cellar')
          await tab(page, 'More')
          await later(300)
          if (await page.getByRole('button', { name: 'More', exact: true }).first().isVisible() && await page.getByRole('heading', { name: /Edit profile/ }).count()) await page.getByRole('button', { name: 'More', exact: true }).first().click()
          await page.locator('.content button').filter({ hasText: 'Notifications' }).click()
          await page.getByText('Connect to the internet to see and change these.').waitFor()
        }
        assert.deepEqual([whatOf(sent), await savedUser(page)], [[], USER_ID], name)
        assert.deepEqual((await launchOf(page)).seen, ['.cellar-load-error'], `${name}: no guide, quiz, ranking question or upload offer`)
      })
    })))
  },
  '70 limits offline: wines waiting count towards a free cellar, and Pro past 20 can still add, with no free sign (#452 B11)': async () => {
    await withApp({ account: 'guest' }, async (page) => {
      await reopenLater(page)
      for (let n = 4; n <= FREE_WINE_LIMIT; n++) {
        await typeWine(page, `Queued ${n}`)
        await saveWine(page)
      }
      assert.deepEqual([(await segments(page))[0], (await outbox(page)).length], [`Tried (${FREE_WINE_LIMIT})`, FREE_WINE_LIMIT - 3])
      await page.locator('.limit-banner').first().waitFor()
      await page.locator('.tabs-dock button').filter({ hasText: 'Add' }).evaluate((button) => button.click())
      await page.getByRole('button', { name: 'Type it in' }).click()
      await page.locator('.pro-paywall').waitFor()
    })
    await withApp({ account: 'pro' }, async (page) => {
      await watchForFree(page)
      await reopenLater(page)
      const { plan } = await savedPlan(page)
      assert.deepEqual([plan.unconfirmedOpens, typeof plan.unconfirmedSince], [1, 'number'], 'counted as an open that could not confirm the plan')
      await typeWine(page, 'Twenty-fifth')
      await saveWine(page)
      assert.equal((await segments(page))[0], 'Tried (25)')
      await assertNeverFree(page)
    })
  },
  '71 a dead guest: the welcome screen says so once nothing is open, and the next account is offered every wine until it answers (#452 B16)': async () => {
    const GONE = "We couldn't reopen your guest account. Your wines are still on this phone. Sign in or try Decanti and we'll offer to bring them over."
    await Promise.all(['email', 'guest'].map(async (next) => {
      let dead = false
      const routes = renewing(() => (dead ? DEAD : undefined))
      if (next === 'guest') {
        routes[SIGN_UP] = () => {
          const session = createBackend({ account: 'signed-out', userId: SECOND_USER_ID }).session()
          return { status: 200, body: { ...session, user: { ...session.user, email: '', is_anonymous: true, app_metadata: {} } } }
        }
      }
      await withApp({ account: 'guest', emailAccount: 'signed-out', routes }, async (page) => {
        await reopenLater(page)
        await typeWine(page, 'Offline Gamay')
        await saveWine(page)
        await typeWine(page, 'Half typed')
        const sent = recordData(page)
        dead = true
        await page.context().setOffline(false)
        await page.waitForFunction(() => !Object.keys(localStorage).some((name) => name.endsWith('-auth-token')), undefined, { timeout: 60_000 })
        await later(1500)
        assert.equal(await page.getByPlaceholder('e.g. Barolo Riserva').inputValue(), 'Half typed', 'the open form stays')
        await page.locator('.wine-form-submit').click()
        await page.locator('.rank-reveal-panel').getByRole('button').last().click()
        await page.locator('.auth-choices').waitFor({ timeout: 8000 })
        assert.equal(await notice(page), GONE)
        assert.deepEqual(whatOf(sent), [])
        await page.reload()
        await page.locator('.auth-notice p').waitFor()
        assert.equal(await notice(page), GONE, 'still said after a relaunch')
        if (next === 'email') {
          await fillEmail(page)
          await submit(page)
        } else await tap(page, WAYS_IN[2])
        const offer = page.getByRole('dialog', { name: 'Bring your wines with you?' })
        await offer.waitFor({ timeout: 15_000 })
        assert.match(await offer.innerText(), /\b6\b/, 'the 4 saved wines and both added offline')
        await page.reload()
        await offer.waitFor({ timeout: 15_000 })
        if (next === 'email') {
          await offer.getByRole('button', { name: /^(Add|Bring|Upload)/ }).first().click()
          await offer.waitFor({ state: 'detached' })
          await page.waitForFunction(() => /Tried \(5\)/.test(document.body.innerText))
          assert.deepEqual(await segments(page), ['Tried (5)', 'Want to try (1)'])
        } else {
          await offer.getByRole('button', { name: 'Not now' }).click()
          await offer.waitFor({ state: 'detached' })
        }
        await page.reload()
        await page.locator('.tabs-dock').waitFor()
        await later(2500)
        assert.equal(await offer.count(), 0, 'answered')
      })
    }))
  },
  '72 a signed-in account that ran out: said plainly, and what was queued goes up only when the same account signs in again (#452 B17, B19)': async () => {
    await Promise.all([false, true].flatMap((queued) => [false, true].map(async (other) => {
      let dead = false
      const routes = renewing(() => (dead ? DEAD : undefined))
      const { session } = createBackend({ account: 'free' })
      if (!other) routes[TOKEN] = ({ url, body }) => (url.searchParams.get('grant_type') === 'password' ? { status: 200, body: session() } : dead && body.refresh_token ? DEAD : undefined)
      await withApp({ account: 'free', emailAccount: other ? 'signed-out' : null, routes }, async (page) => {
        await reopenLater(page)
        if (queued) await deleteWine(page, 'Whispering Angel')
        const sent = recordData(page)
        dead = true
        await page.context().setOffline(false)
        await page.locator('.auth-notice p').waitFor({ timeout: 60_000 })
        assert.equal(await notice(page), queued
          ? 'Your sign-in ran out. Sign in again. Changes you made offline are saved on this phone and are sent when you sign back in to this account.'
          : 'Your sign-in ran out. Sign in again.')
        assert.deepEqual(whatOf(sent), [])
        dead = false
        await fillEmail(page)
        await submit(page)
        await page.locator('.tabs-dock').waitFor({ timeout: 15_000 })
        await later(3000)
        const deletes = whatOf(sent).filter((what) => what.startsWith('DELETE'))
        if (other) {
          assert.deepEqual([deletes, (await outbox(page)).length], [[], queued ? 1 : 0], 'never to another account')
          assert.doesNotMatch(await text(page), /Barolo|Bring your wines/)
          assert.equal(await savedCopy(page, SECOND_USER_ID), '[]')
        } else {
          assert.equal(deletes.length, queued ? 1 : 0)
          assert.equal((await segments(page))[0], `Tried (${queued ? FREE_WINE_LIMIT - 1 : FREE_WINE_LIMIT})`)
        }
      })
    })))
  },
  '73 signing out offline: asks first when changes wait, sticks after a relaunch and a reconnect, and the next person sees none of it (#452 B18, B19)': async () => {
    await Promise.all([0, 1, 2].map((changes) => withApp({ account: 'free', emailAccount: 'signed-out' }, async (page) => {
      await reopenLater(page)
      for (const name of ['Whispering Angel', 'Catena Malbec'].slice(0, changes)) await deleteWine(page, name)
      await signOut(page)
      const dialog = page.getByRole('alertdialog')
      if (changes) {
        await dialog.waitFor()
        assert.ok((await dialog.innerText()).includes(changes === 1
          ? "1 change hasn't reached your account. It stays on this phone until you sign in to it again."
          : "2 changes haven't reached your account. They stay on this phone until you sign in to it again."))
        await dialog.getByRole('button', { name: 'Cancel' }).click()
        await dialog.waitFor({ state: 'detached' })
        assert.equal(await savedUser(page), USER_ID)
        await page.getByRole('button', { name: 'Sign out' }).click()
        await dialog.getByRole('button', { name: 'Sign out' }).click()
      }
      await page.locator('.auth-choices').waitFor({ timeout: 4000 })
      await later(300)
      assert.equal(await page.locator('.toast').count(), 0, 'no message about the account that was left')
      await page.reload()
      await page.locator('.auth-choices').waitFor()
      await page.context().setOffline(false)
      await later(7000)
      assert.ok(await page.locator('.auth-choices').isVisible(), 'the account does not come back')
      assert.equal((await outbox(page)).length, changes, 'kept for its own account')
      const sent = recordData(page)
      await fillEmail(page)
      await submit(page)
      await page.locator('.tabs-dock').waitFor({ timeout: 12_000 })
      await later(2500)
      assert.deepEqual([whatOf(sent).filter((what) => what.startsWith('DELETE')), await savedCopy(page, SECOND_USER_ID)], [[], '[]'])
      assert.doesNotMatch(await text(page), /Barolo|Bring your wines/)
    })))
    await withApp({ account: 'guest' }, async (page) => {
      await reopenLater(page)
      await tab(page, 'More')
      await later(500)
      assert.equal(await page.getByRole('button', { name: 'Sign out' }).count(), 0, 'hidden for a guest')
    })
  },
  '74 a reset link: offline it changes nothing and says so; one that opens another account keeps the guest\'s wines for it (#452 B20)': async () => {
    const link = `com.northline.decanti://reset-password?token_hash=abc&type=recovery`
    const { session } = createBackend({ account: 'signed-out', userId: SECOND_USER_ID })
    await withApp({ account: 'guest', emailAccount: 'signed-out', phone: 'ios', routes: { 'POST /auth/v1/verify': () => ({ status: 200, body: session() }) } }, async (page) => {
      await reopenLater(page)
      const cellar = await segments(page)
      const requests = []
      page.on('request', (request) => requests.push(new URL(request.url()).pathname))
      const open = (url) => page.evaluate((address) => window.harnessPhone.fire('appUrlOpen', { url: address }), url)
      await open(link)
      await page.locator('.toast').waitFor()
      assert.match(await page.locator('.toast').innerText(), /Couldn't reach Decanti/)
      assert.deepEqual([requests.filter((path) => path.endsWith('/verify')), await savedUser(page), await segments(page)], [[], USER_ID, cellar])
      await page.context().setOffline(false)
      await page.locator('.cellar-load-error').waitFor({ state: 'detached', timeout: 60_000 })
      // The same link still works now.
      await open(link)
      await page.getByRole('heading', { name: /new password/i }).waitFor()
      assert.equal(await savedUser(page), SECOND_USER_ID)
      const kept = await page.evaluate(() => JSON.parse(localStorage.getItem('decanti.guest-carry-over.v1')))
      assert.deepEqual(kept.map(({ fromUserId, wines }) => [fromUserId, wines.length]), [[USER_ID, 4]])
    })
  },
  '75 nobody saved, or a session that can\'t be read: the welcome screen, as before (#452 B21)': async () => {
    await Promise.all([null, 'not a session', '{"access_token":"a"}'].flatMap((stored) => [false, true].map((offline) => withApp({ account: 'signed-out' }, async (page) => {
      if (stored) await page.evaluate((value) => localStorage.setItem('sb-decanti-harness-auth-token', value), stored)
      if (offline) await page.context().setOffline(true)
      const sent = recordData(page)
      await page.reload()
      await page.locator('.auth-choices').waitFor({ timeout: 10_000 })
      assert.equal(await page.locator('.auth-notice p').count(), 0)
      assert.deepEqual(whatOf(sent), [])
    }))))
  },
  '76 "Use another account" from the cellar: about a minute on the phone\'s own clock, steady through slow checks, one more try first, and this phone only (#452, after part A)': async () => {
    const leave = (page) => page.getByRole('button', { name: LEAVE })
    await Promise.all(['guest', 'free'].flatMap((account) => ['works', 'fails', 'slow'].map(async (once) => {
      let refuse = false
      let slow = false
      const scopes = []
      const routes = {
        ...renewing(() => (refuse ? { status: 503, body: {} } : undefined)),
        [SETTINGS]: () => (slow ? later(5000).then(() => ({ status: 200, body: {} })) : undefined),
        'POST /auth/v1/logout': ({ url }) => { scopes.push(url.searchParams.get('scope')) },
      }
      await withApp({ account, emailAccount: 'signed-out', routes }, async (page) => {
        const name = `${account}, ${once}`
        const copy = await savedCopy(page)
        await reopenLater(page, () => { refuse = true })
        const start = Date.now()
        assert.equal(await leave(page).count(), 0, name)
        await leave(page).waitFor({ timeout: 90_000 })
        assert.ok(Date.now() - start >= 55_000, `${name}: after ${Date.now() - start}ms`)
        if (once === 'slow') {
          slow = true
          const until = Date.now() + 25_000
          while (Date.now() < until) {
            assert.ok(await leave(page).isVisible(), `${name}: blinked`)
            await later(100)
          }
          return
        }
        await leave(page).click()
        const dialog = page.getByRole('alertdialog')
        assert.match(await dialog.innerText(), account === 'guest' ? /won't be able to get back to it/ : /signed out on this phone\. You can sign in to this account again later/)
        // It would work now.
        if (once === 'works') refuse = false
        await dialog.getByRole('button', { name: account === 'guest' ? 'Leave guest account' : 'Sign out' }).click()
        if (once === 'works') {
          await page.locator('.toast').filter({ hasText: account === 'guest' ? GUEST_STAYS : ACCOUNT_STAYS }).waitFor({ timeout: 15_000 })
          await page.locator('.cellar-load-error').waitFor({ state: 'detached', timeout: 15_000 })
          assert.equal(await savedUser(page), USER_ID, `${name}: kept`)
          return
        }
        await page.locator('.auth-notice p').filter({ hasText: LEFT }).waitFor({ timeout: 15_000 })
        assert.deepEqual([await savedUser(page), await savedCopy(page)], [null, copy])
        await later(2000)
        assert.ok(scopes.every((scope) => scope === 'local'), `${name}: ${scopes}`)
        await fillEmail(page)
        await submit(page)
        await page.locator('.tabs-dock').waitFor({ timeout: 15_000 })
        await later(2000)
        assert.doesNotMatch(await text(page), /Barolo|Bring your wines/, name)
      })
    })))
  },
  '77 a wine with a photo added offline: waits while the photo store is busy, and is there once it answers (#452, fix round 1)': async () => {
    const PHOTO = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
    await Promise.all(Object.entries({ 503: { status: 503, body: { statusCode: '503', message: 'Service Unavailable' } }, 429: { status: 429, body: { statusCode: '429', message: 'Too many requests' } }, dropped: null }).map(async ([name, answer]) => {
      let busy = true
      await withApp({ account: 'pro' }, async (page) => {
        await page.context().route('**/storage/v1/object/wine-photos/**', (route) => {
          if (!busy || route.request().method() === 'OPTIONS') return route.fallback()
          return answer ? route.fulfill({ status: answer.status, headers: { 'access-control-allow-origin': '*' }, contentType: 'application/json', body: JSON.stringify(answer.body) }) : route.abort('failed')
        })
        await reopenLater(page)
        await typeWine(page, 'Dinner Barolo')
        await saveWine(page)
        await page.evaluate(([key, photo]) => {
          const [entry] = JSON.parse(localStorage.getItem(key))
          entry.wine.photos = [photo]
          localStorage.setItem(key, JSON.stringify([entry]))
        }, [`decanti.cellar-outbox.v1.${USER_ID}`, PHOTO])
        await page.reload()
        await page.locator('.cellar-load-error').waitFor()
        const sent = recordData(page)
        const asked = page.waitForRequest((request) => request.method() === 'POST' && request.url().includes('/wine-photos/'), { timeout: 60_000 })
        await page.context().setOffline(false)
        await asked
        await page.locator('.cellar-load-error').waitFor({ state: 'detached', timeout: 30_000 })
        await later(3000)
        assert.deepEqual([await outbox(page), whatOf(sent).filter((what) => what === 'POST /rest/v1/wines')], [['upsert Dinner Barolo'], []], name)
        assert.equal(await page.locator('.wine-name').filter({ hasText: 'Dinner Barolo' }).count(), 1, `${name}: still on screen`)
        busy = false
        await page.reload()
        await page.locator('.wine-name').filter({ hasText: 'Dinner Barolo' }).waitFor()
        await page.waitForFunction((key) => JSON.parse(localStorage.getItem(key) ?? '[]').length === 0, `decanti.cellar-outbox.v1.${USER_ID}`, { timeout: 20_000 })
        await page.reload()
        await page.locator('.wine-name').filter({ hasText: 'Dinner Barolo' }).waitFor()
      })
    }))
  },
  '78 a change on its way when someone else signs in: never sent as them, kept for its own account, and their cellar opens at once (#452, fix round 1)': async () => {
    const whose = ({ headers }) => JSON.parse(Buffer.from(headers.authorization.split('.')[1], 'base64url')).sub
    // The wine itself is stuck, or the photo it waits for is.
    await Promise.all(['wine', 'photo'].map(async (stuck) => {
      const writes = []
      const release = []
      const hold = () => new Promise((resolve) => release.push(resolve))
      const routes = { 'POST /rest/v1/wines': async (request) => {
        const rows = [request.body].flat()
        writes.push([whose(request), rows[0].user_id])
        if (stuck === 'wine') await hold()
        return undefined
      } }
      await withApp({ account: 'free', emailAccount: 'pro', routes }, async (page) => {
        await deleteWine(page, 'Barolo Riserva')
        await page.context().route('**/storage/v1/object/wine-photos/**', async (route) => {
          if (stuck === 'photo' && route.request().method() === 'POST') await hold()
          return route.fallback()
        })
        await reopenLater(page)
        await typeWine(page, 'Mine alone')
        await saveWine(page)
        if (stuck === 'photo') await page.evaluate((key) => {
          const box = JSON.parse(localStorage.getItem(key))
          box[0].wine.photos = ['data:image/png;base64,iVBORw0KGgo=']
          localStorage.setItem(key, JSON.stringify(box))
        }, `decanti.cellar-outbox.v1.${USER_ID}`)
        await page.context().setOffline(false)
        await page.reload()
        const until = Date.now() + 15_000
        while (release.length === 0) {
          assert.ok(Date.now() < until, `${stuck}: never sent`)
          await later(50)
        }
        // Its own cellar isn't held up either.
        await page.locator('.wine-list .wine-name').first().waitFor({ timeout: 8000 })
        await signOut(page)
        const dialog = page.getByRole('alertdialog')
        await dialog.getByRole('button', { name: 'Sign out' }).click()
        await page.locator('.auth-choices').waitFor({ timeout: 8000 })
        await fillEmail(page)
        await submit(page)
        const start = Date.now()
        await page.locator('.tabs-dock').waitFor({ timeout: 15_000 })
        await tab(page, 'Cellar')
        await page.locator('.wine-list .wine-name').first().waitFor({ timeout: 15_000 })
        assert.ok(Date.now() - start < 6000, `${stuck}: ${Date.now() - start}ms`)
        for (const go of release.splice(0)) go()
        await later(3000)
        assert.ok(writes.every(([token, owner]) => token === USER_ID && owner === USER_ID), `${stuck}: ${JSON.stringify(writes)}`)
        // The wine had left under its own sign-in and arrived. The photo's wine hadn't, so it waits.
        assert.deepEqual(await outbox(page), stuck === 'wine' ? [] : ['upsert Mine alone'], stuck)
        assert.doesNotMatch(await text(page), /Mine alone/, stuck)
        assert.equal(await page.locator('.toast').count(), 0, `${stuck}: and says nothing about it to them`)
      })
    }))
  },
  '79 a working account is never called unreachable: a connection check that is slow or failing, and everything slow (#452, fix round 1)': async () => {
    const cases = {
      'check takes 3 seconds': (path) => (path === SETTINGS ? later(3000).then(() => undefined) : undefined),
      'check never answers': (path) => (path === SETTINGS ? new Promise(() => {}) : undefined),
      'check says 503': (path) => (path === SETTINGS ? { status: 503, body: {} } : undefined),
      'check says 429': (path) => (path === SETTINGS ? { status: 429, body: {} } : undefined),
      'everything takes 3 seconds': () => later(3000).then(() => undefined),
    }
    await Promise.all(Object.entries(cases).flatMap(([name, answer]) => [false, true].map(async (expired) => {
      let on = false
      const routes = Object.fromEntries([SETTINGS, TOKEN, PROFILES, 'GET /rest/v1/wines'].map((path) => [path, () => (on ? answer(path) : undefined)]))
      await withApp({ account: 'pro', routes }, async (page) => {
        await watchLaunch(page)
        if (expired) await expireSession(page)
        on = true
        const sent = recordData(page)
        await page.reload()
        await page.locator('.wine-list .wine-name').first().waitFor({ timeout: 8000 })
        await later(20_000)
        const what = `${name}, ${expired ? 'expired' : 'good'} token`
        assert.deepEqual((await launchOf(page)).seen, [], what)
        assert.ok(whatOf(sent).includes('GET /rest/v1/wines'), `${what}: its requests go out`)
        // Saving isn't held back.
        const before = sent.length
        await deleteWine(page, 'Whispering Angel')
        await later(4000)
        assert.deepEqual([whatOf(sent).slice(before).includes('DELETE /rest/v1/wines'), await outbox(page)], [true, []], what)
      })
    })))
  },
  '80 no copy on the phone and a wine added: it shows, with no count, limit, badge, rank or stats as fact, and the whole cellar is back online (#452, fix round 1)': async () => {
    await Promise.all(looks.map((look) => withApp({ account: 'free', tabBar: 'ios', ...look }, async (page) => {
      const name = Object.values(look).join(' ')
      await page.evaluate(() => addEventListener('pagehide', () => { for (const key of Object.keys(localStorage)) if (key.includes('cellar-cache')) localStorage.removeItem(key) }))
      await page.addInitScript(() => {
        window.toastsSeen = []
        new MutationObserver(() => { for (const toast of document.querySelectorAll('.toast')) if (!window.toastsSeen.includes(toast.innerText)) window.toastsSeen.push(toast.innerText) }).observe(document, { childList: true, subtree: true })
      })
      await reopenLater(page)
      await typeWine(page, 'Lone Gamay')
      await page.locator('.wine-form-submit').click()
      await page.locator('.wine-form-modal').waitFor({ state: 'detached' })
      await later(1500)
      assert.equal(await page.locator('.rank-reveal-panel').count(), 0, `${name}: no place among wines it can't see`)
      await tab(page, 'Cellar')
      await page.locator('.wine-name').filter({ hasText: 'Lone Gamay' }).waitFor()
      await page.locator('.cellar-load-error').filter({ hasText: NO_COPY }).waitFor()
      assert.deepEqual(await segments(page), ['Tried', 'Want to try'], name)
      assert.doesNotMatch(await page.locator('.content').innerText(), /\b\d+ wines?\b|\/20|\bfree\b|unlocked|#1/i, name)
      assert.doesNotMatch((await page.evaluate(() => window.toastsSeen)).join('\n'), /unlocked|XP|First Pour|badge/i, name)
      await tab(page, 'Stats')
      await page.getByText(NO_COPY).waitFor()
      await tab(page, 'More')
      await later(500)
      assert.doesNotMatch(await page.locator('.content').innerText(), /\b[01] wines?\b|1 of 20|First Pour/i, name)
      assert.equal(await savedCopy(page), null, name)
      await tab(page, 'Cellar')
      await page.context().setOffline(false)
      await page.locator('.cellar-load-error').waitFor({ state: 'detached', timeout: 60_000 })
      await page.waitForFunction((count) => document.body.innerText.includes(`Tried (${count})`), FREE_WINE_LIMIT + 1, { timeout: 20_000 })
    })))
  },
  '81 one message offline: the line or the pill, never both, the message keeps its width at any text size, the first wine shows at normal size, and the pill never says a change is lost (#452, fix round 1)': async () => {
    await Promise.all(looks.flatMap((look) => ['guest', 'free'].map((account) => withApp({ account, tabBar: 'ios', ...look }, async (page) => {
      const name = `${account} ${Object.values(look).join(' ')}`
      const pill = page.locator('.offline-banner')
      const one = async (where) => {
        await later(400)
        const said = (await pill.count()) + (await page.locator('.cellar-load-error, .needs-connection').count())
        assert.equal(said, 1, `${name}, ${where}`)
      }
      await reopenLater(page)
      await one('cellar')
      const card = await page.locator('.cellar-load-error').boundingBox()
      const message = await page.locator('.load-error-message').boundingBox()
      assert.ok(message.width >= card.width * 0.5, `${name}: the message is squeezed to ${Math.round(message.width)} of ${Math.round(card.width)}px`)
      if (look.textScale === 100) await assertClearOfTabBar(page.locator('.wine-list .wine-name').first())
      await page.locator('.wine-name').first().click()
      await page.locator('.wine-detail-sheet').waitFor()
      await pill.waitFor()
      assert.match(await pill.innerText(), /^You're offline\. Some things won't load until you reconnect\.$/)
      await page.keyboard.press('Escape')
      await page.locator('.wine-detail-sheet').waitFor({ state: 'detached' })
      await pill.waitFor({ state: 'detached' })
      await tab(page, 'More')
      await one('More')
      await tab(page, 'Cellar')
      await one('back')
      await page.context().setOffline(false)
      await page.locator('.cellar-load-error').waitFor({ state: 'detached', timeout: 60_000 })
      assert.equal(await pill.count(), 0)
    }))))
  },
  '82 a change the account keeps refusing is said above the cellar, from every way it can fail, and never during a first send (#524, criteria 1 to 3)': async () => {
    const answers = { 500: DOWN, 503: BUSY, 429: { status: 429, body: { message: 'Too many requests' } }, dropped: null }
    await Promise.all(Object.entries(answers).flatMap(([name, answer]) => ['save', 'removal', 'launch', 'reconnect', 'resume'].map(async (way) => {
      let refuse = true
      const writes = wineWrites(() => (refuse ? answer : undefined))
      await withApp({ account: 'pro', routes: writes.routes }, async (page) => {
        const what = `${way}, ${name}`
        if (way === 'save') {
          await typeWine(page, 'Dinner Barolo')
          await saveWine(page)
        } else if (way === 'removal') await deleteWine(page, 'Whispering Angel')
        else if (way === 'launch') {
          await fillOutbox(page, ['Dinner Barolo'])
          await page.reload()
        } else if (way === 'reconnect') {
          await page.context().setOffline(true)
          await page.locator('.offline-banner, .cellar-load-error').first().waitFor()
          await fillOutbox(page, ['Dinner Barolo'])
          assert.equal(await unsentLine(page).count(), 0, `${what}: not while offline`)
          await page.context().setOffline(false)
        } else {
          await hide(page, true)
          await fillOutbox(page, ['Dinner Barolo'])
          await hide(page, false)
        }
        await expectUnsent(page, 1).catch(() => assert.fail(`${what}: no line`))
        await page.locator('.cellar-segment-btn').nth(1).click()
        await expectUnsent(page, 1)
        refuse = false
        await unsentGone(page, 30_000).catch(() => assert.fail(`${what}: the line stayed`))
        assert.deepEqual([await outbox(page), writes.arrived.length], [[], 1], what)
      })
    })))
    // The photo store is busy: the wine waits for its photo.
    let busy = true
    const files = new Set()
    const photoWrites = wineWrites(() => undefined)
    await withApp({ account: 'pro', routes: photoWrites.routes }, async (page) => {
      await page.context().route('**/storage/v1/object/**', (route) => {
        const request = route.request()
        const path = new URL(request.url()).pathname.replace('/storage/v1/object/', '')
        const answer = (status, body) => route.fulfill({ status, headers: { 'access-control-allow-origin': '*' }, contentType: 'application/json', body: JSON.stringify(body) })
        if (request.method() === 'OPTIONS') return route.fallback()
        if (path === 'list/wine-photos') return answer(200, [...files].filter((file) => file.startsWith(request.postDataJSON().prefix)).map((file) => ({ name: file.split('/').at(-1) })))
        if (request.method() === 'DELETE') {
          for (const file of request.postDataJSON().prefixes) files.delete(file)
          return answer(200, [])
        }
        if (request.method() !== 'POST') return route.fallback()
        // The first photo gets in and the second doesn't, so a failed try leaves a file behind.
        if (busy && files.size === 1) return answer(503, { statusCode: '503', message: 'Service Unavailable' })
        files.add(path.replace('wine-photos/', ''))
        return answer(200, { Id: '1', Key: path })
      })
      await fillOutbox(page, ['Photo Barolo'], [TINY_PHOTO, 'data:image/png;base64,iVBORw0KGgoA'])
      await page.reload()
      await expectUnsent(page, 1)
      assert.equal(files.size, 1, 'one photo was left behind')
      assert.deepEqual(photoWrites.arrived, [])
      busy = false
      await unsentGone(page)
      assert.deepEqual([photoWrites.arrived, files.size], [['Photo Barolo'], 2], 'no extra files remain')
    })
    // A first send that is slow, on launch and from the form, and one that works.
    await Promise.all([3000, 0].map(async (ms) => {
      const writes = wineWrites(() => later(ms).then(() => undefined))
      await withApp({ account: 'pro', routes: writes.routes }, async (page) => {
        await watchUnsent(page)
        await fillOutbox(page, ['Slow Barolo'])
        await page.reload()
        await page.waitForFunction((key) => localStorage.getItem(key) === null, `decanti.cellar-outbox.v1.${USER_ID}`)
        await typeWine(page, 'Slower Barolo')
        await page.locator('.wine-form-submit').click()
        await later(ms + 1500)
        assert.deepEqual([writes.arrived, await page.evaluate(() => window.unsentSeen)], [['Slow Barolo', 'Slower Barolo'], false], `${ms}ms`)
      })
    }))
  },
  '83 unsent changes are tried again after 5 and 15 seconds, at once on Try again, a reconnect and a return, and never while hidden or offline (#524, criteria 5, 6, 8 and 9)': async () => {
    const gaps = (tries) => tries.slice(1).map(({ at }, n) => Math.round((at - tries[n].at) / 1000))
    await Promise.all([
      // The schedule, from a direct save.
      (async () => {
        let refuse = true
        const writes = wineWrites(() => (refuse ? BUSY : undefined))
        await withApp({ account: 'pro', routes: writes.routes }, async (page) => {
          await typeWine(page, 'Dinner Barolo')
          await saveWine(page)
          await expectUnsent(page, 1)
          await later(22_000)
          assert.deepEqual(gaps(writes.tries), [5, 15])
          // Try again starts it over.
          refuse = false
          const toasts = await page.locator('.toast').count()
          await tap(page, 'Try again')
          await unsentGone(page, 3000)
          assert.equal(await page.locator('.toast').count(), toasts, 'no new toast')
          await later(7000)
          assert.deepEqual([writes.arrived, writes.tries.length], [['Dinner Barolo'], 4], 'once in the account, and nothing after')
        })
      })(),
      // Hidden and offline.
      (async () => {
        const writes = wineWrites(() => BUSY)
        await withApp({ account: 'pro', routes: writes.routes }, async (page) => {
          await fillOutbox(page, ['Dinner Barolo'])
          await page.reload()
          await expectUnsent(page, 1)
          // The launch sends before the cellar loads and once more after.
          await later(1500)
          await hide(page, true)
          const before = writes.tries.length
          await later(8000)
          assert.equal(writes.tries.length, before, 'hidden')
          await hide(page, false)
          await later(1000)
          assert.equal(writes.tries.length, before + 1, 'back: at once')
          await later(5500)
          assert.equal(writes.tries.length, before + 2, 'and after 5 seconds')
          await page.context().setOffline(true)
          await unsentGone(page, 2000)
          await later(17_000)
          assert.equal(writes.tries.length, before + 2, 'offline')
          await page.context().setOffline(false)
          await later(2500)
          assert.equal(writes.tries.length, before + 3, 'reconnected: at once')
          await expectUnsent(page, 1)
        })
      })(),
      // Try again: busy while it runs, joined and not doubled, and the line stays when it fails.
      (async () => {
        let answer = () => BUSY
        const writes = wineWrites(() => answer())
        await withApp({ account: 'pro', routes: writes.routes }, async (page) => {
          await watchUnsent(page)
          await fillOutbox(page, ['Dinner Barolo'])
          await page.reload()
          await expectUnsent(page, 1)
          answer = () => later(7000).then(() => BUSY)
          const before = writes.tries.length
          await tap(page, 'Try again')
          const button = unsentLine(page).getByRole('button')
          assert.deepEqual([await button.innerText(), await button.isDisabled()], ['Trying…', true])
          await hide(page, false)
          await later(6000)
          assert.equal(writes.tries.length, before + 1, 'joined')
          await page.getByRole('button', { name: 'Try again' }).waitFor({ timeout: 4000 })
          await expectUnsent(page, 1)
          assert.equal(await page.locator('.toast').count(), 0)
          answer = () => BUSY
          // Refused at once, the tap still shows that it did something.
          await later(6000)
          const shown = await page.evaluate(() => new Promise((resolve) => {
            const button = document.querySelector('.cellar-load-error .load-error-retry')
            button.click()
            let from = null
            const look = () => {
              const trying = button.textContent === 'Trying…' && button.disabled
              if (trying && from === null) from = performance.now()
              if (!trying && from !== null) return resolve(performance.now() - from)
              requestAnimationFrame(look)
            }
            requestAnimationFrame(look)
          }))
          assert.ok(shown >= 500 && shown < 1500, `"Trying…" showed for ${Math.round(shown)}ms`)
          await expectUnsent(page, 1)
          assert.deepEqual(await page.evaluate(() => window.saidUnsent), [unsentWords(1)], 'said once, whatever is tried')
        })
      })(),
    ])
  },
  '84 one refused change holds nothing back, a save that works sends the rest, and the last one leaves without a jump (#524, criteria 7, 9 and 10)': async () => {
    await Promise.all([
      (async () => {
        const writes = wineWrites((what) => (what === 'Stuck' ? DOWN : undefined))
        await withApp({ account: 'pro', routes: writes.routes }, async (page) => {
          await fillOutbox(page, ['One', 'Stuck', 'Two'])
          await page.reload()
          await expectUnsent(page, 1)
          assert.deepEqual([writes.arrived, await outbox(page)], [['One', 'Two'], ['upsert Stuck']])
        })
      })(),
      ...['save', 'removal'].map(async (way) => {
        let refuse = true
        const writes = wineWrites(() => (refuse ? BUSY : undefined))
        await withApp({ account: 'pro', routes: writes.routes }, async (page) => {
          await fillOutbox(page, ['One', 'Two'])
          await page.reload()
          await expectUnsent(page, 2)
          // Past the first retry, so the next is 15 seconds away.
          await later(5500)
          refuse = false
          if (way === 'save') {
            await typeWine(page, 'Three')
            await saveWine(page)
          } else await deleteWine(page, 'Whispering Angel')
          await unsentGone(page, 4000)
          assert.deepEqual(writes.arrived.sort(), ['One', 'Two', way === 'save' ? 'Three' : 'removal'].sort(), way)
          await page.reload()
          for (const name of ['One', 'Two']) await page.locator('.wine-name').filter({ hasText: new RegExp(`^${name}\\b`) }).waitFor()
        })
      }),
      // Scrolled down when it goes.
      (async () => {
        let refuse = true
        const writes = wineWrites(() => (refuse ? BUSY : undefined))
        await withApp({ account: 'pro', routes: writes.routes }, async (page) => {
          await fillOutbox(page, ['One'])
          await page.reload()
          await expectUnsent(page, 1)
          const card = page.locator('.wine-list .wine-name').nth(8)
          await card.evaluate((element) => element.scrollIntoView({ block: 'center' }))
          await later(300)
          const before = (await card.boundingBox()).y
          refuse = false
          await unsentGone(page)
          await later(300)
          assert.ok(Math.abs((await card.boundingBox()).y - before) <= 1, 'the wine being read stays put')
          assert.equal(await page.locator('.toast').count(), 0)
        })
      })(),
      // Changed again while an older change to it is waiting or on its way: the newest is what the account ends up with.
      ...['waiting', 'on its way'].map(async (when) => {
        let answer = () => BUSY
        const bodies = []
        const routes = { 'POST /rest/v1/wines': async ({ body }) => {
          const refused = await answer()
          if (refused === undefined) bodies.push([body].flat()[0].rating_buy_again)
          return refused
        } }
        await withApp({ account: 'pro', routes }, async (page) => {
          await fillOutbox(page, ['One'])
          await page.reload()
          await expectUnsent(page, 1)
          const heart = page.getByRole('button', { name: /^(Unf|F)avorite One$/ })
          const wasFavorite = (await heart.getAttribute('aria-pressed')) === 'true'
          // The launch's second send is over.
          await later(1500)
          answer = () => later(1500).then(() => undefined)
          if (when === 'on its way') await tap(page, 'Try again')
          await heart.click()
          await unsentGone(page)
          await later(2500)
          assert.deepEqual(await outbox(page), [], when)
          assert.equal(bodies.length, when === 'waiting' ? 1 : 2, `${when}: ${JSON.stringify(bodies)} was ${wasFavorite}`)
          await page.reload()
          assert.equal((await heart.getAttribute('aria-pressed')) === 'true', !wasFavorite, `${when}: the older change landed last`)
        })
      }),
      // Refused for good: today's words, and out of the count.
      (async () => {
        let final = false
        const writes = wineWrites((what) => (final && what === 'One' ? { status: 400, body: { code: '23514', message: 'violates check constraint' } } : what === 'One' ? BUSY : DOWN))
        await withApp({ account: 'pro', routes: writes.routes }, async (page) => {
          await fillOutbox(page, ['One', 'Two'])
          await page.reload()
          await expectUnsent(page, 2)
          final = true
          await tap(page, 'Try again')
          await page.locator('.toast').filter({ hasText: "Some changes saved on this phone couldn't be saved to your account." }).waitFor()
          await expectUnsent(page, 1)
        })
      })(),
    ])
  },
  '85 unsent changes belong to one account: nothing of them shows or is sent for the next person, and they are back with their own (#524, criteria 4 and 11)': async () => {
    const writes = wineWrites(() => BUSY)
    await withApp({ account: 'free', emailAccount: 'pro', routes: writes.routes }, async (page) => {
      await watchUnsent(page)
      await fillOutbox(page, ['Mine alone'])
      await page.reload()
      await expectUnsent(page, 1)
      await signOut(page)
      await page.getByRole('alertdialog').getByRole('button', { name: 'Sign out' }).click()
      await page.locator('.auth-choices').waitFor({ timeout: 8000 })
      const before = writes.tries.length
      await later(7000)
      await page.evaluate(() => { window.unsentSeen = false })
      await fillEmail(page)
      await submit(page)
      await page.locator('.tabs-dock').waitFor({ timeout: 15_000 })
      await tab(page, 'Cellar')
      await later(18_000)
      assert.deepEqual([writes.tries.length, await page.evaluate(() => window.unsentSeen)], [before, false], 'nothing sent or shown for the second person')
      // Their own failed save is counted alone.
      await deleteWine(page, 'Whispering Angel')
      await expectUnsent(page, 1)
      assert.ok(writes.tries.slice(before).every(({ what, who }) => what === 'removal' && who === SECOND_USER_ID))
      assert.deepEqual(await outbox(page), ['upsert Mine alone'])
    })
    // The same person again.
    const own = wineWrites(() => BUSY)
    await withApp({ account: 'free', routes: own.routes }, async (page) => {
      await fillOutbox(page, ['Mine alone'])
      const session = await page.evaluate(() => Object.entries(localStorage).find(([key]) => key.endsWith('-auth-token')))
      await page.reload()
      await expectUnsent(page, 1)
      await signOut(page)
      await page.getByRole('alertdialog').getByRole('button', { name: 'Sign out' }).click()
      await page.locator('.auth-choices').waitFor({ timeout: 8000 })
      const before = own.tries.length
      await page.evaluate(([key, value]) => localStorage.setItem(key, value), session)
      await page.reload()
      await expectUnsent(page, 1)
      assert.ok(own.tries.length > before)
    })
    // Never beside the other line.
    let down = false
    const both = wineWrites(() => BUSY)
    await withApp({ account: 'pro', routes: { ...both.routes, 'GET /rest/v1/wines': () => (down ? BUSY : undefined) } }, async (page) => {
      await fillOutbox(page, ['Dinner Barolo'])
      down = true
      await page.reload()
      await page.locator('.cellar-load-error').filter({ hasText: UNREACHABLE_CELLAR }).waitFor()
      await later(6000)
      assert.equal(await page.locator('.cellar-load-error').count(), 1)
      assert.equal(await unsentLine(page).count(), 0)
      down = false
      await tap(page, 'Try again')
      await expectUnsent(page, 1)
      assert.equal(await page.locator('.cellar-load-error').count(), 1)
      await page.context().setOffline(true)
      await page.locator('.offline-banner').waitFor()
      assert.equal(await unsentLine(page).count(), 0)
    })
  },
  '86 the unsent line fits: both sizes, both themes, large text, a toast up, and the first wine still clear of the tab bar (#524, criterion 12)': async () => {
    await Promise.all(looks.map((look) => withApp({ account: 'pro', tabBar: 'ios', ...look, routes: wineWrites(() => BUSY).routes }, async (page) => {
      const name = Object.values(look).join(' ')
      await fillOutbox(page, ['One', 'Two'])
      await page.reload()
      await expectUnsent(page, 2)
      const [card, message, button] = await Promise.all(['.cellar-load-error', '.load-error-message', '.load-error-retry'].map((part) => page.locator(part).boundingBox()))
      assert.ok(message.width >= card.width * 0.5, `${name}: the message is squeezed`)
      assert.ok(message.x + message.width <= button.x + 1 || button.y >= message.y + message.height - 1, `${name}: the button is beside or under the message`)
      assert.ok(button.x >= card.x && button.x + button.width <= card.x + card.width, `${name}: the button is inside`)
      if (look.textScale === 150) assert.ok(button.y >= message.y + message.height - 1, `${name}: wrapped`)
      await assertClearOfTabBar(page.locator('.cellar-load-error'))
      const firstWine = page.locator('.wine-list .wine-name').first()
      if (look.textScale === 100) await assertClearOfTabBar(firstWine)
      else {
        // The first wine's name can be read; the rest of its card may be under the bar.
        const { y, height } = await firstWine.boundingBox()
        const bar = page.viewportSize().height - TAB_BAR_PX
        assert.ok(y + height * 0.75 <= bar, `${name}: the line leaves no wine on screen (name at ${y}, bar at ${bar})`)
        const tapHeight = await page.locator('.load-error-retry').evaluate((element) => element.clientHeight - 2 * parseFloat(getComputedStyle(element, '::after').top))
        assert.ok(tapHeight >= 44, `${name}: Try again is ${tapHeight}px to tap`)
      }
      await showToast(page)
      const toast = await page.locator('.toast').boundingBox()
      assert.ok(toast.y >= card.y + card.height || toast.y + toast.height <= card.y, `${name}: the toast covers it`)
      if (process.env.HARNESS_SHOTS) await page.screenshot({ path: `${process.env.HARNESS_SHOTS}/unsent-${name.replaceAll(' ', '-')}.png` })
    })))
  },
  '87 two changes to one wine in a row: the last one made is what the screen and the account keep, whichever is answered first or fails (#524, criterion 9)': async () => {
    const NAME = 'Whispering Angel'
    // What the first and the second change are answered, and after how long. Later tries get through.
    const cases = [
      { name: 'the first fails, then the second gets through', answers: [[600, BUSY], [1500]] },
      { name: 'the first is dropped, then the second gets through', answers: [[600, null], [1500]] },
      { name: 'the second is quick, the first fails late', answers: [[2500, BUSY], [300]] },
      { name: 'the second is quick, the first gets through late', answers: [[2500], [300]] },
      { name: 'the first gets through, the second fails', answers: [[2000], [300, BUSY]] },
      { name: 'both fail', answers: [[600, BUSY], [600, BUSY]] },
      { name: 'removed, the save fails first', remove: true, answers: [[3000, BUSY], [4000]] },
      { name: 'removed, the save fails late', remove: true, answers: [[4000, BUSY], [100]] },
      { name: 'removed, the save gets through late', remove: true, answers: [[4000], [100]] },
      { name: 'removed, and both fail', remove: true, answers: [[2000, BUSY], [100, BUSY]] },
    ]
    const results = await Promise.allSettled(cases.map(async ({ name, remove, answers }) => {
      let tries = 0
      let sending = 0
      let together = 0
      const answer = async (request) => {
        const rows = request.method === 'DELETE' ? null : [request.body].flat()
        if (rows && !rows.some((row) => row.name.startsWith(NAME))) return undefined
        const [ms, body] = answers[tries++] ?? [50]
        together = Math.max(together, ++sending)
        await later(ms)
        sending--
        return body
      }
      await withApp({ account: 'pro', routes: { 'POST /rest/v1/wines': answer, 'DELETE /rest/v1/wines': answer } }, async (page) => {
        const heart = page.getByRole('button', { name: new RegExp(`^(Unf|F)avorite ${NAME}`) })
        const state = async () => ((await heart.count()) ? await heart.first().getAttribute('aria-pressed') : 'gone')
        const wanted = remove ? 'gone' : await state()
        await heart.first().click()
        if (remove) await deleteWine(page, NAME)
        else {
          await page.waitForFunction(([label, before]) => [...document.querySelectorAll('button[aria-pressed]')].some((button) => button.getAttribute('aria-label')?.includes(label) && button.getAttribute('aria-pressed') !== before), [NAME, wanted])
          await heart.first().click()
        }
        await later(100)
        // Long enough for a retry of whatever failed.
        for (const end = Date.now() + 11_000; Date.now() < end; await later(100)) {
          assert.equal(await state(), wanted, `${name}: the screen went back to the older change`)
        }
        assert.deepEqual(await outbox(page), [], `${name}: still queued`)
        await page.reload()
        await page.locator('.wine-list .wine-name').first().waitFor()
        await later(1500)
        assert.equal(await state(), wanted, `${name}: the account has the older change`)
        assert.equal(together, 1, `${name}: sent at the same time`)
      })
    }))
    const wrong = results.filter(({ status }) => status === 'rejected').map(({ reason }) => reason.message.split('\n')[0])
    assert.equal(wrong.length, 0, wrong.join('\n'))
    // A newer change waiting for a slow first one hasn't failed, and isn't said to.
    await withApp({ account: 'pro', routes: { 'POST /rest/v1/wines': ({ body }) => ([body].flat()[0].name.startsWith(NAME) ? later(3000).then(() => undefined) : undefined) } }, async (page) => {
      await watchUnsent(page)
      await page.reload()
      const heart = page.getByRole('button', { name: new RegExp(`^(Unf|F)avorite ${NAME}`) })
      await heart.first().click()
      await later(150)
      await heart.first().click()
      // Another wine saved meanwhile sends the queue.
      await deleteWine(page, 'Barolo Riserva')
      await later(7000)
      assert.deepEqual([await outbox(page), await page.evaluate(() => window.unsentSeen)], [[], false], 'waiting its turn')
    })
    // Saved, but the profile read after it fails: the wine arrived, so it isn't queued or sent again over a newer change.
    let profileDown = false
    const once = wineWrites(() => undefined)
    await withApp({ account: 'pro', routes: { ...once.routes, 'GET /rest/v1/profiles': () => (profileDown ? BUSY : undefined) } }, async (page) => {
      profileDown = true
      await page.getByRole('button', { name: new RegExp(`^(Unf|F)avorite ${NAME}`) }).first().click()
      // The client asks for the profile four times over 7 seconds before it gives up; a retry would come 5 after.
      await later(14_000)
      assert.deepEqual([once.tries.length, await outbox(page), await unsentLine(page).count(), await page.locator('.toast').count()], [1, [], 0, 0], 'the profile failed, not the save')
    })
    // Online, a dropped save or removal says it will be tried again, not "when you're back online".
    await withApp({ account: 'pro', routes: wineWrites(() => null).routes }, async (page) => {
      await typeWine(page, 'Dinner Barolo')
      await saveWine(page)
      await page.locator('.toast').filter({ hasText: "It hasn't reached your account yet, so Decanti will try again." }).waitFor()
      await deleteWine(page, NAME)
      await page.locator('.toast').filter({ hasText: "It's still in your account, so Decanti will try again." }).waitFor()
      assert.doesNotMatch(await text(page), /back online/)
    })
  },
  '88 plan: a subscription in the store the server keeps missing: never a free sign, Add opens the form, offline and at the next start too (#525, criteria 1 and 3)': async () => {
    const sizes = looks.filter(({ textScale }) => textScale === 100)
    await Promise.all(sizes.map((look) => missedMember(look, async (page, store, server) => {
      await watchForFree(page)
      await page.reload()
      await store.asked(1)
      await isPro(page)
      store.answer(1, 'unconfirmed')
      await later(1500)
      await isPro(page)
      await assertConfirmed(page, 'saved like a purchase')
      await assertNeverFree(page)
      // Every later read says free: after a save, on coming back, and once the connection returns.
      await favorite(page)
      await comeBack(page)
      await page.context().setOffline(true)
      await later(500)
      await page.context().setOffline(false)
      await favorite(page)
      await later(1000)
      await assertConfirmed(page, 'later reads')
      await assertNeverFree(page)
      await page.locator('.tab-fab, .tabs-dock button').filter({ hasText: 'Add' }).first().evaluate((button) => button.click())
      await page.getByRole('button', { name: 'Type it in' }).click()
      await page.locator('.wine-form-modal').waitFor()
      assert.doesNotMatch(await text(page), /free AI scan/)
      // The next start without signal, then with it.
      await page.context().setOffline(true)
      await relaunch(page)
      await isPro(page)
      assert.equal((await savedPlan(page)).plan.unconfirmedOpens, 1, 'the 7 days run as for any member')
      await page.context().setOffline(false)
      await store.asked(2)
      store.answer(2, 'unconfirmed')
      await later(1500)
      await assertConfirmed(page, 'back online')
      await page.reload()
      await store.asked(3)
      store.answer(3, 'unconfirmed')
      await later(1500)
      await isPro(page)
      await assertNeverFree(page)
      // The profile can't be read, then "Try again" reads it.
      server.down = DOWN
      await relaunch(page, "Couldn't reach your account.")
      server.down = undefined
      await page.locator('.cellar-load-error').getByRole('button', { name: 'Try again' }).click()
      await store.asked(4)
      store.answer(4, 'unconfirmed')
      await later(1500)
      await assertConfirmed(page, 'after Try again')
      await assertNeverFree(page)
    })))
  },
  '89 plan: expired, refunded, or a store that can\'t be asked: free once it answers, with no error, and Pro stays on screen until then (#525, criteria 4, 5 and 9)': async () => {
    await Promise.all(['inactive', 'unknown'].map((answer) => missedMember({}, async (page, store) => {
      await watchForFree(page)
      await page.reload()
      await store.asked(1)
      // Meanwhile a save makes the app read the profile, which says free. The store may know better.
      await favorite(page)
      await isPro(page)
      await assertNeverFree(page)
      assert.equal((await savedPlan(page)).flag, 'active', answer)
      assert.deepEqual([await page.locator('.toast').count(), await page.locator('.cellar-load-error').count()], [0, 0])
      store.answer(1, answer)
      await isFree(page)
      assert.deepEqual(await savedPlan(page), { flag: null, plan: null }, answer)
      assert.deepEqual([await page.locator('.toast').count(), await page.locator('.cellar-load-error').count()], [0, 0])
    })))
    // The load is started over while the store is asked, and the newer check says refunded, before or after the older "yes".
    for (const order of [[1, 2], [2, 1]]) {
      await missedMember({}, async (page, store) => {
        await page.reload()
        await store.asked(1)
        await goOnline(page)
        await store.asked(2)
        for (const n of order) {
          store.answer(n, n === 1 ? 'unconfirmed' : 'inactive')
          await later(1500)
          if (n === 1 && order[0] === 1) await isPro(page)
        }
        await isFree(page)
        assert.deepEqual(await savedPlan(page), { flag: null, plan: null }, `answered ${order}`)
      })
    }
  },
  '90 plan: a store answer that comes after signing out, or for the account before, gives nobody Pro (#525, criteria 6 and 8)': async () => {
    // Who is in when it comes: nobody, someone else, or the same person signed in again.
    await Promise.all(['nobody', 'other', 'same'].map((who) => missedMember(who === 'same' ? { emailAccount: undefined } : {}, async (page, store) => {
      await page.reload()
      await store.asked(1)
      await signOut(page)
      await page.locator('.auth-choices').waitFor()
      if (who !== 'nobody') {
        await signIn(page)
        await store.asked(2)
        // The same person: the store can't be asked this time, so only the sign-out puts the older answer out of date.
        store.answer(2, who === 'same' ? 'unknown' : 'inactive')
        await page.getByRole('button', { name: 'Stats (Pro feature)' }).waitFor()
        assert.equal(await savedUser(page), who === 'other' ? SECOND_USER_ID : USER_ID)
      }
      await later(1000)
      const before = await savedPlan(page)
      store.answer(1, 'unconfirmed')
      await later(1500)
      assert.deepEqual(await savedPlan(page), before, who)
      if (who === 'nobody') return
      await page.getByRole('button', { name: 'Stats (Pro feature)' }).waitFor()
      assert.deepEqual(before, { flag: null, plan: null }, who)
    })))
    // The server confirms A's subscription after A has gone, which only the screen's own account check turns away.
    for (const who of ['nobody', 'other']) {
      await missedMember({}, async (page, store) => {
        await page.reload()
        await store.asked(1)
        await signOut(page)
        await page.locator('.auth-choices').waitFor()
        if (who === 'other') {
          await signIn(page)
          await store.asked(2)
          store.answer(2, 'inactive')
          await page.getByRole('button', { name: 'Stats (Pro feature)' }).waitFor()
        }
        await later(1000)
        const before = await savedPlan(page)
        store.answer(1, 'confirmed')
        await later(1500)
        assert.deepEqual(await savedPlan(page), before, `confirmed late, ${who}`)
        if (who === 'other') await page.getByRole('button', { name: 'Stats (Pro feature)' }).waitFor()
      })
    }
    // Straight from A to B, no sign-out between: A's late answer isn't kept for when A is back.
    await missedMember({}, async (page, store) => {
      await page.reload()
      await store.asked(1)
      await switchToSecondPerson(page)
      await store.asked(2)
      store.answer(2, 'inactive')
      await page.getByRole('button', { name: 'Stats (Pro feature)' }).waitFor()
      store.answer(1, 'unconfirmed')
      await later(1000)
      assert.equal(await savedUser(page), SECOND_USER_ID)
      await signInFirstPersonAgain(page)
      await store.asked(3)
      store.answer(3, 'unknown')
      await later(1500)
      await isFree(page)
      assert.deepEqual(await savedPlan(page), { flag: null, plan: null }, 'back to A')
    })
    // A stays Pro on the store's word, signs out, and B gets their own answer.
    await missedMember({}, async (page, store) => {
      await page.reload()
      await store.asked(1)
      store.answer(1, 'unconfirmed')
      await later(1000)
      await signOut(page)
      await page.locator('.auth-choices').waitFor()
      await signIn(page)
      await store.asked(2)
      store.answer(2, 'unknown')
      await page.getByRole('button', { name: 'Stats (Pro feature)' }).waitFor()
      await later(1000)
      assert.deepEqual(await savedPlan(page), { flag: null, plan: null })
    })
  },
  '91 plan: once the server has caught up its answers count again: a later "free" ends Pro at once (#525, criterion 8)': async () => {
    await missedMember({}, async (page, store, server) => {
      await page.reload()
      await store.asked(1)
      store.answer(1, 'unconfirmed')
      await later(1500)
      await favorite(page)
      await isPro(page)
      server.set({ is_pro: true })
      await favorite(page)
      await isPro(page)
      server.set({ is_pro: false })
      await favorite(page)
      await isFree(page)
      assert.deepEqual(await savedPlan(page), { flag: null, plan: null })
    })
  },
  '92 plan: a "free" read after the launch could not read the profile goes to the store first (#525)': async () => {
    await Promise.all(['unconfirmed', 'inactive', 'unknown'].map((answer) => missedMember({}, async (page, store, server) => {
      server.down = DOWN
      await watchForFree(page)
      await page.reload()
      await clockStarted(page)
      await isPro(page)
      // The server is back, and a save reads the profile before anyone taps "Try again".
      server.down = undefined
      await favorite(page)
      await store.asked(1)
      await isPro(page)
      await assertNeverFree(page)
      assert.equal((await savedPlan(page)).flag, 'active', answer)
      store.answer(1, answer)
      await later(1500)
      if (answer === 'unconfirmed') {
        await assertConfirmed(page, answer)
        await assertNeverFree(page)
      } else {
        await isFree(page)
        assert.deepEqual(await savedPlan(page), { flag: null, plan: null }, answer)
      }
    })))
    // Past the 7 days there is no saved plan left to hold: free without waiting for the store.
    await missedMember({}, async (page, store, server) => {
      await setPlan(page, { unconfirmedSince: NOW - 8 * 86_400_000, unconfirmedOpens: 3 })
      server.down = DOWN
      await page.reload()
      await isFree(page)
      server.down = undefined
      await favorite(page)
      await isFree(page)
      assert.deepEqual(await savedPlan(page), { flag: null, plan: null })
    })
  },
  '93 plan: a wine the server refuses while the screen says Pro stays on the form, with no points and no upgrade sheet (#525)': async () => {
    const sizes = looks.filter(({ textScale }) => textScale === 100)
    const keptOnPhone = async (page) => JSON.parse(await savedCopy(page)).filter((wine) => wine.status === 'tried').length
    await Promise.all(sizes.map(async (look) => {
      const wines = { full: true }
      const refuse = (request) => (wines.full && request.method === 'POST' ? { status: 400, body: { code: 'P0001', message: 'Free cellar is full.' } } : undefined)
      await missedMember({ ...look, extraRoutes: { '/rest/v1/wines': refuse } }, async (page, store) => {
        await watchForFree(page)
        await page.reload()
        await store.asked(1)
        store.answer(1, 'unconfirmed')
        await later(1500)
        await isPro(page)
        await page.evaluate(() => {
          window.claims = []
          new MutationObserver(() => {
            for (const claim of document.querySelectorAll('.xp-toast, .pro-paywall, .rank-reveal-panel')) window.claims.push(claim.className)
          }).observe(document, { childList: true, subtree: true })
        })
        const form = page.locator('.wine-form-modal')
        const notSaved = form.getByRole('alert').getByText("Couldn't save that. Please try again.", { exact: true })
        const refused = async (where) => {
          await page.locator('.wine-form-submit').click()
          await notSaved.waitFor({ timeout: 5000 })
          await later(1000)
          assert.deepEqual(await page.evaluate(() => window.claims), [], `${where}: points, a rank or the upgrade sheet`)
          await assertNeverFree(page)
        }
        await typeWine(page, 'Twenty First')
        await refused('a typed wine')
        assert.equal(await page.getByPlaceholder('e.g. Barolo Riserva').inputValue(), 'Twenty First')
        assert.equal(await keptOnPhone(page), FREE_WINE_LIMIT, 'the cellar is as it was')
        assert.equal(await outbox(page).then((waiting) => waiting.length), 0)
        // The server catches up, and the same form saves it: points and all.
        wines.full = false
        await page.locator('.wine-form-submit').click()
        await form.waitFor({ state: 'detached' })
        await page.waitForFunction(() => window.claims.some((claim) => claim.includes('xp-toast') || claim.includes('rank-reveal')))
        const reveal = page.locator('.rank-reveal-panel')
        if (await reveal.waitFor({ timeout: 1500 }).then(() => true, () => false)) await reveal.getByRole('button').last().click()
        await tab(page, 'Cellar')
        assert.equal((await segments(page))[0], `Tried (${FREE_WINE_LIMIT + 1})`)
        // Want to try, then Mark as tried.
        wines.full = true
        await page.locator('.cellar-segment-btn').nth(1).click()
        await page.getByRole('button', { name: /Mark as tried/ }).first().click()
        await form.waitFor()
        await later(3000)
        await page.evaluate(() => (window.claims = []))
        await refused('mark as tried')
        assert.equal(await keptOnPhone(page), FREE_WINE_LIMIT + 1, 'still on the wishlist')
        // Cancel, and it is where it was.
        await form.locator('.modal-header').getByRole('button').first().click()
        await form.waitFor({ state: 'detached' })
        assert.deepEqual(await segments(page), [`Tried (${FREE_WINE_LIMIT + 1})`, `Want to try (${FREE_WISHLIST_LIMIT})`])
      })
    }))
  },
  '94 save: while one is out, a second tap does nothing, and the form says it is saving and stays put (#525)': async () => {
    // A server that takes its time, and accepts.
    const posts = []
    const slow = (request) => (request.method === 'POST' ? (posts.push(request.body), later(2000)) : undefined)
    await withApp({ account: 'pro', routes: { '/rest/v1/wines': slow } }, async (page) => {
      await page.waitForLoadState('networkidle')
      const form = page.locator('.wine-form-modal')
      const submit = page.locator('.wine-form-submit')
      const saveTwice = async (where) => {
        const before = posts.length
        await submit.click()
        await later(100)
        await submit.evaluate((button) => button.click())
        await form.getByRole('button', { name: 'Saving…', exact: true }).waitFor({ timeout: 1500 })
        assert.equal(await submit.isDisabled(), true, `${where}: save can be tapped again`)
        assert.equal(await form.getByRole('button', { name: 'Close' }).isDisabled(), true, `${where}: the form can be closed`)
        await form.evaluate((element) => element.requestSubmit())
        await page.keyboard.press('Escape')
        await later(200)
        assert.equal(await page.getByText('Already in your cellar').count(), 0, `${where}: a duplicate of itself`)
        assert.equal(await form.count(), 1, `${where}: closed while saving`)
        await form.waitFor({ state: 'detached', timeout: 8000 })
        await later(500)
        assert.equal(posts.length - before, 1, `${where}: sent once`)
      }
      await typeWine(page, 'Twice Tapped')
      await saveTwice('add')
      const reveal = page.locator('.rank-reveal-panel')
      if (await reveal.waitFor({ timeout: 1500 }).then(() => true, () => false)) await reveal.getByRole('button').last().click()
      await tab(page, 'Cellar')
      await page.locator('.cellar-segment-btn').nth(1).click()
      await page.getByRole('button', { name: /Mark as tried/ }).first().click()
      await form.waitFor()
      await saveTwice('mark as tried')
    })
    // A quick answer never shows it.
    await withApp({ account: 'pro' }, async (page) => {
      await page.waitForLoadState('networkidle')
      await page.evaluate(() => {
        window.sawSaving = false
        new MutationObserver(() => (window.sawSaving ||= document.body.innerText.includes('Saving…'))).observe(document.body, { childList: true, subtree: true, characterData: true })
      })
      await typeWine(page, 'Quick Answer')
      await page.locator('.wine-form-submit').click()
      await page.locator('.wine-form-modal').waitFor({ state: 'detached' })
      assert.equal(await page.evaluate(() => window.sawSaving), false)
    })
    // Refused after half a second: the double tap keeps what was typed (Add, then Mark as tried).
    const sent = []
    const refuse = (request) => (request.method === 'POST' ? (sent.push(request.body), later(500).then(() => ({ status: 400, body: { code: 'P0001', message: 'Free cellar is full.' } }))) : undefined)
    await missedMember({ extraRoutes: { '/rest/v1/wines': refuse } }, async (page, store) => {
      await page.reload()
      await store.asked(1)
      store.answer(1, 'unconfirmed')
      await later(1500)
      await isPro(page)
      await page.evaluate(() => {
        window.claims = []
        new MutationObserver(() => {
          for (const claim of document.querySelectorAll('.xp-toast, .pro-paywall, .rank-reveal-panel, .duplicate-wine-dialog, [aria-labelledby="duplicate-wine-title"]')) window.claims.push(claim.className)
        }).observe(document, { childList: true, subtree: true })
      })
      const form = page.locator('.wine-form-modal')
      const submit = page.locator('.wine-form-submit')
      const refusedTwice = async (where) => {
        const before = sent.length
        await submit.click()
        await later(150)
        await submit.evaluate((button) => button.click())
        await form.getByRole('alert').getByText("Couldn't save that. Please try again.", { exact: true }).waitFor({ timeout: 5000 })
        await later(1000)
        assert.equal(sent.length - before, 1, `${where}: sent once`)
        assert.deepEqual(await page.evaluate(() => window.claims), [], `${where}: points, a rank, a sheet or a duplicate`)
        assert.doesNotMatch(await text(page), /Saved to your cellar|didn't fit/)
        assert.equal(await submit.isEnabled(), true, `${where}: can try again`)
        assert.equal((await outbox(page)).length, 0)
      }
      await typeWine(page, 'Twenty First')
      await refusedTwice('add')
      assert.equal(await page.getByPlaceholder('e.g. Barolo Riserva').inputValue(), 'Twenty First')
      // Closing works again once the answer is in.
      await form.getByRole('button', { name: 'Close' }).click()
      await form.waitFor({ state: 'detached' })
      await tab(page, 'Cellar')
      await page.locator('.cellar-segment-btn').nth(1).click()
      await page.getByRole('button', { name: /Mark as tried/ }).first().click()
      await form.waitFor()
      await later(3000)
      await page.evaluate(() => (window.claims = []))
      await refusedTwice('mark as tried')
    })
  },
  '95 save: a new wine\'s badge is announced once, whatever else changes while it is on its way (#525)': async () => {
    await Promise.all(['a favourite meanwhile', 'the first progress sync meanwhile'].map(async (meanwhile) => {
      const events = []
      let posts = 0
      const sync = meanwhile.includes('sync')
      const sent = Promise.withResolvers()
      let asked = 0
      let hold = false
      const routes = {
        '/rest/v1/activity_events': (request) => {
          if (request.method === 'POST') events.push(...[request.body].flat().filter((row) => row.event_type === 'badge_unlock').map((row) => `${row.payload.badge_id} ${row.payload.tier}`))
          return undefined
        },
        // The first wine sent is the new one.
        '/rest/v1/wines': (request) => (request.method === 'POST' && posts++ === 0 ? later(2500) : undefined),
        // The first progress sync asks this (the second time it is asked) and then reads the cellar: held until the save is out.
        ...(sync ? { '/rest/v1/profiles': (request) => (request.url.search.includes('select=progress_generation') && hold && ++asked === 2 ? sent.promise : undefined) } : {}),
      }
      await withApp({ account: 'pro', routes }, async (page) => {
        if (sync) {
          // Opened again, so the sync is still on its way when the wine is saved.
          await page.waitForLoadState('networkidle')
          hold = true
          await page.reload()
          await page.locator('.wine-list .wine-name').first().waitFor()
          await later(1500)
        }
        await page.evaluate(() => {
          const seen = new WeakSet()
          window.badgeToasts = []
          new MutationObserver(() => {
            for (const toast of document.querySelectorAll('.badge-toast')) {
              if (seen.has(toast)) continue
              seen.add(toast)
              window.badgeToasts.push(toast.querySelector('.badge-toast-title').textContent)
            }
          }).observe(document, { childList: true, subtree: true })
        })
        if (!sync) await page.waitForLoadState('networkidle')
        await typeWine(page, 'Twenty Fifth')
        await page.locator('.wine-form-submit').click()
        if (sync) {
          assert.equal(asked, 2, 'the sync is waiting')
          sent.resolve()
        }
        if (!sync) {
          // The form covers the app, so the tab and the card behind it are pressed from the page.
          await tab(page, 'Cellar')
          await page.locator('.wine-list [aria-label*="avorite "]').first().evaluate((button) => button.click())
          await later(300)
          assert.equal(await page.locator('.wine-form-modal').count(), 1, 'pressed while the save was out')
          assert.equal(posts, 2, 'the favourite was sent meanwhile')
        }
        await page.locator('.wine-form-modal').waitFor({ state: 'detached', timeout: 12_000 })
        const reveal = page.locator('.rank-reveal-panel')
        if (await reveal.waitFor({ timeout: 1500 }).then(() => true, () => false)) await reveal.getByRole('button').last().click()
        await later(2000)
        const toasts = await page.evaluate(() => window.badgeToasts)
        assert.equal(toasts.filter((title) => title.includes('First Pour')).length, 1, `${meanwhile}: toasts ${JSON.stringify(toasts)}`)
        assert.equal(events.filter((event) => event.startsWith('first_pour')).length, 1, `${meanwhile}: feed ${JSON.stringify(events)}`)
        assert.equal(new Set(events).size, events.length, `${meanwhile}: told twice`)
      })
    }))
  },
  '96 save: one that is never answered is given up after 12 seconds, kept on the phone and sent again, once (#525)': async () => {
    await Promise.all(['pro', 'guest'].map(async (account) => {
      const posts = []
      const hang = (request) => (request.method === 'POST' && posts.push([request.body].flat()[0].id) === 1 ? new Promise(() => {}) : undefined)
      await withApp({ account, routes: { '/rest/v1/wines': hang } }, async (page) => {
        await page.waitForLoadState('networkidle')
        await watchSends(page)
        await typeWine(page, 'No Answer')
        await page.locator('.wine-form-submit').click()
        const form = page.locator('.wine-form-modal')
        await form.getByRole('button', { name: 'Saving…', exact: true }).waitFor({ timeout: 1500 })
        assert.notEqual(await form.locator('.wine-form-body').getAttribute('inert'), null, `${account}: typing now would be lost`)
        assert.deepEqual(await outbox(page, await savedUser(page)), ['upsert No Answer'], `${account}: not on the phone while it waits`)
        await form.waitFor({ state: 'detached', timeout: 15_000 })
        await page.locator('.toast').filter({ hasText: 'Saved on this phone.' }).waitFor({ timeout: 2000 })
        assert.deepEqual(await page.evaluate(() => window.cancelled), ['wines'], `${account}: still out`)
        // Sent again after 5 seconds, as the same wine.
        await page.waitForFunction(() => !Object.keys(localStorage).some((key) => key.includes('cellar-outbox')), null, { timeout: 12_000 })
        assert.deepEqual([posts.length, new Set(posts).size], [2, 1], account)
        const reveal = page.locator('.rank-reveal-panel')
        if (await reveal.waitFor({ timeout: 1500 }).then(() => true, () => false)) await reveal.getByRole('button').last().click()
        await later(1500)
        assert.equal(await page.evaluate(() => window.pointsSaid.length), 1, `${account}: points`)
        await page.reload()
        await page.waitForLoadState('networkidle')
        await tab(page, 'Cellar')
        assert.equal(await page.locator('.wine-list .wine-name').filter({ hasText: 'No Answer' }).count(), 1, account)
      })
    }))
    // Closed by force during the wait: the next launch sends it, once.
    const posts = []
    const hang = (request) => (request.method === 'POST' && posts.push([request.body].flat()[0].id) === 1 ? new Promise(() => {}) : undefined)
    await withApp({ account: 'pro', routes: { '/rest/v1/wines': hang } }, async (page) => {
      await page.waitForLoadState('networkidle')
      await typeWine(page, 'Closed Early')
      await page.locator('.wine-form-submit').click()
      await later(1500)
      await page.reload()
      await page.waitForFunction(() => !Object.keys(localStorage).some((key) => key.includes('cellar-outbox')), null, { timeout: 12_000 })
      await page.waitForLoadState('networkidle')
      await tab(page, 'Cellar')
      assert.equal(await page.locator('.wine-list .wine-name').filter({ hasText: 'Closed Early' }).count(), 1)
      assert.deepEqual([posts.length, new Set(posts).size], [2, 1])
    })
  },
  '97 save: a photo upload that is never answered is cancelled, and the wine waits on the phone with its photo (#525)': async () => {
    const posts = []
    const seen = (request) => void (request.method === 'POST' && posts.push([request.body].flat()[0]))
    await withApp({ account: 'pro', routes: { '/rest/v1/wines': seen } }, async (page) => {
      await page.waitForLoadState('networkidle')
      let uploads = 0
      await page.context().route('**/storage/v1/object/wine-photos/**', (route) =>
        route.request().method() === 'POST' && ++uploads === 1 ? undefined : route.fallback())
      await watchSends(page)
      await typeWine(page, 'Slow Photo')
      const photo = await page.screenshot({ clip: { x: 0, y: 0, width: 8, height: 8 } })
      await page.locator('.wine-form-modal').getByRole('button', { name: /More details/ }).click()
      await page.locator('.wine-form-modal input[type=file][multiple]').setInputFiles({ name: 'bottle.png', mimeType: 'image/png', buffer: photo })
      await page.locator('.wine-form-modal img').first().waitFor()
      await page.locator('.wine-form-submit').click()
      await page.locator('.wine-form-modal').waitFor({ state: 'detached', timeout: 15_000 })
      await page.locator('.toast').filter({ hasText: 'Saved on this phone.' }).waitFor({ timeout: 2000 })
      assert.deepEqual(await page.evaluate(() => window.cancelled), ['wine-photos'])
      assert.equal(posts.length, 0, 'the given-up save went on to the wine')
      assert.deepEqual(await outbox(page), ['upsert Slow Photo'])
      await page.waitForFunction(() => !Object.keys(localStorage).some((key) => key.includes('cellar-outbox')), null, { timeout: 12_000 })
      assert.deepEqual([uploads, posts.length, posts[0].photo_urls.length], [2, 1, 1])
    })
  },
  '98 save: the form closes once the wine is in the account, whatever the reads after it do (#525)': async () => {
    await Promise.all(['profile', 'invite check'].map(async (stuck) => {
      let hung = false
      let asked = 0
      const hang = () => (hung ? (asked++, new Promise(() => {})) : undefined)
      const routes = stuck === 'profile' ? { 'GET /rest/v1/profiles': hang } : { '/rest/v1/rpc/retry_referral_qualification': hang }
      await withApp({ account: 'pro', routes }, async (page) => {
        await page.waitForLoadState('networkidle')
        await typeWine(page, 'Rated Bottle')
        await page.getByRole('slider', { name: /Enjoyment/ }).press('End')
        hung = true
        await page.locator('.wine-form-submit').click()
        await page.locator('.wine-form-modal').waitFor({ state: 'detached', timeout: 5000 })
        await later(500)
        assert.ok(asked > 0, `${stuck}: never asked`)
        assert.deepEqual(await outbox(page), [], stuck)
      })
    }))
  },
  '99 large text, a full free cellar and unsent changes: the first line of the first wine still shows, and everything above it stays readable and 44px to tap (#542)': async () => {
    const shown = ['red', 'white'].flatMap((theme) => [125, 135, 150].flatMap((textScale) => [1, 12].map((count) => ({ theme, textScale, count }))))
    const wrong = []
    // Four at a time: each opens its own page.
    const open = async () => {
      for (let look; (look = shown.shift()); ) {
        const { count, ...rest } = look
        await withApp({ account: 'free', tabBar: 'ios', size: '375x667', ...rest, routes: wineWrites(() => BUSY).routes }, async (page) => {
          // Edits to wines already in the cellar, so it stays exactly full.
          await page.evaluate(([key, cache, count]) => {
            const tried = JSON.parse(localStorage.getItem(cache)).filter((wine) => wine.status !== 'wishlist')
            localStorage.setItem(key, JSON.stringify(tried.slice(-count).map((wine, n) => ({ op: 'upsert', wine, queuedAt: n + 1 }))))
          }, [`decanti.cellar-outbox.v1.${USER_ID}`, `decanti.cellar-cache.v1.${USER_ID}`, count])
          await page.reload()
          await expectUnsent(page, count)
          for (const [segment, list, sentence] of [
            ['Tried', '.wine-list', `You've used all ${FREE_WINE_LIMIT} free wines.`],
            ['Want to try', '.wishlist-list', `You've used all ${FREE_WISHLIST_LIMIT} free wishlist spots.`],
          ]) {
            const name = `${Object.values(rest).join(' ')}, ${count} unsent, ${segment}`
            await page.locator('.cellar-segment-btn').filter({ hasText: segment }).click()
            await page.locator(`${list} .wine-name`).first().waitFor()
            assert.equal(await page.locator('.limit-banner > span').innerText(), sentence, name)
            const seen = await page.evaluate((list) => {
              const wine = document.querySelector(`${list} .wine-name`)
              const words = document.createRange()
              words.selectNodeContents(wine)
              const line = [...words.getClientRects()].find((box) => box.width > 0)
              const rows = ['.cellar-load-error', '.cellar-segment', '.cellar-summary', '.limit-banner', '.cellar-search-row', '.cellar-chip', '.wine-card, .wishlist-card']
                .map((part) => [part, document.querySelector(part)?.getBoundingClientRect()]).filter(([, box]) => box)
              return {
                // Its letters and the whole line they sit on.
                bottom: Math.max(line.bottom, wine.getBoundingClientRect().top + parseFloat(getComputedStyle(wine).lineHeight)),
                overlap: rows.slice(1).filter(([, box], n) => box.top < rows[n][1].bottom).map(([part]) => `${part} overlaps the row above it`),
                spilled: [...document.querySelectorAll('.limit-banner > *, .cellar-segment-btn, .load-error > *')].filter((element) => {
                  const [inner, outer] = [element.getBoundingClientRect(), element.parentElement.getBoundingClientRect()]
                  const text = document.createRange()
                  text.selectNodeContents(element)
                  const words = text.getBoundingClientRect()
                  return inner.top < outer.top || inner.bottom > outer.bottom || words.left < inner.left - 0.5 || words.right > inner.right + 0.5 || words.top < outer.top || words.bottom > outer.bottom
                }).map((element) => `"${element.textContent}" spills out`),
              }
            }, list)
            const bar = page.viewportSize().height - TAB_BAR_PX
            if (seen.bottom > bar) wrong.push(`${name}: no wine shows (the first line of its name ends at ${Math.round(seen.bottom)}px, the tab bar starts at ${bar}px)`)
            wrong.push(...[...(await shortTaps(page)), ...seen.overlap, ...seen.spilled].map((what) => `${name}: ${what}`))
            if (process.env.HARNESS_SHOTS) await page.screenshot({ path: `${process.env.HARNESS_SHOTS}/full-${name.replace(/[ ,]+/g, '-')}.png` })
          }
          await page.locator('.cellar-segment-btn').filter({ hasText: 'Tried' }).click()
          await page.locator('.limit-banner').getByRole('button', { name: 'Upgrade' }).click()
          await page.locator('.pro-paywall').filter({ hasText: 'Your cellar is full' }).waitFor()
        })
      }
    }
    await Promise.all(Array.from({ length: 4 }, open))
    // With no banner in between, the summary sits right on the search box: Pro, and a
    // free account with room, whose counter is in the summary (19 of 20).
    ACCOUNTS.nearlyFull = { tried: FREE_WINE_LIMIT - 1, wishlist: 2, pro: false, scansUsed: 0 }
    try {
      for (const [account, textScale] of [['pro', 115], ['pro', 125], ['pro', 135], ['pro', 150], ['nearlyFull', 110], ['nearlyFull', 120], ['nearlyFull', 130], ['nearlyFull', 140], ['nearlyFull', 148], ['nearlyFull', 150]]) {
        await withApp({ account, tabBar: 'ios', size: '375x667', textScale }, async (page) => {
          wrong.push(...(await shortTaps(page)).map((what) => `${account} ${textScale}: ${what}`))
        })
      }
    } finally {
      delete ACCOUNTS.nearlyFull
    }
    assert.equal(wrong.length, 0, wrong.join('\n'))
  },
  '100 Ad privacy choices is in More only when Google requires it, on every plan: it fits, arrives without a jump, opens one form and says why when it cannot (#558, criteria 7 to 10)': async () => {
    const row = (page) => page.getByRole('button', { name: /^Ad privacy choices/ })
    const forms = (page) => page.evaluate(() => window.harnessPhone.privacyForms)
    const labels = (page) => page.locator('#settings-group-help').locator('xpath=..').locator('.settings-menu-row-label').allInnerTexts()
    await Promise.all(['guest', 'free', 'pro'].flatMap((account) => ['REQUIRED', 'NOT_REQUIRED', 'UNKNOWN'].map((privacyOptions) => withApp({ account, phone: 'android', privacyOptions }, async (page) => {
      await tab(page, 'More')
      await page.getByRole('link', { name: 'Privacy policy' }).waitFor()
      assert.deepEqual((await labels(page)).slice(-2), privacyOptions === 'REQUIRED' ? ['Privacy policy', 'Ad privacy choices'] : ['Terms of use', 'Privacy policy'], `${account} ${privacyOptions}`)
    }))))
    await withApp({ account: 'free' }, async (page) => {
      await tab(page, 'More')
      await page.getByRole('link', { name: 'Privacy policy' }).waitFor()
      assert.equal(await row(page).count(), 0, 'the web')
    })
    await Promise.all(looks.map((look) => withApp({ account: 'free', phone: 'ios', privacyOptions: 'REQUIRED', tabBar: 'ios', ...look }, async (page) => {
      const name = Object.values(look).join(' ')
      await tab(page, 'More')
      await row(page).scrollIntoViewIfNeeded()
      await page.locator('.content').evaluate((content) => content.scrollTo(0, content.scrollHeight))
      await assertClearOfTabBar(row(page))
      const neighbour = await page.getByRole('link', { name: 'Privacy policy' }).boundingBox()
      const box = await row(page).boundingBox()
      assert.deepEqual([box.x, box.width, box.height >= 44], [neighbour.x, neighbour.width, true], name)
      assert.ok(await row(page).evaluate((button) => [button, ...button.querySelectorAll('span')].every((part) => part.scrollWidth <= part.clientWidth + 1 || getComputedStyle(part).display === 'inline')), `${name}: cut off`)
      assert.equal(await row(page).locator('.settings-menu-row-detail').innerText(), 'Review or change your consent for ads')
    })))
    // Google's answer is slow: the row comes while More is open, and nothing on screen moves.
    await withApp({ account: 'free', phone: 'ios', privacyOptions: 'REQUIRED' }, async (page) => {
      await page.addInitScript(() => { window.harnessPhone.consentAnswer = new Promise((resolve) => { window.answerConsent = resolve }) })
      await page.reload()
      await page.locator('.app-launch-overlay').waitFor({ state: 'detached' })
      await tab(page, 'More')
      const content = page.locator('.content')
      const policy = page.getByRole('link', { name: 'Privacy policy' })
      await policy.waitFor()
      await content.evaluate((element) => element.scrollTo(0, element.scrollHeight))
      const before = [await content.evaluate((element) => element.scrollTop), (await policy.boundingBox()).y]
      assert.equal(await row(page).count(), 0)
      await page.evaluate(() => window.answerConsent())
      await row(page).waitFor()
      assert.deepEqual([await content.evaluate((element) => element.scrollTop), (await policy.boundingBox()).y], before)
      // Repeat taps open one form; closing it says nothing.
      for (let i = 0; i < 3; i++) await row(page).click({ force: true })
      await later(300)
      assert.equal(await forms(page), 1)
      await page.evaluate(() => window.harnessPhone.endPrivacyForm())
      await later(300)
      assert.equal(await page.locator('.toast').count(), 0)
      for (const [offline, words] of [[false, "Couldn't open privacy choices. Try again."], [true, 'Connect to the internet to do this.']]) {
        await page.context().setOffline(offline)
        const opened = await forms(page)
        await row(page).click()
        await page.waitForFunction((count) => window.harnessPhone.privacyForms > count, opened)
        await page.evaluate(() => window.harnessPhone.endPrivacyForm('Form failed'))
        await page.locator('.toast').filter({ hasText: words }).waitFor({ timeout: 3000 })
        assert.equal(await row(page).count(), 1, words)
      }
    })
  },
  '101 ads: no consent form, tracking prompt or banner before the plan is known, so never for Pro; a free account gets them after (#558)': async () => {
    const adCalls = (page) => page.evaluate(() => window.harnessPhone.adCalls)
    const FIRST_RUN = { eea: ['showConsentForm', 'requestTrackingAuthorization', 'showBanner'], other: ['requestTrackingAuthorization', 'showBanner'] }
    const expectAds = async (page, ads) => {
      await page.waitForFunction(() => window.harnessPhone.adCalls.includes('showBanner'), null, { timeout: 8000 })
      assert.deepEqual(await adCalls(page), FIRST_RUN[ads])
    }
    const slowBy = (ms) => ({ [PROFILES]: () => later(ms).then(() => undefined) })
    // Someone signs in on a phone that knows nothing about them.
    for (const emailAccount of ['pro', 'free']) {
      await Promise.all([0, 150, 300, 600].flatMap((ms) => ['eea', 'other'].map((ads) => withApp({ account: 'signed-out', emailAccount, phone: 'ios', ads, routes: slowBy(ms) }, async (page) => {
        await later(1500)
        assert.deepEqual(await adCalls(page), [], 'signed out')
        await signIn(page)
        if (emailAccount === 'free') return expectAds(page, ads)
        await later(4000)
        assert.deepEqual(await adCalls(page), [], `Pro, ${ads}, profile ${ms} ms late`)
      }))))
    }
    // The profile can't be read: nothing, until it can.
    await Promise.all(['pro', 'free'].flatMap((account) => [['failed', DOWN], ['never answered', new Promise(() => {})]].map(([how, answer]) => {
      const server = planServer(account)
      server.down = answer
      return withApp({ account: 'signed-out', emailAccount: account, phone: 'ios', ads: 'eea', routes: { [PROFILES]: (request) => (request.method === 'GET' && server.down !== undefined ? server.down : undefined) } }, async (page) => {
        await signIn(page)
        await later(12_000)
        assert.deepEqual(await adCalls(page), [], `${account}, ${how}`)
        server.down = undefined
        await page.evaluate(() => window.dispatchEvent(new Event('online')))
        if (account === 'free') return expectAds(page, 'eea')
        await later(4000)
        assert.deepEqual(await adCalls(page), [], `${account}, ${how}, then read`)
      })
    })))
    // A photo save answers without the invite end date, so after a failed read it says nothing about the plan. (A name can't be saved then: 114.)
    await Promise.all([0, 600].map((ms) => {
      const server = planServer('free')
      server.set({ pro_until: new Date(NOW + 30 * DAY).toISOString() })
      server.down = DOWN
      const routes = { [PROFILES]: async (request) => {
        if (request.method === 'GET') await later(ms)
        return server.routes[PROFILES](request)
      } }
      return withApp({ account: 'free', phone: 'ios', ads: 'eea', routes }, async (page) => {
        const where = `invite Pro, photo saved after a failed read, profile ${ms} ms late`
        // The saved photo is public: the page shows it without a sign-in.
        await page.context().route('**/storage/v1/object/public/**', (route) => route.fulfill({ status: 204 }))
        await openEditProfile(page)
        await later(2000)
        assert.deepEqual(await adCalls(page), [], where)
        // The server is back, and nothing has asked it again yet.
        server.down = undefined
        const saved = page.waitForResponse((response) => response.request().method() === 'PATCH' && response.url().includes(PROFILES))
        const png = await page.screenshot({ clip: { x: 0, y: 0, width: 8, height: 8 } })
        await page.locator('.account-panel input[type="file"]').setInputFiles({ name: 'me.png', mimeType: 'image/png', buffer: png })
        await saved
        await later(4000)
        assert.deepEqual(await adCalls(page), [], where)
      })
    }))
    // Pro from an invite, which the paid flag doesn't show.
    const invited = planServer('free')
    invited.set({ pro_until: new Date(NOW + 30 * DAY).toISOString() })
    await withApp({ account: 'free', phone: 'ios', ads: 'eea', routes: invited.routes }, async (page) => {
      await later(4000)
      assert.deepEqual(await adCalls(page), [], 'invite Pro')
    })
    // The server says free and the store never answers: the ads wait 10 seconds for it, not for ever.
    await withApp({ account: 'signed-out', emailAccount: 'free', phone: 'ios', ads: 'eea', store: true }, async (page) => {
      await page.exposeFunction('harnessReconcile', () => new Promise(() => {}))
      await signIn(page)
      await later(5000)
      assert.deepEqual(await adCalls(page), [], 'still asking the store')
      await expectAds(page, 'eea')
    })
  },
  '102 Ad privacy choices says "Opening…" from the tap, in the same room, ignores more taps, and is called off by leaving More (#558)': async () => {
    const row = (page) => page.getByRole('button', { name: /^Ad privacy choices/ })
    const forms = (page) => page.evaluate(() => window.harnessPhone.privacyForms)
    const busy = async (page) => [await row(page).getAttribute('aria-busy'), (await row(page).innerText()).includes('Opening…')]
    await Promise.all(looks.map((look) => withApp({ account: 'free', phone: 'ios', privacyOptions: 'REQUIRED', tabBar: 'ios', ...look }, async (page) => {
      const name = Object.values(look).join(' ')
      await tab(page, 'More')
      await row(page).waitFor()
      await page.locator('.content').evaluate((content) => content.scrollTo(0, content.scrollHeight))
      const before = await row(page).boundingBox()
      assert.deepEqual(await busy(page), [null, false], name)
      await row(page).click()
      assert.deepEqual(await busy(page), ['true', true], name)
      assert.deepEqual(await row(page).boundingBox(), before, `${name}: it moved`)
      await assertClearOfTabBar(row(page))
      for (let i = 0; i < 3; i++) await row(page).click({ force: true })
      assert.equal(await forms(page), 1, name)
      await page.evaluate(() => window.harnessPhone.endPrivacyForm())
      await page.locator('.settings-menu-row[aria-busy]').waitFor({ state: 'detached' })
    })))
    await Promise.all([
      // The launch's check never finishes, so Google isn't asked for the form yet: leaving More calls it off.
      withApp({ account: 'free', phone: 'ios', privacyOptions: 'REQUIRED' }, async (page) => {
        await page.addInitScript(() => { window.harnessPhone.consentAnswer = new Promise((resolve) => { window.answerConsent = resolve }) })
        await page.reload()
        await page.locator('.app-launch-overlay').waitFor({ state: 'detached' })
        await tab(page, 'More')
        await row(page).waitFor({ timeout: 15_000 })
        await row(page).click()
        assert.deepEqual(await busy(page), ['true', true])
        await tab(page, 'Cellar')
        await page.evaluate(() => window.answerConsent())
        await later(1000)
        assert.deepEqual([await forms(page), await page.locator('.toast').count()], [0, 0])
        await tab(page, 'More')
        assert.deepEqual(await busy(page), [null, false])
      }),
      // Google's form never comes: the next tap after the limit says so, and the one after that tries again.
      withApp({ account: 'free', phone: 'ios', privacyOptions: 'REQUIRED' }, async (page) => {
        await page.addInitScript(() => {
          const real = window.setTimeout
          window.setTimeout = (run, ms, ...args) => real(run, ms === 30_000 ? 1000 : ms, ...args)
        })
        await page.reload()
        await page.locator('.app-launch-overlay').waitFor({ state: 'detached' })
        await tab(page, 'More')
        await row(page).click()
        await later(1500)
        assert.deepEqual([await busy(page), await page.locator('.toast').count()], [['true', true], 0])
        await row(page).click({ force: true })
        await page.locator('.toast').filter({ hasText: "Couldn't open privacy choices. Try again." }).waitFor({ timeout: 3000 })
        assert.deepEqual([await busy(page), await forms(page)], [[null, false], 1])
        await row(page).click()
        assert.equal(await forms(page), 2)
      }),
    ])
  },
  '103 held wine: a 21st wine added offline by a member the server missed stays, with all that was typed, through a force-quit, and lands once when the purchase does (#564, criteria 1, 3 and 4)': async () => {
    await Promise.all(looks.map(async (look) => {
      const where = Object.values(look).join(' ')
      const cap = fullCellar()
      await missedMember({ ...look, extraRoutes: cap.routes }, async (page, store, server) => {
        await startMissed(page, store)
        await page.context().setOffline(true)
        await typeWine(page, NAME_21)
        const form = page.locator('.wine-form-modal')
        await form.getByRole('slider', { name: /Enjoyment/ }).press('End')
        await form.getByRole('button', { name: /More details/ }).click()
        await form.getByLabel('Tasting notes').fill('Violets, and a long finish')
        await form.locator('input[type=file][multiple]').setInputFiles({ name: 'bottle.png', mimeType: 'image/png', buffer: await page.screenshot({ clip: { x: 0, y: 0, width: 8, height: 8 } }) })
        await form.locator('img').first().waitFor()
        await saveWine(page)
        // Behind it in the queue: an edit and a removal.
        await page.getByRole('button', { name: /^(Unf|F)avorite Barolo Riserva/ }).first().click()
        await deleteWine(page, 'Whispering Angel')
        await later(1000)
        await page.evaluate(() => (window.said = []))
        await page.context().setOffline(false)
        await expectUnsent(page, 1)
        await unsentLine(page).getByRole('button', { name: 'Try again' }).waitFor()
        assert.deepEqual(await outbox(page), [`upsert ${NAME_21}`], where)
        assert.deepEqual([cap.arrived.includes('Barolo Riserva'), cap.arrived.includes('removal')], [true, true], `${where}: the changes behind it`)
        const intact = async (when) => {
          await wineCard(page, NAME_21).waitFor()
          const [{ wine }] = await page.evaluate((id) => JSON.parse(localStorage.getItem(`decanti.cellar-outbox.v1.${id}`)), USER_ID)
          assert.deepEqual([wine.name, wine.notes, wine.rating > 0, wine.photos.length, wine.photos[0].startsWith('data:image/')], [NAME_21, 'Violets, and a long finish', true, 1, true], `${where} ${when}`)
          await wineCard(page, NAME_21).locator('.wine-name').click()
          const sheet = page.locator('.wine-detail-sheet')
          await sheet.getByText('Violets, and a long finish').waitFor()
          await sheet.locator('img[src^="data:image/"]').first().waitFor()
          await sheet.getByRole('button', { name: 'Close' }).first().click()
          await sheet.waitFor({ state: 'detached' })
          assert.deepEqual(await page.evaluate(() => window.said.filter((words) => !/back online|saved on this phone/i.test(words))), [], `${where} ${when}: said`)
          await assertNeverFree(page)
          if (process.env.HARNESS_SHOTS) await page.screenshot({ path: `${process.env.HARNESS_SHOTS}/held-${where} ${when}.png`.replaceAll(' ', '-') })
        }
        await later(1500)
        await intact('reconnected')
        await page.reload()
        await store.asked(2)
        store.answer(2, 'unconfirmed')
        await expectUnsent(page, 1)
        await intact('started again')
        // Linked at last: the next launch's check confirms it, and nobody taps anything.
        await page.reload()
        await store.asked(3)
        await expectUnsent(page, 1)
        // Past the retry after 5 seconds: the next is 15 later, so only the answer can send it now.
        await later(7000)
        cap.full = false
        server.set({ is_pro: true })
        const asked = Date.now()
        store.answer(3, 'confirmed')
        await unsentGone(page, 3000)
        assert.ok(Date.now() - asked < 3000, where)
        await later(2500)
        assert.deepEqual([await outbox(page), cap.arrived.filter((name) => name === NAME_21).length], [[], 1], `${where}: once`)
        assert.deepEqual(await page.evaluate(() => window.said), [], `${where}: points, a badge or a toast again`)
        assert.equal(await wineCard(page, NAME_21).count(), 1, where)
        await assertNeverFree(page)
      })
    }))
  },
  '104 held wine: a wine to try marked as tried offline, and an online save the busy server then calls one too many, wait as well (#564, criteria 2 and 4)': async () => {
    await Promise.all(['marked offline', 'busy, then full'].map(async (how) => {
      const offline = how === 'marked offline'
      const cap = fullCellar()
      await missedMember({ extraRoutes: cap.routes }, async (page, store) => {
        await startMissed(page, store)
        const name = offline ? 'Brunello di Montalcino' : NAME_21
        if (offline) {
          await page.context().setOffline(true)
          await page.locator('.cellar-segment-btn').nth(1).click()
          await page.locator('.wishlist-card').filter({ hasText: name }).getByRole('button', { name: /Mark as tried/ }).click()
          await page.locator('.wine-form-modal').waitFor()
          await saveWine(page)
          await later(1000)
          await page.context().setOffline(false)
        } else {
          cap.busy = 1
          await typeWine(page, name)
          await saveWine(page)
        }
        await expectUnsent(page, 1)
        // Past the first retry, which is told the cellar is full.
        await later(7000)
        assert.ok(cap.refused > 0, `${how}: never refused`)
        await expectUnsent(page, 1)
        await page.locator('.cellar-segment-btn').nth(0).click()
        await wineCard(page, name).waitFor()
        assert.deepEqual(await outbox(page), [`upsert ${name}`], how)
        assert.equal((await segments(page))[0], `Tried (${FREE_WINE_LIMIT + 1})`, how)
        assert.doesNotMatch(await page.evaluate(() => window.said.join('\n')), /didn't fit/, how)
        await assertNeverFree(page)
        // The server catches up by itself, and the next try is enough.
        cap.full = false
        await page.evaluate(() => (window.said = []))
        await unsentLine(page).getByRole('button', { name: 'Try again' }).click()
        await unsentGone(page)
        await later(2000)
        assert.deepEqual([await outbox(page), cap.arrived.filter((one) => one === name).length, await page.evaluate(() => window.said)], [[], 1, []], how)
      })
    }))
  },
  '105 held wine: not Pro, or no longer, and the refusal is the usual one: said once, the wine gone, within 10 seconds of the free plan showing (#564, criteria 5 and 8)': async () => {
    const dropped = async (page, how, cap, limit) => {
      const start = Date.now()
      await page.locator('.toast').filter({ hasText: "Some wines saved on this phone didn't fit in your free cellar, so they're not in your account." }).waitFor({ timeout: limit })
      await wineCard(page, NAME_21).waitFor({ state: 'detached', timeout: Math.max(1000, limit - (Date.now() - start)) }).catch((error) => { throw new Error(`${how}: still on screen\n${error.message}`) })
      assert.deepEqual([await outbox(page), cap.arrived.includes(NAME_21)], [[], false], how)
      assert.equal(await unsentLine(page).count(), 0, how)
    }
    const addOffline = async (page) => {
      await page.context().setOffline(true)
      await typeWine(page, NAME_21)
      await saveWine(page)
      await later(1000)
    }
    await Promise.all([
      // Free with room for one, which another phone has taken since. No store check holds this up.
      (async () => {
        const cap = fullCellar()
        ACCOUNTS.oneLeft = { ...ACCOUNTS.free, tried: FREE_WINE_LIMIT - 1 }
        try {
          await withApp({ account: 'oneLeft', store: true, routes: cap.routes }, async (page) => {
            await page.waitForLoadState('networkidle')
            await addOffline(page)
            await page.context().setOffline(false)
            await dropped(page, 'free', cap, 10_000)
          })
        } finally {
          delete ACCOUNTS.oneLeft
        }
      })(),
      ...['inactive', 'unknown'].map(async (answer) => {
        const cap = fullCellar()
        await missedMember({ extraRoutes: cap.routes }, async (page, store) => {
          await startMissed(page, store)
          await addOffline(page)
          await page.context().setOffline(false)
          await expectUnsent(page, 1)
          await page.reload()
          await store.asked(2)
          await expectUnsent(page, 1)
          assert.doesNotMatch(await page.evaluate(() => window.said.join('\n')), /didn't fit/, answer)
          // Past the retry after 5 seconds: the next is 15 later.
          await later(7000)
          store.answer(2, answer)
          await isFree(page)
          await dropped(page, answer, cap, 5000)
        })
      }),
      // The 7 days ran out while the profile couldn't be read. Only its whole read fails: the cellar's load asks that table for one column first.
      (async () => {
        const cap = fullCellar()
        let down = false
        const unread = ({ url }) => (down && url.searchParams.get('select')?.includes('referral_code') ? DOWN : undefined)
        await missedMember({ extraRoutes: { ...cap.routes, [`GET ${PROFILES}`]: unread } }, async (page, store) => {
          await startMissed(page, store)
          await addOffline(page)
          await setPlan(page, RUN_OUT)
          down = true
          await relaunch(page)
          await isFree(page)
          await page.context().setOffline(false)
          await dropped(page, 'ran out', cap, 10_000)
        })
      })(),
      // Refused for another reason: dropped under Pro as ever, and the held wine stays.
      (async () => {
        const cap = fullCellar()
        cap.reject = 'Bad Words'
        await missedMember({ extraRoutes: cap.routes }, async (page, store) => {
          await startMissed(page, store)
          await fillOutbox(page, ['Bad Words'])
          await page.reload()
          await store.asked(2)
          store.answer(2, 'unconfirmed')
          await page.locator('.toast').filter({ hasText: "Some changes saved on this phone couldn't be saved to your account." }).waitFor()
          await wineCard(page, 'Bad Words').waitFor({ state: 'detached' })
          assert.deepEqual(await outbox(page), [], 'other refusal')
        })
      })(),
    ])
  },
  '106 held wine: an edit keeps the latest, removing it clears the line, and it waits through a sign-out for its own account (#564, criteria 6 and 7)': async () => {
    const hold = async (page, store) => {
      await startMissed(page, store)
      await page.context().setOffline(true)
      await typeWine(page, NAME_21)
      await saveWine(page)
      await later(1000)
      await page.context().setOffline(false)
      await expectUnsent(page, 1)
    }
    await Promise.all([
      (async () => {
        const cap = fullCellar()
        await missedMember({ extraRoutes: cap.routes }, async (page, store) => {
          await hold(page, store)
          const heart = page.getByRole('button', { name: new RegExp(`^(Unf|F)avorite ${NAME_21}`) }).first()
          await heart.click()
          await later(1500)
          assert.equal(await heart.getAttribute('aria-pressed'), 'true')
          assert.deepEqual(await outbox(page), [`upsert ${NAME_21}`])
          await expectUnsent(page, 1)
          await page.reload()
          await store.asked(2)
          store.answer(2, 'unconfirmed')
          await expectUnsent(page, 1)
          assert.equal(await heart.getAttribute('aria-pressed'), 'true', 'after a restart')
          await deleteWine(page, NAME_21)
          await unsentGone(page)
          await later(1500)
          assert.deepEqual([await outbox(page), await wineCard(page, NAME_21).count(), cap.arrived.includes(NAME_21)], [[], 0, false])
        })
      })(),
      // The same person next, or someone else in between, whose free plan takes the saved one off this phone.
      ...['same', 'other'].map(async (who) => {
        const cap = fullCellar()
        await missedMember({ ...(who === 'same' ? { emailAccount: undefined } : {}), extraRoutes: cap.routes }, async (page, store) => {
          await hold(page, store)
          await signOut(page)
          const dialog = page.getByRole('alertdialog')
          assert.match(await dialog.innerText(), /1 change hasn't reached your account/)
          await dialog.getByRole('button', { name: 'Sign out' }).click()
          await page.locator('.auth-choices').waitFor()
          await signIn(page)
          await store.asked(2)
          if (who === 'other') {
            store.answer(2, 'inactive')
            await later(2000)
            await tab(page, 'Cellar')
            await page.locator('.wine-list .wine-name').first().waitFor()
            assert.deepEqual([await savedUser(page), await wineCard(page, NAME_21).count(), await unsentLine(page).count(), (await savedPlan(page)).plan], [SECOND_USER_ID, 0, 0, null])
            await signInFirstPersonAgain(page)
            await store.asked(3)
          }
          // The queue has been answered "full" before the store says anything.
          const refused = cap.refused
          await later(2500)
          assert.deepEqual(await outbox(page), [`upsert ${NAME_21}`], `${who}: while the store is asked`)
          assert.ok(cap.refused > 0 && refused > 0, who)
          store.answer(who === 'other' ? 3 : 2, 'unconfirmed')
          await isPro(page)
          await tab(page, 'Cellar')
          await expectUnsent(page, 1)
          await wineCard(page, NAME_21).waitFor()
          assert.doesNotMatch(await page.evaluate(() => window.said.join('\n')), /didn't fit/, who)
          assert.deepEqual(await outbox(page), [`upsert ${NAME_21}`], who)
        })
      }),
    ])
  },
  '107 held wine: importing a Decanti file meanwhile saves what it brought, and the held wine goes on waiting (#564)': async () => {
    await Promise.all(['another wine', 'the held wine too'].map(async (what) => {
      const cap = fullCellar()
      await missedMember({ extraRoutes: cap.routes }, async (page, store) => {
        await startMissed(page, store)
        await page.context().setOffline(true)
        await typeWine(page, NAME_21)
        await saveWine(page)
        await later(1000)
        await page.context().setOffline(false)
        await expectUnsent(page, 1)
        const wishlist = async () => Number((await segments(page))[1].match(/\d+/)[0])
        const before = await wishlist()
        const rows = await page.evaluate((key) => {
          const [{ wine }] = JSON.parse(localStorage.getItem(key))
          return [wine, { ...wine, id: crypto.randomUUID(), name: 'Imported One', status: 'wishlist' }]
        }, `decanti.cellar-outbox.v1.${USER_ID}`)
        const file = what === 'another wine' ? [rows[1]] : [{ ...rows[0], notes: 'From the file' }, rows[1]]
        await page.locator('input[type=file][accept="application/json"]').setInputFiles({ name: 'decanti.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(file)) })
        await later(2500)
        assert.doesNotMatch(await page.evaluate(() => window.said.join('\n')), /Decanti export|didn't fit/, what)
        assert.ok(cap.arrived.some((names) => names.includes('Imported One')), `${what}: not saved`)
        const check = async (when) => {
          await page.locator('.cellar-segment-btn').nth(0).click()
          await wineCard(page, NAME_21).waitFor()
          assert.equal(await wishlist(), before + 1, `${what} ${when}`)
          await expectUnsent(page, 1)
          const queued = await page.evaluate((key) => JSON.parse(localStorage.getItem(key)), `decanti.cellar-outbox.v1.${USER_ID}`)
          assert.deepEqual(queued.map(({ wine }) => [wine.name, wine.notes === 'From the file']), [[NAME_21, what !== 'another wine']], `${what} ${when}`)
        }
        await check('imported')
        await page.reload()
        await store.asked(2)
        store.answer(2, 'unconfirmed')
        await expectUnsent(page, 1)
        await check('started again')
      })
    }))
  },
  '108 held wine: a failed profile read after someone else is no answer, and a save cut off by a force-quit counts as made under Pro (#564, criterion 7)': async () => {
    await Promise.all(['unconfirmed', 'inactive'].map(async (answer) => {
      const cap = fullCellar()
      let down = false
      const unread = ({ url }) => (down && url.searchParams.get('select')?.includes('referral_code') ? DOWN : undefined)
      await missedMember({ extraRoutes: { ...cap.routes, [`GET ${PROFILES}`]: unread } }, async (page, store) => {
        await startMissed(page, store)
        await page.context().setOffline(true)
        await typeWine(page, NAME_21)
        await saveWine(page)
        await later(1000)
        await page.context().setOffline(false)
        await expectUnsent(page, 1)
        await signOut(page)
        await page.getByRole('alertdialog').getByRole('button', { name: 'Sign out' }).click()
        await page.locator('.auth-choices').waitFor()
        await signIn(page)
        await store.asked(2)
        store.answer(2, 'inactive')
        await later(2000)
        // The first person's profile can't be read on their return: only its whole read fails.
        down = true
        const refused = cap.refused
        await signInFirstPersonAgain(page)
        await later(3000)
        await tab(page, 'Cellar')
        await wineCard(page, NAME_21).waitFor()
        assert.ok(cap.refused > refused, 'never refused')
        assert.deepEqual(await outbox(page), [`upsert ${NAME_21}`], 'unread')
        assert.doesNotMatch(await page.evaluate(() => window.said.join('\n')), /didn't fit/)
        // Read at the next launch: then it is an answer.
        down = false
        await page.reload()
        await store.asked(3)
        store.answer(3, answer)
        if (answer === 'unconfirmed') {
          await expectUnsent(page, 1)
          await wineCard(page, NAME_21).waitFor()
          assert.deepEqual(await outbox(page), [`upsert ${NAME_21}`], answer)
        } else {
          await page.locator('.toast').filter({ hasText: "didn't fit in your free cellar" }).waitFor({ timeout: 10_000 })
          await wineCard(page, NAME_21).waitFor({ state: 'detached' })
          assert.deepEqual(await outbox(page), [], answer)
        }
      })
    }))
    const cap = fullCellar()
    const post = cap.routes['POST /rest/v1/wines']
    let hang = false
    cap.routes['POST /rest/v1/wines'] = (request) => (hang ? new Promise(() => {}) : post(request))
    await missedMember({ extraRoutes: cap.routes }, async (page, store) => {
      await startMissed(page, store)
      hang = true
      await typeWine(page, NAME_21)
      await page.locator('.wine-form-modal button[type=submit]').click()
      await page.waitForFunction((key) => localStorage.getItem(key) !== null, `decanti.cellar-outbox.v1.${USER_ID}`)
      const [entry] = await page.evaluate((key) => JSON.parse(localStorage.getItem(key)), `decanti.cellar-outbox.v1.${USER_ID}`)
      assert.equal(entry.pro, true, 'not marked while on its way')
    })
  },
  '109 held wine: two held wines a free account is then refused are said once (#564, criterion 5)': async () => {
    const cap = fullCellar()
    const post = cap.routes['POST /rest/v1/wines']
    let release
    let slow = false
    cap.routes['POST /rest/v1/wines'] = (request) => {
      if (!slow || ![request.body].flat().some((row) => row.name === 'Twenty Second')) return post(request)
      slow = false
      return new Promise((resolve) => (release = () => resolve(post(request))))
    }
    await missedMember({ extraRoutes: cap.routes }, async (page, store) => {
      await startMissed(page, store)
      await page.context().setOffline(true)
      for (const name of [NAME_21, 'Twenty Second']) {
        await typeWine(page, name)
        await saveWine(page)
        await later(500)
      }
      await page.context().setOffline(false)
      await expectUnsent(page, 2)
      // The second is still on its way when the store says no.
      slow = true
      await page.reload()
      await store.asked(2)
      await later(1500)
      assert.ok(release, 'the second was never sent')
      store.answer(2, 'inactive')
      await isFree(page)
      release()
      await later(4000)
      assert.deepEqual(await outbox(page), [])
      assert.equal(await page.evaluate(() => window.said.filter((words) => /didn't fit/.test(words)).length), 1)
    })
  },
  '110 held wine: after someone else, an edit whose own profile read says free is no answer until the launch has asked the store (#564, criterion 7)': async () => {
    await Promise.all(['slow store', 'failed read'].flatMap((how) => ['unconfirmed', 'inactive'].map(async (answer) => {
      const where = `${how}, ${answer}`
      const cap = fullCellar()
      let down = false
      let reads = 0
      const profile = ({ url }) => {
        if (!url.searchParams.get('select')?.includes('referral_code')) return undefined
        reads++
        return down ? DOWN : undefined
      }
      await missedMember({ extraRoutes: { ...cap.routes, [`GET ${PROFILES}`]: profile } }, async (page, store) => {
        await startMissed(page, store)
        await page.context().setOffline(true)
        await typeWine(page, NAME_21)
        await saveWine(page)
        await later(1000)
        await page.context().setOffline(false)
        await expectUnsent(page, 1)
        await signOut(page)
        await page.getByRole('alertdialog').getByRole('button', { name: 'Sign out' }).click()
        await page.locator('.auth-choices').waitFor()
        await signIn(page)
        await store.asked(2)
        store.answer(2, 'inactive')
        await later(2000)
        down = how === 'failed read'
        await signInFirstPersonAgain(page)
        if (how === 'slow store') await store.asked(3)
        await later(3000)
        down = false
        await tab(page, 'Cellar')
        // Another rated wine: saving it reads the profile, which says free.
        const before = reads
        await page.getByRole('button', { name: /^(Unf|F)avorite Barolo Riserva/ }).first().click()
        await later(9000)
        assert.ok(reads > before, `${where}: the edit read no profile`)
        assert.deepEqual(await outbox(page), [`upsert ${NAME_21}`], `${where}: before the store answers`)
        await wineCard(page, NAME_21).waitFor()
        assert.doesNotMatch(await page.evaluate(() => window.said.join('\n')), /didn't fit/, where)
        // A launch whose read failed asked the store nothing: the edit runs it again.
        await store.asked(3)
        store.answer(3, answer)
        if (answer === 'unconfirmed') {
          await isPro(page)
          await tab(page, 'Cellar')
          await later(2500)
          assert.deepEqual(await outbox(page), [`upsert ${NAME_21}`], where)
          await wineCard(page, NAME_21).waitFor()
          assert.doesNotMatch(await page.evaluate(() => window.said.join('\n')), /didn't fit/, where)
        } else {
          await page.locator('.toast').filter({ hasText: "didn't fit in your free cellar" }).waitFor({ timeout: 10_000 })
          await wineCard(page, NAME_21).waitFor({ state: 'detached' })
          assert.deepEqual([await outbox(page), cap.arrived.includes(NAME_21)], [[], false], where)
          assert.equal(await page.evaluate(() => window.said.filter((words) => /didn't fit/.test(words)).length), 1, where)
        }
      })
    })))
  },
  '111 store wait: a store that never answers holds the profile, Edit profile, the ranking question and the quiz card for 5 seconds, and nobody\'s Pro changes (#564 gap 3, criteria 1, 2 and 6)': async () => {
    ACCOUNTS.none = { ...ACCOUNTS.free, tried: 0 }
    try {
      await Promise.all(looks.flatMap((look) => ['free', 'member'].map((who) => withSilentStore(who, look, async (page, store, server) => {
        const where = `${who} ${Object.values(look).join(' ')}`
        server.set({ ranking_preference: null })
        await watchForFree(page)
        await page.reload()
        const asked = await askedAt(store, 1)
        // Before the limit: as on `main`.
        await openProfile(page)
        await page.getByText('Loading profile…', { exact: true }).waitFor()
        await later(asked + 3500 - Date.now())
        assert.ok(await page.getByText('Loading profile…', { exact: true }).isVisible(), `${where}: before the limit`)
        assert.equal(await rankingQuestion(page).count(), 0, where)
        // The ranking question is asked over whatever is open, so it is the first to be seen.
        await rankingQuestion(page).waitFor({ timeout: 20_000 })
        const took = Date.now() - asked
        assert.ok(took > 4500 && took < 8000, `${where}: shown after ${took} ms`)
        await rankingQuestion(page).getByRole('button', { name: /not now/i }).click()
        assert.equal(await page.locator('.profile-panel-name').innerText(), 'Harper Ness', where)
        assert.equal(await page.locator('.profile-panel .pro-badge').count(), who === 'member' ? 1 : 0, where)
        const name = await openEditProfile(page)
        assert.equal(await name.inputValue(), 'Harper Ness', where)
        assert.ok(await page.getByRole('button', { name: 'Save name' }).isEnabled(), where)
        await tab(page, 'Cellar')
        // Long past the limit, and past the 10 seconds after which this open counts as one that couldn't confirm the plan.
        await later(asked + 13_000 - Date.now())
        if (who === 'free') {
          await isFree(page)
          assert.deepEqual(await savedPlan(page), { flag: null, plan: null }, where)
        } else {
          await isPro(page)
          await assertNeverFree(page)
          const { flag, plan } = await savedPlan(page)
          assert.deepEqual([flag, plan.accountId, plan.paid, plan.unconfirmedOpens], ['active', USER_ID, true, 1], where)
          assert.equal(await page.locator('.pro-paywall').count(), 0, where)
        }
      }))))
      // The quiz card is offered in an empty cellar.
      await Promise.all(looks.flatMap((look) => ['free', 'member'].map((who) => withSilentStore(who, { ...look, account: 'none' }, async (page, store) => {
        const where = `quiz, ${who} ${Object.values(look).join(' ')}`
        await page.evaluate((key) => localStorage.removeItem(key), `decanti.taste-quiz-skipped.v1.${USER_ID}`)
        await page.reload()
        const asked = await askedAt(store, 1)
        await later(asked + 3500 - Date.now())
        assert.equal(await page.locator('.taste-quiz-prompt').count(), 0, `${where}: before the limit`)
        await page.locator('.taste-quiz-prompt').waitFor({ timeout: 20_000 })
        const took = Date.now() - asked
        assert.ok(took > 4500 && took < 8000, `${where}: shown after ${took} ms`)
      }))))
    } finally {
      delete ACCOUNTS.none
    }
    // The open that uses up the 140 ends Pro 10 seconds in, as before, and the ads follow; until then none.
    const ads = { phone: 'ios', ads: 'eea' }
    const adCalls = (page) => page.evaluate(() => window.harnessPhone.adCalls)
    await Promise.all([140, 1].map((opens) => missedMember(ads, async (page, store) => {
      await setPlan(page, { unconfirmedSince: NOW - DAY, unconfirmedOpens: opens })
      await page.reload()
      const asked = await askedAt(store, 1)
      await later(asked + 8000 - Date.now())
      await isPro(page)
      assert.deepEqual(await adCalls(page), [], `${opens} opens`)
      await later(asked + 14_000 - Date.now())
      if (opens === 1) {
        await isPro(page)
        assert.deepEqual([await adCalls(page), (await savedPlan(page)).plan.unconfirmedOpens], [[], 2])
      } else {
        await isFree(page)
        assert.ok((await adCalls(page)).includes('showBanner'), 'the 141st open is free, ads and all')
      }
    })))
  },
  '112 store wait: an answer after the limit still counts, at 5 and 15 seconds, and one for someone who has left does nothing (#564 gap 3, criterion 4)': async () => {
    const sizes = looks.filter(({ textScale }) => textScale === 100)
    const answers = ['confirmed', 'unconfirmed', 'inactive', 'unknown']
    const cases = [5500, 15_000].flatMap((after) => ['free', 'member'].flatMap((who) => answers.map((answer, n) => ({ after, who, answer, look: sizes[n] }))))
    for (const after of [5500, 15_000]) {
      await Promise.all(cases.filter((one) => one.after === after).map(({ who, answer, look }) => withSilentStore(who, look, async (page, store, server) => {
        const where = `${who}, ${answer} after ${after} ms`
        await page.reload()
        const asked = await askedAt(store, 1)
        await openProfile(page)
        await page.locator('.profile-panel').waitFor({ timeout: 8000 })
        assert.equal(await page.locator('.profile-panel .pro-badge').count(), who === 'member' ? 1 : 0, where)
        // A name being typed when the answer comes is left alone.
        const name = await openEditProfile(page)
        await name.fill('Half typ')
        await later(asked + after - Date.now())
        if (answer === 'confirmed') server.set({ is_pro: true })
        store.answer(1, answer)
        await later(2000)
        assert.equal(await name.inputValue(), 'Half typ', where)
        await tab(page, 'Cellar')
        if (answer === 'confirmed' || answer === 'unconfirmed') {
          await isPro(page)
          await assertConfirmed(page, where)
          await openProfile(page)
          await page.locator('.profile-panel .pro-badge').waitFor()
        } else {
          await isFree(page)
          assert.deepEqual(await savedPlan(page), { flag: null, plan: null }, where)
          await openProfile(page)
          assert.equal(await page.locator('.profile-panel .pro-badge').count(), 0, where)
        }
        assert.equal(await page.locator('.profile-panel-name').innerText(), 'Harper Ness', where)
      })))
    }
    // Nobody, or someone else, is in when it comes.
    await Promise.all(['nobody', 'other'].flatMap((who) => ['confirmed', 'unconfirmed'].map((answer) => missedMember({}, async (page, store) => {
      const where = `${answer}, ${who}`
      await page.reload()
      await store.asked(1)
      await openProfile(page)
      await page.locator('.profile-panel').waitFor({ timeout: 8000 })
      await signOut(page)
      await page.locator('.auth-choices').waitFor()
      if (who === 'other') {
        await signIn(page)
        const asked = await askedAt(store, 2)
        // The first person's limit says nothing about this one.
        await openProfile(page)
        await later(asked + 3000 - Date.now())
        assert.ok(await page.getByText('Loading profile…', { exact: true }).isVisible(), where)
        store.answer(2, 'inactive')
        await page.locator('.profile-panel').waitFor()
        await page.getByRole('button', { name: 'Stats (Pro feature)' }).waitFor()
      }
      const before = await savedPlan(page)
      store.answer(1, answer)
      await later(1500)
      assert.deepEqual(await savedPlan(page), before, where)
      if (who === 'nobody') return assert.ok(await page.locator('.auth-choices').isVisible())
      await page.getByRole('button', { name: 'Stats (Pro feature)' }).waitFor()
      assert.equal(await page.locator('.profile-panel-name').innerText(), 'Sam Vale')
    }))))
  },
  '113 store wait: past the limit a wine save or a name edit that reads "free" ends no saved Pro, and a saved name stays (#564 gap 3, criterion 5)': async () => {
    await Promise.all(['inactive', 'unconfirmed'].flatMap((answer) => [false, true].map((readsFail) => missedMember({}, async (page, store, server) => {
      const where = `${answer}${readsFail ? ', later reads fail' : ''}`
      await watchForFree(page)
      await page.reload()
      await store.asked(1)
      const name = await openEditProfile(page)
      await page.waitForFunction(() => document.querySelector('.account-profile-form input').value === 'Harper Ness', null, { timeout: 8000 })
      await name.fill('Harper N')
      await tap(page, 'Save name')
      await page.getByText('Display name saved.').waitFor()
      await later(1000)
      await tab(page, 'Cellar')
      await favorite(page)
      await later(1000)
      await isPro(page)
      await assertNeverFree(page)
      assert.equal((await savedPlan(page)).flag, 'active', where)
      // On a weak signal the answer can come and the reads after it fail: the name read at the start is old by then.
      if (readsFail) server.down = DOWN
      store.answer(1, answer)
      await later(2500)
      if (answer === 'inactive') await isFree(page)
      else {
        await isPro(page)
        await assertNeverFree(page)
      }
      await openProfile(page)
      assert.equal(await page.locator('.profile-panel-name').innerText(), 'Harper N', where)
    }))))
  },
  '114 store wait: with no profile read, Edit profile shows no made-up name and saves nothing (#564 gap 3, criterion 3)': async () => {
    await Promise.all(looks.flatMap((look) => ['asking the store', 'failed read'].map((how) => missedMember(look, async (page, store, server) => {
      const where = `${how} ${Object.values(look).join(' ')}`
      let saves = 0
      page.on('request', (request) => (saves += request.method() === 'PATCH' && request.url().includes(PROFILES) ? 1 : 0))
      const failed = how === 'failed read'
      if (failed) server.down = DOWN
      await page.reload()
      if (!failed) await store.asked(1)
      const name = await openEditProfile(page)
      if (failed) await later(2000)
      const save = page.getByRole('button', { name: 'Save name' })
      assert.deepEqual([await name.inputValue(), await save.isDisabled()], ['', true], where)
      // Neither the heading nor the field offers a name, or looks like it takes one.
      assert.deepEqual(await page.evaluate(() => {
        const field = document.querySelector('.account-profile-form input')
        return [document.querySelector('.account-hero-name'), field.placeholder, getComputedStyle(field).opacity]
      }), [null, '', '0.5'], where)
      await name.focus()
      await page.keyboard.type('Typed too soon')
      await page.keyboard.press('Enter')
      await later(500)
      assert.deepEqual([await name.inputValue(), saves], ['', 0], where)
      const { fits, tall } = await save.evaluate((button) => ({ fits: button.scrollWidth <= button.clientWidth + 1, tall: button.getBoundingClientRect().height }))
      assert.ok(fits, `${where}: ${tall}`)
      // Read at last: the real name, and it can be saved.
      if (failed) {
        server.down = undefined
        await goOnline(page)
        await store.asked(1)
      }
      await page.waitForFunction(() => document.querySelector('.account-profile-form input').value === 'Harper Ness', null, { timeout: 8000 })
      await name.fill('Harper N')
      await save.click()
      await page.getByText('Display name saved.').waitFor()
      assert.equal(saves, 1, where)
      // Without a connection, a name that was read can be typed over: saving says why not, and keeps it.
      await page.context().setOffline(true)
      await later(500)
      await name.fill('Someone Else')
      await save.click()
      await page.locator('.toast').filter({ hasText: NEEDS_CONNECTION }).waitFor()
      assert.deepEqual([await name.inputValue(), saves], ['Someone Else', 1], where)
    }))))
    // The phone is online but the server can't be reached, after the name was read: refused the same way.
    await Promise.all(['free', 'pro'].map(async (account) => {
      let down = false
      const fail = () => (down ? { status: 503, body: {} } : undefined)
      await withApp({ account, routes: { [SETTINGS]: fail, [TOKEN]: fail } }, async (page) => {
        let saves = 0
        page.on('request', (request) => (saves += request.method() === 'PATCH' && request.url().includes(PROFILES) ? 1 : 0))
        await openEditProfile(page)
        await page.waitForFunction(() => document.querySelector('.account-profile-form input').value === 'Harper Ness', null, { timeout: 8000 })
        down = true
        await skipAhead(page, 25 * 3_600_000)
        await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
        await tab(page, 'Cellar')
        await page.locator('.cellar-load-error').filter({ hasText: UNREACHABLE_CELLAR }).waitFor({ timeout: 45_000 })
        const name = await openEditProfile(page)
        await name.fill('Someone Else')
        await page.getByRole('button', { name: 'Save name' }).click()
        await page.locator('.toast').filter({ hasText: NEEDS_CONNECTION }).waitFor()
        assert.deepEqual([await name.inputValue(), saves], ['Someone Else', 0], account)
      })
    }))
  },
  '115 store wait: an answer within 5 seconds, an error, or no store at all shows what it always did (#564 gap 3, criterion 7)': async () => {
    const sizes = looks.filter(({ textScale }) => textScale === 100)
    await Promise.all(['confirmed', 'unconfirmed', 'inactive', 'unknown'].flatMap((answer, n) => ['free', 'member'].map((who) => withSilentStore(who, sizes[n], async (page, store, server) => {
      const where = `${who}, ${answer}`
      await page.reload()
      const asked = await askedAt(store, 1)
      await openProfile(page)
      await later(asked + 2000 - Date.now())
      assert.ok(await page.getByText('Loading profile…', { exact: true }).isVisible(), `${where}: waiting`)
      if (answer === 'confirmed') server.set({ is_pro: true })
      store.answer(1, answer)
      await page.locator('.profile-panel').waitFor({ timeout: 5000 })
      const pro = answer === 'confirmed' || answer === 'unconfirmed'
      await page.getByRole('button', { name: pro ? 'Stats' : 'Stats (Pro feature)', exact: true }).waitFor()
      // Nothing changes when the 5 seconds have passed. The points arrive a moment after the profile.
      await later(1000)
      const before = await text(page)
      await later(asked + 7000 - Date.now())
      assert.equal(await text(page), before, where)
      assert.equal(await page.locator('.profile-panel .pro-badge').count(), pro ? 1 : 0, where)
    }))))
    // On the web there is no store to ask.
    await withApp({ account: 'free' }, async (page) => {
      await page.reload()
      await openProfile(page)
      await page.locator('.profile-panel').waitFor({ timeout: 4000 })
    })
  },
  '116 store wait: a held wine, and wines held back for Pro, wait for the answer, not for the limit (#564 gaps 1 and 3)': async () => {
    await Promise.all(['confirmed', 'inactive'].flatMap((answer) => ['same', 'after someone else'].map(async (who) => {
      const where = `${answer}, ${who}`
      const cap = fullCellar()
      await missedMember({ extraRoutes: cap.routes }, async (page, store, server) => {
        await startMissed(page, store)
        await page.context().setOffline(true)
        await typeWine(page, NAME_21)
        await saveWine(page)
        await later(1000)
        await page.context().setOffline(false)
        await expectUnsent(page, 1)
        let n = 2
        if (who === 'same') await page.reload()
        else {
          await signOut(page)
          await page.getByRole('alertdialog').getByRole('button', { name: 'Sign out' }).click()
          await page.locator('.auth-choices').waitFor()
          await signIn(page)
          await store.asked(2)
          store.answer(2, 'inactive')
          await later(2000)
          await signInFirstPersonAgain(page)
          n = 3
        }
        const asked = await askedAt(store, n)
        const refused = cap.refused
        await openProfile(page)
        await page.locator('.profile-panel').waitFor({ timeout: 8000 })
        await tab(page, 'Cellar')
        await later(asked + 11_000 - Date.now())
        assert.ok(cap.refused > refused || cap.refused > 1, `${where}: never refused`)
        assert.deepEqual([await outbox(page), cap.arrived.includes(NAME_21)], [[`upsert ${NAME_21}`], false], `${where}: past the limit`)
        await wineCard(page, NAME_21).waitFor()
        assert.doesNotMatch(await page.evaluate(() => window.said.join('\n')), /didn't fit/, where)
        if (answer === 'confirmed') {
          cap.full = false
          server.set({ is_pro: true })
        }
        store.answer(n, answer)
        if (answer === 'confirmed') {
          await unsentGone(page, 4000)
          await later(1500)
          assert.deepEqual([await outbox(page), cap.arrived.filter((name) => name === NAME_21).length], [[], 1], where)
        } else {
          await page.locator('.toast').filter({ hasText: "didn't fit in your free cellar" }).waitFor({ timeout: 10_000 })
          await wineCard(page, NAME_21).waitFor({ state: 'detached' })
          assert.deepEqual([await outbox(page), cap.arrived.includes(NAME_21)], [[], false], where)
        }
      })
    })))
    // Wines a free plan couldn't take go up once, when Pro is known to be real.
    const cap = fullCellar()
    await missedMember({ extraRoutes: cap.routes }, async (page, store, server) => {
      const key = `decanti.held-back-wines.v1.${USER_ID}`
      await page.evaluate(([to, from]) => {
        const [model] = JSON.parse(localStorage.getItem(from))
        localStorage.setItem(to, JSON.stringify([{ ...model, id: crypto.randomUUID(), name: 'Held Back', status: 'tried' }]))
      }, [key, `decanti.cellar-cache.v1.${USER_ID}`])
      await page.reload()
      const asked = await askedAt(store, 1)
      await later(asked + 7000 - Date.now())
      assert.deepEqual([cap.refused, await page.evaluate((name) => localStorage.getItem(name) !== null, key)], [0, true], 'sent on the limit')
      cap.full = false
      server.set({ is_pro: true })
      store.answer(1, 'confirmed')
      await wineCard(page, 'Held Back').waitFor({ timeout: 8000 })
      assert.equal(await page.evaluate((name) => localStorage.getItem(name), key), null)
    })
  },
  '117 store wait: a guest who signs in to an existing account never sees or saves the guest\'s name as that account\'s (#564 gap 3, criterion 3)': async () => {
    await withApp({ account: 'guest', emailAccount: 'free', phone: 'ios', store: true }, async (page) => {
      // The existing account's store check never answers, so the guest's profile is what the app still holds.
      await page.waitForLoadState('networkidle')
      const store = await holdStoreChecks(page)
      const saves = []
      page.on('request', (request) => request.method() === 'PATCH' && request.url().includes(PROFILES) && saves.push(request.postData()))
      await openSaveSheet(page)
      await startSignIn(page, GOOGLE)
      const signInTitle = await refuseLogin(page, GOOGLE)
      await startSignIn(page, signInTitle)
      await finishSignIn(page)
      await page.getByText('Bring your wines with you?').waitFor({ timeout: 8000 })
      await tap(page, 'Not now')
      await store.asked(1)
      const name = await openEditProfile(page)
      const save = page.getByRole('button', { name: 'Save name' })
      assert.deepEqual([await name.inputValue(), await save.isDisabled()], ['', true])
      assert.doesNotMatch(await page.locator('.account-hero').innerText(), /Guest/)
      await save.click({ force: true })
      await later(500)
      assert.deepEqual(saves, [])
      await page.waitForFunction(() => document.querySelector('.account-profile-form input').value === 'Sam Vale', null, { timeout: 8000 })
      assert.ok(await save.isEnabled())
    })
  },
  '118 store wait: a level that isn\'t known yet isn\'t shown as a lower one (#564 gap 3)': async () => {
    const sizes = looks.filter(({ textScale }) => textScale === 100)
    await Promise.all(['free', 'member'].flatMap((who) => sizes.map((look) => withSilentStore(who, look, async (page, store) => {
      const where = `${who} ${Object.values(look).join(' ')}`
      const level = page.locator('.profile-panel .profile-level')
      // An open where the store answers: the level as it really is.
      await page.reload()
      await store.asked(1)
      store.answer(1, who === 'member' ? 'confirmed' : 'inactive')
      await openProfile(page)
      await level.waitFor()
      await later(2000)
      const known = await level.innerText()
      // Now one where it doesn't.
      await page.reload()
      await store.asked(2)
      await openProfile(page)
      await page.locator('.profile-panel').waitFor({ timeout: 8000 })
      await later(1500)
      assert.equal(await level.count(), 0, `${where}: ${(await level.count()) ? await level.innerText() : ''} against ${known}`)
      store.answer(2, who === 'member' ? 'confirmed' : 'inactive')
      await level.waitFor()
      await later(2000)
      assert.equal(await level.innerText(), known, where)
    }))))
  },
  '119 store wait: the ranking question doesn\'t open over a half-typed account deletion (#564 gap 3)': async () => {
    await Promise.all(['free', 'member'].map((who) => withSilentStore(who, {}, async (page, store, server) => {
      server.set({ ranking_preference: null })
      await page.reload()
      const asked = await askedAt(store, 1)
      await openEditProfile(page)
      await page.locator('.content').getByRole('button', { name: 'Delete account' }).click()
      await page.getByLabel('Type DELETE to confirm').fill('DEL')
      await later(asked + 8000 - Date.now())
      assert.equal(await rankingQuestion(page).count(), 0, who)
      assert.equal(await page.getByLabel('Type DELETE to confirm').inputValue(), 'DEL', who)
      // Put away, it is asked as before.
      await page.locator('.account-delete-form').getByRole('button', { name: 'Cancel' }).click()
      await rankingQuestion(page).waitFor({ timeout: 4000 })
    })))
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
