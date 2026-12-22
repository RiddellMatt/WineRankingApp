/**
 * `npm run harness:check`: proves each harness state in Chromium and prints a
 * line per check (docs/RENDER_HARNESS.md). Needs Playwright, so it isn't part
 * of `npm test`.
 */
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { FREE_WINE_LIMIT, FREE_WISHLIST_LIMIT, PRO_CONFIG } from '../../src/config.ts'
import { USER_ID, createBackend } from './backend.mjs'
import { assertClearOfTabBar, assertTheme, expireSession, isUnderTabBar, openApp, openPaywall, showToast } from './index.mjs'

const text = (page) => page.evaluate(() => document.body.innerText)
const segments = (page) => page.locator('.cellar-segment-btn').allInnerTexts()

/** The account's cellar as the app keeps it on the phone. */
const savedCopy = (page) => page.evaluate((id) => localStorage.getItem(`decanti.cellar-cache.v1.${id}`), USER_ID)

/**
 * Both counts, and every wine in Tried and Want to try, in order. Names only: the
 * rest of a card can differ offline, because the app then drops Pro (its own bug).
 */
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
const RECONNECTING = 'Reconnecting to your account. This can take a minute.'
const APP_ONLY = 'Google and Apple sign-in work in the Decanti app.'
const WAYS_IN = ['Continue with Apple', 'Continue with Google', 'Try it first, no account needed']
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

/** Moves the page's clock on, so auth-js's minute between failed refreshes needn't be waited out. */
const skipAhead = (page, ms) => page.evaluate((ahead) => {
  const Before = window.Date
  window.Date = new Proxy(Before, { get: (target, key) => (key === 'now' ? () => Before.now() + ahead : Reflect.get(target, key)) })
}, ms)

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

/** Opens the app, runs the check on it and closes it. */
async function withApp(options, run) {
  const page = await openApp(options)
  try {
    return await run(page)
  } finally {
    await page.close()
  }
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
}

let failed = 0
for (const [name, check] of Object.entries(checks)) {
  try {
    await check()
    console.log(`HARNESS_CHECK PASS ${name}`)
  } catch (error) {
    failed++
    console.log(`HARNESS_CHECK FAIL ${name}\n  ${error.message.replaceAll('\n', '\n  ')}`)
  }
}
console.log(failed ? `HARNESS_CHECK ${failed} failed` : `HARNESS_CHECK all ${Object.keys(checks).length} passed`)
process.exitCode = failed ? 1 : 0
