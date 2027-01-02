/** What the UI checks in scripts/harness/checks/ share. */
import assert from 'node:assert/strict'
import { APP_VERSION_FILE, BACKEND, createBackend, NOW, SECOND_USER_ID, USER_ID } from './backend.mjs'
import { closeBrowser, expireSession, finishSignIn, isAccountData, openApp, openedInBrowser } from './index.mjs'

export const text = (page) => page.evaluate(() => document.body.innerText)
export const segments = (page) => page.locator('.cellar-segment-btn').allInnerTexts()

/** The account's cellar as the app keeps it on the phone. */
export const savedCopy = (page, userId = USER_ID) => page.evaluate((id) => localStorage.getItem(`decanti.cellar-cache.v1.${id}`), userId)

/** Both counts, and every wine in Tried and Want to try, in order. */
export async function shownCellar(page) {
  const counts = await segments(page)
  const tried = await page.locator('.wine-list .wine-name').allInnerTexts()
  await page.locator('.cellar-segment-btn').nth(1).click()
  const wishlist = await page.locator('.wishlist-list .wine-name').allInnerTexts()
  await page.locator('.cellar-segment-btn').nth(0).click()
  return { counts, tried, wishlist }
}

export const SETTINGS = 'GET /auth/v1/settings'
export const SIGN_UP = 'POST /auth/v1/signup'
export const TOKEN = 'POST /auth/v1/token'
export const OFFLINE = 'You need a connection to sign in or try Decanti. Try again when you have signal.'
export const SAVING = 'Saving your account needs a connection. Try again when you have signal.'
/** For a guest whose account isn't back yet, and for anyone else. */
export const RECONNECTING = "Your guest wines are still here. They'll open once we reconnect, which can take a minute."
export const ACCOUNT_RECONNECTING = "You're still signed in. Your cellar will open once we reconnect, which can take a minute."
export const LEFT = "You've left that account. Sign in or try Decanti."
export const APP_ONLY = 'Google and Apple sign-in work in the Decanti app.'
export const WAYS_IN = ['Continue with Apple', 'Continue with Google', 'Try it first, no account needed']
export const TAKEN = 'That login already has a Decanti account. Sign in to it instead, and we will offer to bring your wines over.'
export const notice = (page) => page.locator('.auth-notice').innerText()
export const tap = (page, name) => page.getByRole('button', { name }).click()
export const later = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/** Taps a way in, waits for the answer and checks the words, and that nothing raw or red shows. */
export async function expectNotice(page, button, words) {
  await tap(page, button)
  await page.locator('.auth-notice p').waitFor({ timeout: 12_000 })
  assert.equal(await notice(page), words)
  assert.equal(await page.locator('.auth-notice').getAttribute('role'), 'status')
  assert.equal(await page.locator('.auth-screen .form-error').count(), 0, 'no red error')
  assert.doesNotMatch(await page.locator('.auth-screen').innerText(), /supabase|failed to fetch|load failed|HTTP \d/i)
}

/** Counts requests that make or enter an account. */
export function countSignIns(page) {
  const sent = []
  page.on('request', (request) => {
    const url = new URL(request.url())
    if (request.method() === 'POST' && (url.pathname === '/auth/v1/signup' || url.search.includes('grant_type=password') || url.search.includes('grant_type=id_token'))) sent.push(url.pathname)
  })
  return sent
}

export const savedRefreshToken = (page) => page.evaluate(() => {
  const key = Object.keys(localStorage).find((name) => name.endsWith('-auth-token'))
  return key ? JSON.parse(localStorage.getItem(key)).refresh_token : null
})

/** Moves the page's clock on, so auth-js's minute between failed refreshes needn't be waited out. Then presses `press`, if given. */
export const skipAhead = (page, ms, press = null) => page.evaluate(([ahead, button]) => {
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
export async function welcomeWithSaved(page) {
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
export async function signOut(page) {
  await page.locator('.tabs-dock button').last().click()
  const settings = page.getByRole('button', { name: /^(Account )?[Ss]ettings/ })
  if (await settings.count()) await settings.first().click()
  await page.getByRole('button', { name: 'Sign out' }).click()
}

export const GUEST_STAYS = 'Your guest wines are still here. To use another account, go to More, then Save your account.'
export const ACCOUNT_STAYS = "You're still signed in. To use another account, sign out first."
export const LEAVE = 'Use another account'
/** "Use another account" waits for a minute of failed renewals: moves the clock on in steps until it shows. */
export async function waitToLeave(page) {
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
export async function waitToLeaveUnanswered(page) {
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
export const watchRenewals = (page) => page.addInitScript((label) => {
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
export async function assertOfferedInTime(page, name) {
  const offers = await page.evaluate(() => window.offers)
  assert.ok(offers.length, `${name}: never offered`)
  for (const { at, renewals } of offers) {
    assert.ok(renewals.length >= 2, `${name}: offered after ${renewals.length} renewal(s)`)
    assert.ok(at - renewals[0] >= 60_000, `${name}: offered ${at - renewals[0]}ms after the first renewal`)
  }
}
/** Where these buttons are, and which other control, if any, a tap there would now reach. */
export const spots = (page, selector) => page.evaluate((query) => [...document.querySelectorAll(query)].map((button) => {
  const { x, y, width, height } = button.getBoundingClientRect()
  return { label: button.innerText, x, y, width, height }
}), selector)
export const strangersAt = (page, before) => page.evaluate((places) => places.flatMap(({ label, x, y, width, height }) => {
  const found = new Set()
  for (const across of [0.1, 0.3, 0.5, 0.7, 0.9]) for (let down = 0.05; down < 1; down += 0.1) {
    const control = document.elementFromPoint(x + width * across, y + height * down)?.closest('button, a, input')
    // The code form counts down on its button, and the button that was tapped says it is busy.
    if (control && !/^(Please wait|Connecting)…$/.test(control.innerText) && control.innerText.replace(/\d+/, '') !== label.replace(/\d+/, '')) found.add(`${label} -> ${control.innerText || control.name}`)
  }
  return [...found]
}), before)
/** The email forms, by the button that sends each. */
export const EMAIL_FORMS = ['Sign in', 'Create account', 'Send code']
export const PASSWORD_SIGN_IN = '/auth/v1/token?grant_type=password'
export const DEAD = { status: 400, body: { code: 'refresh_token_not_found', message: 'Invalid Refresh Token' } }

/** Counts every email request: sign-in, sign-up, reset and reset code. */
export function countEmail(page) {
  const sent = []
  page.on('request', (request) => {
    const url = new URL(request.url())
    if (request.method() !== 'POST') return
    if (/\/auth\/v1\/(signup|recover|verify|otp)$/.test(url.pathname) || url.search.includes('grant_type=password')) sent.push(url.pathname + url.search)
  })
  return sent
}

/** Opens one of the email forms from the welcome choices and fills it in. */
export async function fillEmail(page, button = 'Sign in') {
  await tap(page, 'Continue with email')
  if (button === 'Create account') {
    await tap(page, 'Need an account? Sign up')
    await page.locator('[name="displayName"]').fill('Sam Vale')
  }
  if (button === 'Send code') await tap(page, 'Forgot password?')
  await page.locator('[name="email"]').fill('second@example.com')
  if (button !== 'Send code') await page.locator('[name="password"]').fill('not-a-secret')
}
export const submit = (page) => page.locator('.auth-submit').click()
export const typed = (page) => page.locator('.auth-form input').evaluateAll((inputs) => inputs.map((input) => input.value))
export const savedUser = (page) => page.evaluate(() => {
  const key = Object.keys(localStorage).find((name) => name.endsWith('-auth-token'))
  return key ? JSON.parse(localStorage.getItem(key)).user.id : null
})

/** Routes that answer the first person's renewals with `refuse()`, while it gives an answer. */
export const renewing = (refuse) => ({
  [TOKEN]: ({ url, body }) => (url.searchParams.get('grant_type') === 'refresh_token' && body.refresh_token.startsWith('harness-1') ? refuse() : undefined),
})

/** Everything that shows a free plan (#462). */
export const FREE_SIGNS = '.limit-banner, .cellar-free-used, .predicted-score.is-locked, .stats-teaser, .pro-paywall, [aria-label="Stats (Pro feature)"]'
export const PROFILES = '/rest/v1/profiles'
export const DOWN = { status: 500, body: { message: 'down' } }

/** An account whose profile the check can change, or stop answering (`down` is the answer; null drops it). */
export function planServer(account) {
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
export function holdReads(server) {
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

export const savedPlan = (page) => page.evaluate(() => ({ flag: localStorage.getItem('decanti.pro.v1'), plan: JSON.parse(localStorage.getItem('decanti.pro-plan.v1')) }))
export const setPlan = (page, change) => page.evaluate((next) => localStorage.setItem('decanti.pro-plan.v1', JSON.stringify({ ...JSON.parse(localStorage.getItem('decanti.pro-plan.v1')), ...next })), change)

/** Waits until this open has been counted as one that couldn't read the profile, and gives the start of the 7 days. */
export async function clockStarted(page, opens = 1) {
  await page.waitForFunction((n) => JSON.parse(localStorage.getItem('decanti.pro-plan.v1'))?.unconfirmedOpens === n, opens, { timeout: 15_000 })
  return (await savedPlan(page)).plan.unconfirmedSince
}

/** From the next load on, notes every free-plan sign that is ever drawn, however briefly. */
export const watchForFree = (page) => page.addInitScript((signs) => {
  window.freeSeen = []
  new MutationObserver(() => {
    for (const sign of document.querySelectorAll(signs)) window.freeSeen.push(sign.className || sign.ariaLabel)
  }).observe(document, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'aria-label'] })
}, FREE_SIGNS)
export const assertNeverFree = async (page) => assert.deepEqual(await page.evaluate(() => window.freeSeen), [], 'a free-plan sign was drawn')

/** Every request for account data from now on (or only once the next page has loaded: `fromNextLoad`), in order (`GET /rest/v1/wines`), with the body for a write. */
export function recordData(page, { fromNextLoad = false } = {}) {
  const sent = []
  // On a busy machine the page being left can still send its last requests just before it goes (#938).
  let recording = !fromNextLoad
  if (fromNextLoad) page.on('framenavigated', (frame) => (recording ||= frame === page.mainFrame()))
  page.on('request', (request) => {
    if (recording && request.method() !== 'OPTIONS' && isAccountData(request.url())) sent.push({ what: `${request.method()} ${new URL(request.url()).pathname}`, url: request.url(), body: request.postData() })
  })
  return sent
}
export const whatOf = (sent) => sent.map(({ what }) => what)

/** From the next load on: when the first wine showed, and every welcome screen, example cellar, first-run sheet and offline line that was ever drawn. */
export const watchLaunch = (page) => page.addInitScript(() => {
  const began = performance.now()
  window.launch = { wines: null, seen: [] }
  const signs = ['.auth-welcome', '.auth-choices', '.cellar-example', '.user-guide', '.taste-quiz', '.taste-quiz-prompt:not(.guest-save-cellar)', '.ranking-onboarding', '[aria-labelledby="upload-local-title"]', '.cellar-load-error']
  new MutationObserver(() => {
    if (window.launch.wines === null && document.querySelector('.wine-list .wine-name')) window.launch.wines = performance.now() - began
    for (const sign of signs) if (document.querySelector(sign) && !window.launch.seen.includes(sign)) window.launch.seen.push(sign)
  }).observe(document, { childList: true, subtree: true })
})
export const launchOf = (page) => page.evaluate(() => window.launch)

/** Opened an hour or more later: without signal, or with the server failing once `fail` has run. */
export async function reopenLater(page, fail = null) {
  await expireSession(page)
  if (fail) fail()
  else await page.context().setOffline(true)
  await page.reload()
  // A server that never answers is told apart from a slow one after about nine seconds.
  await page.locator('.cellar-load-error').waitFor({ timeout: 13_000 })
}
export const UNREACHABLE_CELLAR = "Couldn't reach your account. Showing the wines saved on this phone."
export const NO_COPY = "Your cellar will show when you're back online."
export const NEEDS_CONNECTION = 'Connect to the internet to do this.'
export const outbox = (page, userId = USER_ID) => page.evaluate((id) => JSON.parse(localStorage.getItem(`decanti.cellar-outbox.v1.${id}`) ?? '[]').map((entry) => `${entry.op} ${entry.wine?.name ?? entry.id}`), userId)
/** What a finger gets on the cellar: each control above the list has to be 44px tall where
 *  a tap lands on it (not its box, which a clipped or covered tap layer overstates). */
export async function shortTaps(page) {
  return page.evaluate(() => {
    const parts = ['.load-error-retry', '.limit-banner .btn', '.cellar-segment-btn', '.cellar-search-input', '.cellar-order-btn', '.cellar-free-used']
    const small = parts.flatMap((part) => [...document.querySelectorAll(part)].flatMap((element) => {
      const box = element.getBoundingClientRect()
      const x = box.left + Math.min(box.width / 2, 30)
      // The free counter can sit at the end of the list, off the screen.
      if (box.top > innerHeight) return []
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
    return small
  })
}

export const looks = ['375x667', '430x932'].flatMap((size) => ['red', 'white'].flatMap((theme) => (size === '375x667' ? [100, 150] : [100]).map((textScale) => ({ size, theme, textScale }))))
export const tab = (page, name) => page.locator('.tabs-dock button').filter({ hasText: name }).evaluate((button) => button.click())

/** Opens the form to type a wine in, and types its name. */
export async function typeWine(page, name) {
  await page.locator('.tab-fab, .tabs-dock button').filter({ hasText: 'Add' }).first().evaluate((button) => button.click())
  await page.getByRole('button', { name: 'Type it in' }).click()
  await page.getByPlaceholder('e.g. Barolo Riserva').fill(name)
  await page.locator('.wine-form-modal .type-chips').getByText('Red', { exact: true }).click()
}
export async function saveWine(page) {
  await page.locator('.wine-form-submit').click()
  await page.locator('.wine-form-modal').waitFor({ state: 'detached' })
  // The reveal of where it ranks.
  const reveal = page.locator('.rank-reveal-panel')
  if (await reveal.waitFor({ timeout: 700 }).then(() => true, () => false)) await reveal.getByRole('button').last().click()
  await tab(page, 'Cellar')
}
export async function deleteWine(page, name) {
  await page.locator('.wine-name').filter({ hasText: name }).first().click()
  await page.getByRole('button', { name: new RegExp(`^Delete ${name}`) }).click()
  await page.getByRole('alertdialog').getByRole('button').first().click()
  await page.locator('.wine-detail-sheet').waitFor({ state: 'detached' })
}

/** The line about changes the account hasn't taken (#524). */
export const UNSENT = /hasn't reached your account yet|haven't reached your account yet|waiting for Pro to be linked/
export const unsentLine = (page) => page.locator('.cellar-load-error').filter({ hasText: UNSENT })
export const unsentWords = (count) => (count === 1 ? "1 change hasn't reached your account yet. It's saved on this phone." : `${count} changes haven't reached your account yet. They're saved on this phone.`)
export const expectUnsent = (page, count, timeout = 12_000) => page.locator('.cellar-load-error .load-error-message').getByText(unsentWords(count), { exact: true }).waitFor({ timeout })
/** The same line when all of them wait for a missed purchase to be linked (#586). */
export const waitingForPro = (count) => (count === 1 ? "1 change is waiting for Pro to be linked. It's saved on this phone." : `${count} changes are waiting for Pro to be linked. They're saved on this phone.`)
export const expectWaitingForPro = (page, count, timeout = 12_000) => page.locator('.cellar-load-error .load-error-message').getByText(waitingForPro(count), { exact: true }).waitFor({ timeout })
/** What is said when a wine is kept until then. */
export const SAVED_UNTIL_PRO = 'Saved on this phone. It reaches your account once Pro is linked.'
export const unsentGone = (page, timeout = 12_000) => unsentLine(page).waitFor({ state: 'detached', timeout })
export const BUSY = { status: 503, body: { message: 'Service Unavailable' } }
/** The database itself says no: nothing was saved. */
export const REFUSED = { status: 400, body: { code: '23514', message: 'violates check constraint' } }
/** Notes which wine and photo requests the app cancelled, and each time it says points were earned. */
export const watchSends = (page) => page.evaluate(() => {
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
export const watchUnsent = (page) => page.addInitScript(() => {
  window.unsentSeen = false
  window.saidUnsent = []
  let last = ''
  new MutationObserver(() => {
    const now = [...document.querySelectorAll('.load-error-message')].some((line) => /reached your account yet|waiting for Pro/.test(line.textContent))
    if (now) window.unsentSeen = true
    const said = [...document.querySelectorAll('[role=status], [role=alert]')].map((region) => region.textContent).filter((words) => /reached your account yet|waiting for Pro/.test(words)).join('|')
    if (said && said !== last) window.saidUnsent.push(said)
    last = said
  }).observe(document, { childList: true, subtree: true, characterData: true })
})
/** Writes to the wines table: `refuse(name or id)` answers a try, and undefined lets it through. `arrived` has each one that did. */
export function wineWrites(refuse) {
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
export const fillOutbox = (page, names, photos = []) => page.evaluate(([key, cache, names, photos]) => {
  const model = JSON.parse(localStorage.getItem(cache))[0]
  localStorage.setItem(key, JSON.stringify(names.map((name, n) => ({ op: 'upsert', wine: { ...model, id: crypto.randomUUID(), name, photos }, queuedAt: n + 1 }))))
}, [`decanti.cellar-outbox.v1.${USER_ID}`, `decanti.cellar-cache.v1.${USER_ID}`, names, photos])
/** A force-quit: the app gets no say in it, so the next load finds the storage as it is now. */
export async function forceQuit(page) {
  const kept = await page.evaluate(() => ({ ...localStorage }))
  const id = String(Math.random())
  await page.addInitScript(([stored, quit]) => {
    if (sessionStorage.getItem('harness.quit') === quit) return
    sessionStorage.setItem('harness.quit', quit)
    localStorage.clear()
    for (const [key, value] of Object.entries(stored)) localStorage.setItem(key, value)
  }, [kept, id])
}
export const hide = (page, hidden) => page.evaluate((state) => {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state })
  document.dispatchEvent(new Event('visibilitychange'))
}, hidden ? 'hidden' : 'visible')
export const TINY_PHOTO = 'data:image/png;base64,iVBORw0KGgo='

export const OFFLINE_CELLAR = "You're offline. Showing the wines saved on this phone."
export async function relaunch(page, message = OFFLINE_CELLAR) {
  await page.reload()
  await page.locator('.cellar-load-error').filter({ hasText: message }).waitFor()
}
export const isPro = (page) => page.getByRole('button', { name: 'Stats', exact: true }).waitFor({ timeout: 8000 })
/** Free at its limits: the banner and the Stats lock. */
export async function isFree(page) {
  await page.getByRole('button', { name: 'Stats (Pro feature)' }).waitFor({ timeout: 8000 })
  await page.locator('.limit-banner').first().waitFor()
}

/** Walks every place a free plan shows, for a Pro account with 24 tried wines that can't reach its profile. */
export async function assertProEverywhere(page, savedNote) {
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
export function twoAccounts() {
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
export async function signIn(page) {
  await tap(page, 'Continue with email')
  const swap = page.getByRole('button', { name: /sign in/i })
  if (!(await page.locator('input[autocomplete="current-password"]').count())) await swap.first().click()
  await page.locator('input[type="email"]').fill('someone@example.com')
  await page.locator('input[type="password"]').fill('correct horse 9')
  await page.locator('form button[type="submit"]').click()
  await page.locator('.tabs-dock').waitFor()
}

export const DAY = 86_400_000
/** A clock that ran out: 8 days since the first open that couldn't read the profile. */
export const RUN_OUT = { seenAt: NOW - DAY, unconfirmedSince: NOW - 8 * DAY, unconfirmedOpens: 3 }
export const comeBack = (page) => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
export const goOnline = (page) => page.evaluate(() => window.dispatchEvent(new Event('online')))
/** The saved plan is Pro with no 7 days running. */
export async function assertConfirmed(page, where) {
  const { flag, plan } = await savedPlan(page)
  assert.deepEqual([flag, plan?.accountId, plan?.unconfirmedSince, plan?.unconfirmedOpens], ['active', USER_ID, null, 0], where)
}
export const openEditProfile = async (page) => {
  await page.locator('.tabs-dock button').last().click()
  await page.getByRole('button', { name: /Edit profile|Account/ }).first().click()
  return page.getByLabel('Display name')
}

/**
 * Holds the launch's store checks of a `store: true` page: `asked(n)` settles when
 * the nth is made, and `answer(n, answer)` answers it (`scripts/harness/store.ts`).
 */
export async function holdStoreChecks(page) {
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
export const missedMember = (options, run) => {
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
/** When the nth store check was made. */
export const askedAt = async (store, n) => {
  await store.asked(n)
  return Date.now()
}
/** A `free` account with nothing saved, or a `member` the server missed; the page's store checks are held either way. */
export const withSilentStore = (who, options, run) => missedMember(options, async (page, store, server) => {
  if (who === 'free') await page.evaluate(() => ['decanti.pro.v1', 'decanti.pro-plan.v1'].forEach((key) => localStorage.removeItem(key)))
  return run(page, store, server)
})
export const openProfile = (page) => page.getByRole('button', { name: 'Profile', exact: true }).evaluate((button) => button.click())
export const rankingQuestion = (page) => page.getByRole('dialog', { name: 'Personalize your rankings' })
/**
 * The app is handed the second person's session with no sign-out in between, as it
 * would be by another tab of this browser.
 */
export const switchToSecondPerson = (page) => page.evaluate(async (backend) => {
  const key = Object.keys(localStorage).find((name) => localStorage.getItem(name)?.includes('refresh_token'))
  const session = await (await fetch(`${backend}/auth/v1/token?grant_type=password`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'someone@example.com', password: 'correct horse 9' }) })).json()
  localStorage.setItem(key, JSON.stringify(session))
  new BroadcastChannel(key).postMessage({ event: 'SIGNED_IN', session })
}, BACKEND)

/**
 * And back: the person `missedMember` started with. Their session has a new refresh token, as every sign-in on the
 * real server does: the app never takes back one that was signed out.
 */
export const signInFirstPersonAgain = (page) => page.evaluate(() => {
  const [key, saved] = JSON.parse(window.sessionStorage.getItem('harness.first'))
  const first = JSON.parse(saved)
  const session = { ...first, refresh_token: `${first.refresh_token}-again-${Date.now()}` }
  localStorage.setItem(key, JSON.stringify(session))
  new BroadcastChannel(key).postMessage({ event: 'SIGNED_IN', session })
})

/** Saves a wine already in the cellar, after which the app reads the profile again. */
export async function favorite(page) {
  const read = page.waitForResponse((response) => response.request().method() === 'GET' && response.url().includes(PROFILES) && response.url().includes('referral_code'))
  await page.locator('.wine-list').getByRole('button', { name: /^(Unf|F)avorite / }).first().click()
  await read
  await later(500)
}

/** Opens the app, runs the check on it and closes it. */
export async function withApp(options, run) {
  const page = await openApp(options)
  try {
    return await run(page)
  } finally {
    await page.close()
  }
}

export const gate = (page) => page.getByRole('dialog', { name: 'Time to update' })
export const APP_STORE = 'https://apps.apple.com/app/id6829230183'
export const PLAY_STORE = 'https://play.google.com/store/apps/details?id=com.northline.decanti'
/** The file on our site, for the stand-in phone's build 100. `answer` can change while the app runs. */
export function versionFile(answer) {
  const server = { answer, asked: 0 }
  const file = (minBuild, more) => ({ ios: { minBuild, ...more }, android: { minBuild, ...more } })
  server.block = () => void (server.answer = file(101))
  server.allow = () => void (server.answer = file(100))
  server.routes = { [APP_VERSION_FILE]: async () => (server.asked++, typeof server.answer === 'function' ? server.answer() : { status: 200, headers: {}, body: server.answer }) }
  if (!answer) server.block()
  return server
}
export const sessions = new WeakMap()
/** The buttons VoiceOver would find. Playwright's own roles don't leave out `inert`. */
export async function readableButtons(page) {
  // Kept open: detaching puts an offline page back online.
  if (!sessions.has(page)) sessions.set(page, await page.context().newCDPSession(page))
  const { nodes } = await sessions.get(page).send('Accessibility.getFullAXTree')
  return nodes.filter((node) => !node.ignored && node.role?.value === 'button').map((node) => node.name?.value)
}
/** Checks that nothing but the update screen can be seen, tapped, focused or read out. */
export async function expectOnlyGate(page, where) {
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

export const GOOGLE = 'Continue with Google'
export const APPLE = 'Continue with Apple'
export const SAVED = 'Account saved. Your cellar is safe.'
/** What the redirect says when that login already has an account; the sheet then says `TAKEN`. */
export const LINKED = 'Identity is already linked to another user'
export const saveSheet = (page) => page.getByRole('dialog', { name: 'Save your account' })
/** A guest's way to the sheet: More, then Save your account. */
export async function openSaveSheet(page) {
  await page.locator('.tabs-dock button').last().click()
  await page.getByRole('button', { name: /^Save your account/ }).click()
  await saveSheet(page).waitFor()
  // Risen all the way.
  await saveSheet(page).locator('.auth-card').evaluate((card) => Promise.all(card.getAnimations().map((rise) => rise.finished)))
}
/** All a sign-in screen shows: its words, what is typed, and each button's place and whether it works. */
export const authState = (page) => page.evaluate(() => {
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
export async function startSignIn(page, button) {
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
export async function cancelSignIn(page, before, messages = []) {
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
export async function refuseLogin(page, button) {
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
export function countExchanges(page) {
  const sent = []
  page.on('request', (request) => { if (request.method() === 'POST' && request.url().includes('grant_type=pkce')) sent.push(request.postDataJSON().auth_code) })
  return sent
}
/** From now on, notes each toast, and each time a sign-in button works while it is on screen. */
export const watchSignIn = (page) => page.evaluate(() => {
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
export async function assertSaved(page, cellar, name) {
  await page.locator('.toast').filter({ hasText: SAVED }).waitFor({ timeout: 5000 })
  await saveSheet(page).waitFor({ state: 'detached' })
  await later(1500)
  assert.deepEqual([await savedUser(page), await page.evaluate(() => window.toastsSeen)], [USER_ID, [SAVED]], name)
  await page.locator('.tabs-dock button').first().click()
  assert.deepEqual(await shownCellar(page), cellar, name)
}

export const CELLAR_FULL = { status: 400, body: { code: 'P0001', message: 'Free cellar is full.' } }
/** A refused save comes back as an update (#581). The database refuses that one only for a wishlist wine marked as tried. */
export const refusedUpdate = ({ method, url, body }) =>
  method === 'PATCH' && body.status === 'tried' && url.searchParams.get('id').startsWith('eq.33333333-0000') ? CELLAR_FULL : undefined

/** The free cap as the database keeps it (#564): the 20 wines it has can change, one more is refused. `busy` answers the next saves 503. */
export function fullCellar() {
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
        return CELLAR_FULL
      }
      return writes.routes['POST /rest/v1/wines'](request)
    },
    'PATCH /rest/v1/wines': (request) => (cap.full ? refusedUpdate(request) : undefined),
  }
  return cap
}
export const NAME_21 = 'Twenty First'
export const wineCard = (page, name) => page.locator('.wine-list .wine-card').filter({ has: page.locator('.wine-name', { hasText: name }) })
/** Opens a `missedMember` page as Pro on the store's word. `window.said` has every toast from each load on. */
export async function startMissed(page, store) {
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

/** Opens one wine of a scan's results in place, if it isn't open: its likely score, taste and buttons are in there (#1017). */
export async function openResult(result) {
  const name = result.locator('.menu-open')
  if ((await name.getAttribute('aria-expanded')) !== 'true') await name.evaluate((button) => button.click())
  await result.locator('.menu-detail').waitFor()
}
export const scanCard = (page) => page.locator('.menu-scan .scan-failed-card')
/** Anything in the card that is cut off, too small to tap, or outside the card or the screen. */
export const cardFaults = (card) => card.evaluate((element) => {
  const wrong = []
  const box = element.getBoundingClientRect()
  if (box.left < 0 || box.right > innerWidth || document.documentElement.scrollWidth > innerWidth) wrong.push('wider than the screen')
  for (const part of element.querySelectorAll('p, button')) {
    const its = part.getBoundingClientRect()
    if (its.left < box.left || its.right > box.right || its.top < box.top || its.bottom > box.bottom) wrong.push(`outside the card: ${part.textContent}`)
    // Measured from the letters: a button's invisible tap area counts as overflow.
    const words = document.createRange()
    words.selectNodeContents(part)
    const letters = words.getBoundingClientRect()
    if (letters.left < its.left - 1 || letters.right > its.right + 1 || letters.top < its.top - 1 || letters.bottom > its.bottom + 1) wrong.push(`cut off: ${part.textContent}`)
    if (part.tagName === 'BUTTON' && its.height < 44) wrong.push(`${its.height}px to tap: ${part.textContent}`)
  }
  return wrong
})
const WINE_LIST = ['RED WINES', '2019 Both Ridge Cabernet Sauvignon, Napa Valley 64', '2021 Plain Creek Pinot Noir, Oregon 48', '2020 Orchard Bend Merlot, Washington 52']
/** Opens Add and scans a photo of a short printed wine list, or of `lines`, as a menu or a shelf. */
export async function scanMenuPhoto(page, mode, lines = WINE_LIST) {
  await page.locator('.tab-fab, .tabs-dock button, [aria-label="Tab bar"] button').filter({ hasText: 'Add' }).first().evaluate((button) => button.click())
  await page.locator('.menu-scan').waitFor()
  await page.locator('.finder-modes').getByText(mode === 'shelf' ? 'Shelf' : 'Menu').evaluate((button) => button.click())
  const photo = await page.evaluate((words) => {
    const canvas = Object.assign(document.createElement('canvas'), { width: 1200, height: 700 })
    const draw = canvas.getContext('2d')
    draw.fillStyle = '#fff'
    draw.fillRect(0, 0, 1200, 700)
    draw.fillStyle = '#000'
    draw.font = '40px serif'
    words.forEach((line, n) => draw.fillText(line, 60, 120 + n * 130))
    return canvas.toDataURL('image/png').split(',')[1]
  }, lines)
  await page.locator(`.menu-scan input[data-scan=${mode}-photos]`).setInputFiles({ name: 'menu.png', mimeType: 'image/png', buffer: Buffer.from(photo, 'base64') })
}

/** Opens the Add tab, whichever bar the page has. */
export const openAdd = (page) => page.locator('.tabs-dock button, [aria-label="Tab bar"] button').filter({ hasText: 'Add' }).first().evaluate((each) => each.click())
/** A failed label scan, in the wine form. */
export const formCard = (page) => page.locator('.scan-box .scan-failed-card')
/** Opens the wine form and scans a label in it. */
export async function scanLabelPhoto(page) {
  await openAdd(page)
  await page.getByRole('button', { name: 'Type it in' }).click()
  await page.locator('.scan-box').waitFor()
  const photo = await page.evaluate(() => {
    const canvas = Object.assign(document.createElement('canvas'), { width: 400, height: 500 })
    canvas.getContext('2d').fillRect(0, 0, 400, 500)
    return canvas.toDataURL('image/png').split(',')[1]
  })
  await page.locator('.scan-box input[type=file]').setInputFiles({ name: 'label.png', mimeType: 'image/png', buffer: Buffer.from(photo, 'base64') })
}
/** As it opens, without a scroll: nothing cut off, and its first button wholly above the pinned "Add to cellar". At the usual text size, all of them. */
export async function inReach(page, look, where) {
  await later(900)
  assert.deepEqual(await cardFaults(formCard(page)), [], where)
  const form = await page.locator('.wine-form-body').boundingBox()
  const all = await formCard(page).getByRole('button').all()
  for (const each of look.textScale > 100 ? all.slice(0, 1) : all) {
    const box = await each.boundingBox()
    assert.ok(box.y >= form.y && box.y + box.height <= form.y + form.height, `${where}: ${await each.innerText()} is at ${box.y}-${box.y + box.height}, the form shows ${form.y}-${form.y + form.height}`)
  }
}

/**
 * A server that counts scans and gives them back as `return_scan` does (#957).
 * `used`: scans counted before. `cap`: give-backs left. `answer(n)` is what the
 * n-th scan gets, once it is counted: a body, a full answer, or null for none.
 * `asks`: what giving back answers instead, when it returns something.
 */
export function scanCounter({ used = 0, cap = 5, allowance = 5, answer, asks = () => undefined }) {
  const server = { rows: [], asked: [], scans: 0, answer, asks }
  const counted = () => used + server.rows.filter((row) => row.counted).length
  const scan = (body) => {
    server.scans++
    server.rows.push({ id: body.scanId, counted: true })
    const given = server.answer(server.scans, Math.max(0, allowance - counted()))
    return given === null || given instanceof Promise || given.status ? given : { status: 200, body: given }
  }
  server.left = () => allowance - counted()
  server.routes = {
    'HEAD /rest/v1/menu_scan_usage': () => ({ status: 200, headers: { 'content-range': `*/${counted()}` }, body: '' }),
    'HEAD /rest/v1/label_scan_usage': () => ({ status: 200, headers: { 'content-range': '*/0' }, body: '' }),
    'POST /functions/v1/scan-menu': ({ body }) => scan(body),
    'POST /functions/v1/scan-label': ({ body }) => scan(body),
    'POST /rest/v1/rpc/return_scan': ({ body }) => {
      server.asked.push(body.scan_id)
      const instead = server.asks(server.asked.length)
      if (instead !== undefined) return instead
      const row = server.rows.find(({ id }) => id === body.scan_id)
      const result = !row ? 'none' : !row.counted ? 'already' : cap <= 0 ? 'cap' : 'returned'
      if (result === 'returned') {
        row.counted = false
        cap--
      }
      return { status: 200, body: JSON.stringify(result), headers: { 'content-type': 'application/json' } }
    },
  }
  return server
}
/** Makes the app fail on the next list of scanned wines, after the server's answer (#936). */
export const failNextList = (page) => page.evaluate(() => {
  const { sort } = Array.prototype
  Array.prototype.sort = function (...order) {
    if (this[0]?.scanned === undefined) return sort.apply(this, order)
    Array.prototype.sort = sort
    throw new TypeError('forced by the check')
  }
})
export const KEPT = "This didn't use up a free scan."
export const CHECKING = "We're still checking your free scan."
export const NONE_LEFT = 'You have no free AI scans left.'
/** The free scans the Add screen says are left. */
export const scansShown = async (page) => Number((await page.getByText(/\d+ free AI scans? left/).first().innerText()).match(/\d+/)[0])

const IMPORTED = 'Import Wine'
/** A spreadsheet with `count` rated wines. */
export const importFile = (count = 30, title = IMPORTED) => ({
  name: 'wines.csv', mimeType: 'text/csv',
  buffer: Buffer.from(`Winery,Wine name,Vintage,Region,Country,Wine type,Your rating\n${Array.from({ length: count }, (_, n) => `House ${n},${title} ${n},2019,Napa,United States,Red,${n % 2 ? 4 : 3.5}`).join('\n')}\n`),
})
/**
 * A free account and its database for "Go Pro, import all" (#877): `cellar` tasted wines, and the
 * rules the usual backend leaves out: one wine past the free cap is refused, and so is a batch with
 * one id twice. `userId`: whose it is; the other person's requests are left alone. `fail(n)` answers the nth save from now and all after it 503, until `fail(0)`.
 */
export function importServer({ account = 'free', cellar = 20, wishlist = Infinity, userId = USER_ID } = {}) {
  const backend = createBackend({ account, userId })
  const ask = (method, path, body = null) => backend.handle({ method, url: `${BACKEND}${path}`, body, headers: {} })
  const all = () => ask('GET', `/rest/v1/wines?user_id=eq.${userId}`).body
  const tried = () => all().filter((row) => row.status === 'tried')
  const [template] = tried()
  for (const row of [...tried().slice(cellar), ...all().filter((row) => row.status === 'wishlist').slice(wishlist)]) ask('DELETE', `/rest/v1/wines?id=eq.${row.id}`)
  const second = (request) => Buffer.from(request.headers.authorization?.split('.')[1] ?? '', 'base64url').toString().includes(SECOND_USER_ID) === (userId === USER_ID)
  let failFrom = 0
  const server = {
    batches: 0,
    faults: [],
    fail: (n) => (failFrom = n),
    /** Set to a function to see each request for the wines first: it can wait, or answer instead. */
    before: undefined,
    /** Adds the file's nth wine as another phone would, with notes and a rating of its own. `more`: what else is different. */
    add: (n, more) => ask('POST', '/rest/v1/wines', {
      ...template, id: crypto.randomUUID(), name: `${IMPORTED} ${n}`, winery: `House ${n}`, vintage: 2019, region: 'Napa, United States',
      rating: 6, rating_enjoyment: 6, notes: 'Mine', added_at: Date.now(), ...more,
    }),
    edit: (id, change) => ask('PATCH', `/rest/v1/wines?user_id=eq.${userId}&id=eq.${id}`, change),
    rows: (title = IMPORTED) => tried().filter((row) => row.name.startsWith(title)),
    /** How many of the file's wines are in the cellar, and how many different ones. */
    imported: (title = IMPORTED) => {
      const names = tried().map((row) => row.name).filter((each) => each.startsWith(title))
      return [names.length, new Set(names).size]
    },
    total: () => tried().length,
    /** Every wine, the wishlist's too. */
    all,
    remove: (name) => ask('DELETE', `/rest/v1/wines?id=eq.${all().find((row) => row.name === name).id}`),
    pro: (is_pro = true) => void ask('PATCH', `${PROFILES}?id=eq.${userId}`, { is_pro }),
    routes: {
      [PROFILES]: (request) => (second(request) ? undefined : backend.handle(request)),
      '/rest/v1/wines': (request) => {
        if (second(request)) return undefined
        return server.before ? Promise.resolve(server.before(request)).then((own) => own ?? answer(request)) : answer(request)
      },
    },
  }
  function answer(request) {
    if (request.method !== 'POST') return backend.handle(request)
    server.batches++
    if (failFrom && --failFrom === 0) {
      failFrom = 1
      return BUSY
    }
    const ids = [request.body].flat().map((row) => row.id)
    if (new Set(ids).size < ids.length) {
      server.faults.push('one id twice in a batch')
      return { status: 500, body: { code: '21000', message: 'ON CONFLICT DO UPDATE command cannot affect row a second time' } }
    }
    const have = new Set(tried().map((row) => row.id))
    const more = [request.body].flat().filter((row) => row.status === 'tried' && !have.has(row.id)).length
    const pro = ask('GET', `${PROFILES}?id=eq.${userId}`).body[0].is_pro
    if (!pro && more > 0 && have.size + more > 20) return CELLAR_FULL
    return backend.handle(request)
  }
  return server
}
/** Opens an iPhone with the stand-in store on an `importServer`. `linked`: the store's yes reaches the account. */
export const withImport = ({ linked = true, server: given, ...options }, run) => {
  const server = importServer(given)
  return withApp({ account: given?.account ?? 'free', store: true, phone: 'ios', ...options, routes: { ...server.routes, ...options.routes } }, async (page) => {
    if (linked) await page.exposeFunction('harnessStoreLink', () => server.pro())
    await run(page, server)
    assert.deepEqual(server.faults, [])
  })
}
/** Two servers on one phone: the first person's, and the one an email or a second Google sign-in opens. */
export const bothServers = (first, second) => Object.fromEntries(Object.keys(first.routes).map((path) => [path, async (request) => (await first.routes[path](request)) ?? second.routes[path](request)]))
export const importSheet = (page) => page.getByRole('dialog').filter({ has: page.locator('#import-title') })
export const proSheetOf = (page) => page.getByRole('dialog').filter({ has: page.locator('#pro-paywall-title') })
export const importTitle = (page, words) => importSheet(page).getByRole('heading', { name: words, exact: true }).waitFor({ timeout: 10_000 })
export async function pickImport(page, file = importFile()) {
  if (!(await importSheet(page).count())) {
    await page.getByRole('navigation').getByRole('button', { name: 'More', exact: true }).first().click()
    await page.getByRole('button', { name: /^Import your wines/ }).click()
  }
  await importSheet(page).locator('input[type=file]').setInputFiles(file)
  await importSheet(page).getByRole('button', { name: 'Choose a different file' }).waitFor()
}
export async function goProFromImport(page, button = 'Go Pro, import all') {
  await importSheet(page).getByRole('button', { name: button, exact: true }).click()
  await proSheetOf(page).waitFor()
}
export const buyPro = (page) => proSheetOf(page).locator('.pro-paywall-cta').click()
export async function closePro(page) {
  await proSheetOf(page).getByRole('button', { name: 'Close' }).click()
  await proSheetOf(page).waitFor({ state: 'detached' })
}
/** Names of the wines waiting on the phone for Pro. */
export const heldNames = (page, userId = USER_ID) => page.evaluate((id) => JSON.parse(localStorage.getItem(`decanti.held-back-wines.v1.${id}`) ?? '[]').map((wine) => wine.name), userId)

export const guestOffer = (page) => page.getByRole('dialog').filter({ has: page.locator('#upload-local-title') })
export const offerButton = (page, name) => guestOffer(page).getByRole('button', { name, exact: true })
export const offerWords = async (page) => (await guestOffer(page).locator('.rank-reveal-lead').innerText()).replaceAll('\u2019', "'")
/**
 * A guest with `guest` wines signs in to a free account that has `cellar` tried wines and `wishlist` bottles, and is
 * offered to bring theirs (#897). A guest's wine is a name, or a name and what else differs, oldest first.
 * `first(page)` runs as the guest, before the sign-in is begun. `prepare(account, page)` runs just before the sign-in. `run(page, account, everyWine)`: `everyWine(names)` makes the
 * account Pro, opens the app again and checks that it has what it had, plus those names, once each, with nothing left waiting.
 */
export async function withGuestOffer({ guest: guestWines, cellar = 20, wishlist = 0, first, prepare, offered = true, ...options }, run) {
  const guest = importServer({ account: 'guest', cellar: 0, wishlist: 0 })
  guestWines.forEach((given, n) => {
    const [title, more] = [given].flat()
    guest.add(n, { name: title, winery: 'Guest', added_at: NOW - (100 - n) * DAY, ...more })
  })
  const account = importServer({ account: 'free', cellar: Math.min(cellar, 20), wishlist, userId: SECOND_USER_ID })
  for (let n = 20; n < cellar; n++) account.add(n)
  const names = () => account.all().map((row) => row.name).sort()
  // `answered(request, answer)` sees each request for the account's wines with the server's answer, and may change it.
  const usual = account.routes['/rest/v1/wines']
  account.routes['/rest/v1/wines'] = async (request) => {
    const answer = await usual(request)
    return answer && account.answered ? account.answered(request, answer) : answer
  }
  await withApp({ account: 'guest', emailAccount: 'free', store: true, phone: 'ios', ...options, routes: bothServers(guest, account) }, async (page) => {
    await page.exposeFunction('harnessStoreLink', () => account.pro())
    await first?.(page)
    await openSaveSheet(page)
    await startSignIn(page, GOOGLE)
    const signInTitle = await refuseLogin(page, GOOGLE)
    await prepare?.(account, page)
    const before = names()
    await startSignIn(page, signInTitle)
    await finishSignIn(page)
    if (offered) await guestOffer(page).waitFor({ timeout: 15_000 })
    await run(page, account, async (brought, had = before) => {
      account.answered = undefined
      account.before = undefined
      account.pro()
      await page.reload()
      const expected = [...had, ...brought].sort()
      const deadline = Date.now() + 15_000
      while (Date.now() < deadline && (names().length < expected.length || (await heldNames(page, SECOND_USER_ID)).length > 0)) await later(200)
      assert.deepEqual([names(), await heldNames(page, SECOND_USER_ID)], [expected, []], 'at Pro, every wine once')
    })
    assert.deepEqual(account.faults, [])
  })
}
export const GUEST_COPY = 'decanti.guest-carry-over.v1'
/** The guest's deletion waits for `land()`, and they sign in to a free account meanwhile. `other`: another guest's wine waits on the phone too. */
export async function offeredWhileDeleting({ other = false, ...options }, run) {
  const answer = Promise.withResolvers()
  let asked = 0
  const first = async (page) => {
    await page.context().route('**/functions/v1/delete-account', async (route) => {
      if (route.request().method() === 'OPTIONS') return route.fallback()
      asked++
      await answer.promise
      return route.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: { ok: true } })
    })
    if (other) {
      await page.evaluate(([key, fromUserId]) => localStorage.setItem(key, JSON.stringify([{ fromUserId, wines: [{ id: 'theirs', name: 'Theirs', winery: 'Guest', vintage: 2018, type: 'red', varietal: '', region: 'Napa, United States', price: null, rating: 7, ratingEnjoyment: 7, notes: '', purchasedAt: '', taste: {}, photos: [], status: 'tried', addedAt: 1 }] }])), [GUEST_COPY, '33333333-3333-4333-8333-333333333333'])
    }
    await openEditProfile(page)
    await page.locator('.content').getByRole('button', { name: 'Delete account' }).click()
    await page.getByLabel('Type DELETE to confirm').fill('DELETE')
    await page.locator('.account-delete-form').getByRole('button', { name: 'Delete account' }).click()
    for (let i = 0; i < 50 && !asked; i++) await later(100)
    assert.equal(asked, 1)
    await tab(page, 'Cellar')
  }
  await withGuestOffer({ cellar: 3, guest: ['Mine 1', 'Mine 2'], first, ...options }, async (page, account, everyWine) => {
    const land = async () => {
      const heard = page.waitForResponse((response) => response.url().endsWith('/delete-account'))
      answer.resolve()
      await heard
    }
    await run(page, account, land, everyWine)
    assert.equal(await savedUser(page), SECOND_USER_ID, 'still signed in')
  })
}
/**
 * After an offer, in the same run: signs out, then a second guest tries the app, types in `wines` and signs in to
 * the same account. The stand-in server knows one guest, so this one is that guest with an id of their own.
 */
export async function nextGuest(page, wines) {
  await signOut(page)
  const sure = page.getByRole('alertdialog').getByRole('button', { name: 'Sign out' })
  if (await sure.waitFor({ timeout: 1000 }).then(() => true, () => false)) await sure.click()
  const id = '44444444-4444-4444-8444-444444444444'
  const { body } = await createBackend({ account: 'guest' }).handle({ method: 'POST', url: `${BACKEND}/auth/v1/signup`, body: {}, headers: {} })
  const session = JSON.parse(JSON.stringify(body).replaceAll(USER_ID, id))
  const [head, claims, signature] = session.access_token.split('.')
  session.access_token = [head, Buffer.from(Buffer.from(claims, 'base64url').toString().replaceAll(USER_ID, id)).toString('base64url'), signature].join('.')
  const path = /auth\/v1\/(signup|user)$/
  const asThem = (route) => (route.request().method() === 'OPTIONS'
    ? route.fallback()
    : route.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: route.request().url().endsWith('/user') ? session.user : session }))
  await page.context().route(path, asThem)
  await page.getByRole('button', { name: 'Try it first, no account needed' }).click()
  await page.locator('.tabs-dock').waitFor()
  await later(1000)
  assert.equal(await savedUser(page), id)
  for (const wine of wines) {
    await typeWine(page, wine)
    await saveWine(page)
  }
  await openSaveSheet(page)
  await page.context().unroute(path, asThem)
  await startSignIn(page, GOOGLE)
  await startSignIn(page, await refuseLogin(page, GOOGLE))
  await finishSignIn(page)
  await guestOffer(page).waitFor({ timeout: 15_000 })
}
/** The names of the guest's wines that are in the account now. */
export const broughtNames = (account) => account.all().filter((row) => row.winery === 'Guest').map((row) => row.name).sort()
export async function offerGone(page) {
  await guestOffer(page).waitFor({ state: 'detached' })
}
/** Opens the app again. The offer has had its time to come back. */
export async function offeredAgain(page) {
  await page.reload()
  await page.locator('.wine-list .wine-card').first().waitFor({ timeout: 15_000 })
  await later(1500)
  return (await guestOffer(page).count()) > 0
}

export const KEYBOARD_PX = 260
/** A keyboard over the bottom of the page while a field has the focus, 250 ms after it. Only the visual viewport tells, as in a browser on a phone. */
export const pretendKeyboard = (page) => page.evaluate((px) => {
  const view = window.visualViewport
  let up = false
  Object.defineProperty(view, 'height', { get: () => innerHeight - (up ? px : 0) })
  const settle = () => setTimeout(() => {
    const typing = document.activeElement.matches('input')
    if (typing === up) return
    up = typing
    view.dispatchEvent(new Event('resize'))
  }, 250)
  for (const event of ['focusin', 'focusout']) document.addEventListener(event, settle)
}, KEYBOARD_PX)
