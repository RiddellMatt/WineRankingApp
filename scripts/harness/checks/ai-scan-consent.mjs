import assert from 'node:assert/strict'
import { SECOND_USER_ID } from '../backend.mjs'
import { fillEmail, later, scanCard, scanMenuPhoto, signOut, submit, withApp } from '../check-helpers.mjs'

export const name = 'AI scan: no photo leaves the phone before Allow; "Not now" and off read it on the phone; the answer stays with its account (#616)'

const WINES = { wines: [{ name: 'Plain Creek Pinot Noir', vintage: '2021', price: '$48' }], remaining: 2 }
const LABEL = { label: { name: 'Plain Creek Pinot Noir', winery: 'Plain Creek', vintage: 2021, varietal: 'Pinot Noir', region: 'Oregon', type: 'Red', uncertain: [] }, remaining: 2 }
const routes = { 'POST /functions/v1/scan-menu': WINES, 'POST /functions/v1/scan-label': LABEL }

/** Every request that carries a scan photo or asks for an AI scan. */
function photosSent(page) {
  const sent = []
  page.on('request', (request) => {
    const { pathname } = new URL(request.url())
    if (request.method() === 'POST' && /ai-scan-uploads|scan-menu|scan-label/.test(pathname)) sent.push(pathname.replace(/ai-scan-uploads.*/, 'ai-scan-uploads'))
  })
  return sent
}
const sheet = (page) => page.getByRole('dialog', { name: 'Send scan photos to Google?' })
const answer = (page, button) => sheet(page).getByRole('button', { name: button, exact: true }).click()
const results = (page) => page.locator('.menu-result').first().waitFor({ timeout: 60_000 })
const accountHas = (page) => page.evaluate(() => {
  const key = Object.keys(localStorage).find((name) => name.endsWith('-auth-token'))
  return JSON.parse(localStorage.getItem(key)).user.user_metadata.ai_scan_consent?.allowed
})

/** A photo for "Scan the label", with print the on-device reader can read. */
async function scanLabelPhoto(page) {
  await page.locator('.tab-fab, .tabs-dock button').filter({ hasText: 'Add' }).first().evaluate((button) => button.click())
  // After a menu or shelf scan the frame is still on that.
  await page.locator('.finder-modes').getByText('Label').click()
  await page.getByRole('button', { name: 'Type it in' }).click()
  await pickLabel(page)
}
async function pickLabel(page) {
  const photo = await page.evaluate(() => {
    const canvas = Object.assign(document.createElement('canvas'), { width: 900, height: 700 })
    const draw = canvas.getContext('2d')
    draw.fillStyle = '#fff'
    draw.fillRect(0, 0, 900, 700)
    draw.fillStyle = '#000'
    draw.font = '64px serif'
    ;['Orchard Bend', 'MERLOT', '2020', 'Washington'].forEach((line, n) => draw.fillText(line, 120, 140 + n * 140))
    return canvas.toDataURL('image/png').split(',')[1]
  })
  await page.locator('.scan-box input[type=file]').setInputFiles({ name: 'label.png', mimeType: 'image/png', buffer: Buffer.from(photo, 'base64') })
}

/** The "AI scan is off" line is on screen, clear of the app's header, once the page has settled. */
async function offLineInView(page, within, shot) {
  const line = within.getByText('AI scan is off.')
  await line.waitFor()
  await later(1200)
  if (shot && process.env.AI_OFF_SHOTS) await page.screenshot({ path: `${process.env.AI_OFF_SHOTS}/${shot}.png` })
  const seen = await line.evaluate((element) => {
    const box = element.getBoundingClientRect()
    // Whatever is drawn at the middle of its first line is the line itself, not a header or tab bar over it.
    const top = document.elementFromPoint(box.left + 8, box.top + 8)
    return Boolean(top && element.contains(top))
  })
  assert.equal(seen, true, `${shot ?? ''} the "AI scan is off" line is in view`)
}

async function openPrivacy(page) {
  await page.locator('.tabs-dock button').filter({ hasText: 'More' }).click()
  await page.getByRole('button', { name: /Edit profile/ }).click()
  return page.getByRole('switch', { name: 'AI scan (sends photos to Google)' })
}

export const check = async () => {
  const unset = { aiScan: 'unset', routes }
  const run = [
    // Criteria 1, 2, 5: closing keeps nothing; Allow sends the same photo; no later scan asks.
    ...['guest', 'pro'].map((account) => () => withApp({ ...unset, account }, async (page) => {
      const sent = photosSent(page)
      await scanMenuPhoto(page, 'menu')
      await sheet(page).waitFor()
      await later(300)
      assert.deepEqual(sent, [], `${account}: nothing sent while asking`)
      await answer(page, 'Close')
      await sheet(page).waitFor({ state: 'detached' })
      assert.equal(await accountHas(page), undefined, 'closing keeps nothing')
      assert.equal(await page.locator('.menu-result, .scan-failed-card').count(), 0)
      await scanMenuPhoto(page, 'menu')
      await answer(page, 'Allow AI scan')
      await results(page)
      assert.deepEqual(sent, ['/storage/v1/object/ai-scan-uploads', '/functions/v1/scan-menu'], account)
      assert.equal(await accountHas(page), true)
      await scanMenuPhoto(page, 'shelf')
      await page.getByText('on this shelf').waitFor()
      await scanLabelPhoto(page)
      await page.locator('.scan-summary').filter({ hasText: 'AI label scan' }).waitFor()
      assert.equal(await sheet(page).count(), 0, 'one answer covers all three')
      assert.equal(sent.length, 6)
    })),
    // Criteria 7, 8, 10: menu, declined.
    () => withApp({ ...unset, account: 'guest' }, async (page) => {
      const sent = photosSent(page)
      await scanMenuPhoto(page, 'menu')
      await answer(page, 'Not now')
      await results(page)
      assert.match(await page.locator('.menu-results').innerText(), /Cabernet Sauvignon/i)
      await offLineInView(page, page.locator('.menu-scan'))
      assert.doesNotMatch(await page.locator('.menu-scan').innerText(), /free AI scan/)
      assert.equal(await page.locator('.pro-paywall').count(), 0)
      // Later scans don't ask, with no signal either.
      await page.context().setOffline(true)
      await scanMenuPhoto(page, 'menu')
      await results(page)
      assert.equal(await sheet(page).count(), 0)
      await page.context().setOffline(false)
      // A relaunch remembers.
      await page.reload()
      await page.locator('.tabs-dock').waitFor()
      await scanMenuPhoto(page, 'menu')
      await results(page)
      assert.deepEqual([sent, await accountHas(page)], [[], false])
      await page.locator('.menu-scan').getByRole('button', { name: 'Turn on' }).click()
      await answer(page, 'Allow AI scan')
      await page.getByText('AI scan is on.').waitFor()
      assert.equal(await page.getByText('AI scan is off.').count(), 0)
      assert.deepEqual(sent, [], 'turning it on sends nothing by itself')
    }),
    // Criteria 7, 10: label, declined.
    () => withApp({ ...unset, account: 'guest' }, async (page) => {
      const sent = photosSent(page)
      await scanLabelPhoto(page)
      await answer(page, 'Not now')
      await page.locator('.scan-box').getByText('AI scan is off.').waitFor({ timeout: 60_000 })
      const box = await page.locator('.scan-box').innerText()
      assert.doesNotMatch(box, /\(AI\)|free AI|with Pro/)
      await offLineInView(page, page.locator('.scan-box'))
      await pickLabel(page)
      await page.locator('.scan-box').getByText('AI scan is off.').waitFor({ timeout: 60_000 })
      assert.deepEqual([sent, await sheet(page).count()], [[], 0])
      // Turned on with free scans left: told how many, not offered Pro.
      await page.locator('.scan-box').getByRole('button', { name: 'Turn on' }).click()
      await answer(page, 'Allow AI scan')
      await page.getByText('AI scan is on.').waitFor()
      const after = await page.locator('.scan-box').innerText()
      assert.match(after, /free AI scans? left/)
      assert.doesNotMatch(after, /with Pro/)
    }),
    // The line that turns it back on is in view with the results, at both sizes and themes.
    ...['red', 'white'].flatMap((theme) => ['375x667', '430x932'].map((size) => () => withApp({ ...unset, account: 'guest', theme, size, tabBar: 'ios' }, async (page) => {
      await scanMenuPhoto(page, 'menu')
      await answer(page, 'Not now')
      await results(page)
      await offLineInView(page, page.locator('.menu-scan'), `menu-${theme}-${size}`)
      await scanLabelPhoto(page)
      await page.locator('.scan-box').getByText('AI scan is off.').waitFor({ timeout: 60_000 })
      await offLineInView(page, page.locator('.scan-box'), `label-${theme}-${size}`)
    }))),
    // Criterion 5 on the label form: Escape closes the question only, wherever focus is.
    () => withApp({ ...unset, account: 'guest' }, async (page) => {
      await page.locator('.tab-fab, .tabs-dock button').filter({ hasText: 'Add' }).first().evaluate((button) => button.click())
      // After a menu or shelf scan the frame is still on that.
      await page.locator('.finder-modes').getByText('Label').click()
      await page.getByRole('button', { name: 'Type it in' }).click()
      const name = page.getByPlaceholder('e.g. Barolo Riserva')
      await name.fill('Typed By Hand')
      for (const blur of [false, true]) {
        await pickLabel(page)
        await sheet(page).waitFor()
        if (blur) await page.evaluate(() => document.activeElement.blur())
        await page.keyboard.press('Escape')
        await sheet(page).waitFor({ state: 'detached' })
        await later(300)
        assert.equal(await name.inputValue(), 'Typed By Hand')
      }
    }),
    // A tab tap closes the question without an answer (DESIGN.md, Navigation): nothing sent or kept.
    ...['red', 'white'].flatMap((theme) => ['375x667', '430x932'].map((size) => () => withApp({ ...unset, account: 'pro', theme, size, tabBar: 'ios', nativeTabs: true }, async (page) => {
      const where = `${size} ${theme}`
      const sent = photosSent(page)
      const tap = (tab) => page.getByRole('navigation', { name: 'Tab bar' }).getByRole('button', { name: tab, exact: true }).click()
      const shot = async (what) => process.env.AI_TAB_SHOTS && page.screenshot({ path: `${process.env.AI_TAB_SHOTS}/${what}-${theme}-${size}.png` })
      const closed = async (tab) => {
        await sheet(page).waitFor({ state: 'detached' })
        await later(400)
        assert.equal(await page.getByRole('navigation', { name: 'Tab bar' }).locator('[aria-current]').innerText(), tab, where)
        assert.deepEqual([sent, await accountHas(page), await page.locator('[role="dialog"], .modal-backdrop').count()], [[], undefined, 0], where)
      }
      // On the menu scan page: another tab, then the tab already showing.
      for (const tab of ['Stats', 'Add']) {
        await scanMenuPhoto(page, 'menu')
        await sheet(page).waitFor()
        await later(400)
        await shot(`asking-${tab}`)
        await tap(tab)
        await closed(tab)
        await shot(`after-${tab}`)
      }
      // Over a wine form with typed text: it asks first, and the question is on top.
      await tap('Add')
      // After a menu or shelf scan the frame is still on that.
      await page.locator('.finder-modes').getByText('Label').click()
      await page.getByRole('button', { name: 'Type it in' }).click()
      const name = page.getByPlaceholder('e.g. Barolo Riserva')
      await name.fill('Typed By Hand')
      await pickLabel(page)
      await sheet(page).waitFor()
      await later(400)
      await tap('Stats')
      const question = page.getByRole('alertdialog')
      await question.waitFor()
      await later(400)
      await shot('discard-question')
      await question.getByRole('button', { name: 'Keep editing' }).click()
      await question.waitFor({ state: 'detached' })
      assert.deepEqual([await sheet(page).count(), await name.inputValue()], [1, 'Typed By Hand'], `${where}: kept`)
      await tap('Stats')
      await question.getByRole('button', { name: 'Discard' }).click()
      await question.waitFor({ state: 'detached' })
      await closed('Stats')
    }))),
    // Criterion 9: shelf.
    () => withApp({ ...unset, account: 'pro' }, async (page) => {
      const sent = photosSent(page)
      await scanMenuPhoto(page, 'shelf')
      assert.match(await sheet(page).innerText(), /Shelf scan needs AI scan\./)
      await answer(page, 'Not now')
      await scanCard(page).waitFor()
      assert.deepEqual(await scanCard(page).getByRole('button').allInnerTexts(), ['Turn on AI scan'])
      await scanMenuPhoto(page, 'shelf')
      await answer(page, 'Not now')
      await scanCard(page).getByRole('button', { name: 'Turn on AI scan' }).click()
      assert.deepEqual(sent, [])
      await answer(page, 'Allow AI scan')
      await results(page)
      assert.equal(sent.length, 2)
    }),
    // Criterion 4: no AI scan would run, so nothing is asked.
    () => withApp({ ...unset, account: 'free' }, async (page) => {
      await scanMenuPhoto(page, 'menu')
      await results(page)
      assert.equal(await sheet(page).count(), 0, 'no free scans left')
    }),
    () => withApp({ ...unset, account: 'pro' }, async (page) => {
      await page.context().setOffline(true)
      await scanMenuPhoto(page, 'menu')
      await scanCard(page).waitFor()
      await scanCard(page).getByRole('button', { name: 'Use basic scan' }).click()
      await results(page)
      assert.equal(await sheet(page).count(), 0, 'offline')
      assert.equal(await accountHas(page), undefined)
    }),
    // Criteria 11, 12: the switch, for a guest too.
    ...['guest', 'pro'].map((account) => () => withApp({ ...unset, account }, async (page) => {
      const sent = photosSent(page)
      const toggle = await openPrivacy(page)
      assert.equal(await toggle.isChecked(), false)
      await toggle.click()
      await scanMenuPhoto(page, 'menu')
      await results(page)
      assert.deepEqual([sent.length, await sheet(page).count()], [2, 0], 'switching on is a yes')
      await (await openPrivacy(page)).click()
      await scanMenuPhoto(page, 'menu')
      await results(page)
      assert.equal(sent.length, 2, 'off applies to the next scan')
    })),
    // Criterion 14: a second person on this phone is asked.
    () => withApp({ account: 'free', aiScan: 'allowed', emailAccount: 'pro', routes }, async (page) => {
      const sent = photosSent(page)
      await signOut(page)
      await page.locator('.auth-choices').waitFor()
      await fillEmail(page)
      await submit(page)
      await page.locator('.tabs-dock').waitFor({ timeout: 12_000 })
      await scanMenuPhoto(page, 'menu')
      await sheet(page).waitFor()
      assert.deepEqual(sent, [])
      await answer(page, 'Not now')
      await results(page)
      const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('decanti.ai-scan-consent.v1')))
      assert.equal(saved[SECOND_USER_ID].allowed, false)
      assert.equal(Object.values(saved).filter((choice) => choice.allowed).length, 1, "the first person's answer is left alone")
    }),
    // Criterion 15: the account doesn't take it; the phone's copy holds and is sent again.
    () => {
      let refuse = true
      return withApp({ ...unset, account: 'pro', routes: { ...routes, 'PUT /auth/v1/user': () => (refuse ? { status: 500, body: { message: 'down' } } : undefined) } }, async (page) => {
        await scanMenuPhoto(page, 'menu')
        await answer(page, 'Allow AI scan')
        await results(page)
        await scanMenuPhoto(page, 'menu')
        await results(page)
        assert.deepEqual([await sheet(page).count(), await accountHas(page)], [0, undefined])
        refuse = false
        await page.context().setOffline(true)
        await page.context().setOffline(false)
        for (let tries = 0; tries < 100 && !(await accountHas(page)); tries++) await later(100)
        assert.equal(await accountHas(page), true)
      })
    },
    // Criterion 21: focus stays in, Escape closes, both answers in view with the text scrolling at 150%.
    ...['red', 'white'].flatMap((theme) => ['375x667', '430x932'].flatMap((size) => [100, 150].map((textScale) => () => withApp({ ...unset, account: 'pro', theme, size, textScale, tabBar: 'ios' }, async (page) => {
      const where = `${size} ${theme} ${textScale}`
      await scanMenuPhoto(page, 'menu')
      await sheet(page).waitFor()
      assert.equal(await page.evaluate(() => document.activeElement.id), 'ai-consent-title', where)
      const wrong = await sheet(page).evaluate((panel) => {
        const tabBar = document.getElementById('harness-tab-bar').getBoundingClientRect().top
        const faults = []
        if (panel.scrollWidth > panel.clientWidth) faults.push('sideways scroll')
        if (panel.getBoundingClientRect().top < 0) faults.push('off the top')
        const box = panel.querySelector('.ai-consent-body')
        if (box.clientHeight < 60) faults.push(`only ${box.clientHeight}px for the text`)
        for (const part of panel.querySelectorAll('button, h2, .ai-consent-hint')) {
          const its = part.getBoundingClientRect()
          if (its.top < 0 || its.bottom > tabBar || its.left < 0 || its.right > innerWidth) faults.push(`out of view: ${part.textContent}`)
          if (part.scrollWidth > part.clientWidth + 1) faults.push(`cut off: ${part.textContent}`)
          if (part.tagName === 'BUTTON' && its.height < 44) faults.push(`${its.height}px to tap: ${part.textContent}`)
        }
        return faults
      })
      assert.deepEqual(wrong, [], where)
      const words = sheet(page).locator('.ai-consent-body')
      const fade = () => sheet(page).locator('.ai-consent-footer.has-more-above').count()
      assert.equal(await fade(), await words.evaluate((box) => Number(box.scrollHeight > box.clientHeight + 1)), `${where}: a fade while there is more to read`)
      await words.evaluate((box) => box.scrollTo(0, box.scrollHeight))
      await later(100)
      assert.equal(await fade(), 0, `${where}: read to the end`)
      for (let n = 0; n < 6; n++) {
        await page.keyboard.press('Tab')
        assert.equal(await page.evaluate(() => Boolean(document.activeElement.closest('.ai-consent-sheet'))), true, where)
      }
      await page.keyboard.press('Escape')
      await sheet(page).waitFor({ state: 'detached' })
    })))),
  ]
  const next = async () => {
    for (let one; (one = run.shift()); ) await one()
  }
  await Promise.all([next(), next(), next(), next()])
}
