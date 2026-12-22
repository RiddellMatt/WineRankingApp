/**
 * `npm run harness:check`: proves each harness state in Chromium and prints a
 * line per check (docs/RENDER_HARNESS.md). Needs Playwright, so it isn't part
 * of `npm test`.
 */
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { FREE_WINE_LIMIT, FREE_WISHLIST_LIMIT, PRO_CONFIG } from '../../src/config.ts'
import { USER_ID } from './backend.mjs'
import { assertClearOfTabBar, assertTheme, isUnderTabBar, openApp, openPaywall, showToast } from './index.mjs'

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
  '10 closed: an unmocked request fails the run and is named': async () => {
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
  '11 saved cellar: an offline cold start, and one where the profile request fails, keep every wine and the saved copy': async () => {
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
