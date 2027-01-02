import assert from 'node:assert/strict'
import { NOW, SECOND_USER_ID, USER_ID } from '../backend.mjs'
import { later, looks, planServer, rankingQuestion, savedCopy, scanMenuPhoto, withApp } from '../check-helpers.mjs'

export const name = 'a tab tap closes the open sheet, asks first when text was typed, and does nothing during a purchase or restore (#657)'

/** What a person sees: the tab showing, the one the bar highlights, and the sheets still open. */
const bar = (page) => page.getByRole('navigation', { name: 'Tab bar' })
const SHEETS = '.modal-backdrop, [role="dialog"], [role="alertdialog"]'
const seen = async (page) => ({
  // A friend's cellar is a page of the Social tab.
  tab: (await page.locator('h1').first().innerText()).replace(/^.+'s cellar$/, 'Social'),
  bar: await bar(page).locator('[aria-current]').innerText(),
  sheets: await page.locator(SHEETS).count(),
})
const at = (tab) => ({ tab, bar: tab, sheets: 0 })
const tapTab = (page, tab) => bar(page).getByRole('button', { name: tab, exact: true }).click()
/** The tapped tab shows, with nothing over it. */
async function expectAt(page, tab, where) {
  await page.waitForFunction((sheets) => !document.querySelector(sheets), SHEETS, { timeout: 4000 }).catch(() => {})
  assert.deepEqual(await seen(page), at(tab), where)
}
async function closes(page, tab, where) {
  await tapTab(page, tab)
  await expectAt(page, tab, where)
}
/** The tap changes nothing at all, the bar's highlight included. */
async function ignores(page, tab, where) {
  const before = await seen(page)
  await tapTab(page, tab)
  await later(400)
  assert.deepEqual(await seen(page), before, where)
  assert.equal(before.bar, before.tab, where)
}

const question = (page) => page.getByRole('alertdialog')
/** Asks before closing; "Keep editing" leaves it all as it was, "Discard" goes to the tab. */
async function asks(page, tab, title, typed, where, message = "What you've entered won't be saved.") {
  const before = await seen(page)
  const words = await typed()
  await tapTab(page, tab)
  await question(page).waitFor({ timeout: 4000 }).catch(() => assert.fail(`${where}: it didn't ask`))
  assert.deepEqual([await question(page).getByRole('heading').innerText(), await question(page).locator('p').innerText()], [title, message], where)
  assert.deepEqual(await question(page).getByRole('button').allInnerTexts(), ['Discard', 'Keep editing'], where)
  const asking = await seen(page)
  assert.deepEqual([asking.tab, asking.bar], [before.tab, before.tab], `${where}: while it asks`)
  await shot(page, `asks-${title}`, where)
  // Another tab tap is the question's own Cancel.
  await tapTab(page, tab)
  await question(page).waitFor({ state: 'detached' })
  assert.deepEqual([await seen(page), await typed()], [before, words], `${where}: a second tap`)
  await tapTab(page, tab)
  await question(page).getByRole('button', { name: 'Keep editing' }).click()
  await question(page).waitFor({ state: 'detached' })
  assert.deepEqual([await seen(page), await typed()], [before, words], `${where}: kept`)
  await tapTab(page, tab)
  await question(page).getByRole('button', { name: 'Discard' }).click()
  await expectAt(page, tab, `${where}: discarded`)
}

const shot = async (page, what, where) => {
  if (!process.env.HARNESS_SHOTS) return
  await later(350)
  await page.screenshot({ path: `${process.env.HARNESS_SHOTS}/657-${what}-${where}.png`.replaceAll(/[ ?:']+/g, '-') })
}
const values = (page, sheet) => () => page.locator(sheet).locator('input:not([type=file], [type=radio]), textarea').evaluateAll((fields) => fields.map((field) => field.value))
const pro = (page) => page.getByRole('dialog').filter({ has: page.locator('#pro-paywall-title') })
const button = (page, words) => page.getByRole('button', { name: words }).first()

async function openWineForm(page) {
  await tapTab(page, 'Add')
  await button(page, 'Type it in').click()
  await page.locator('.wine-form-modal').waitFor()
}
/** Opens "More details", when it is closed. */
async function moreDetails(page) {
  const closed = page.locator('.form-details-toggle[aria-expanded=false]')
  if (await closed.count()) await closed.click()
}
/** Opens, or closes, one line of "More details". */
const detailRow = (page, title) => page.locator('.form-row-head').filter({ hasText: title }).click()
const ROW_OF = { 'glass price': 'Price and value', 'bottle price': 'Price and value', place: 'Where you drank it' }
const HISTORY = { name: 'vivino.csv', mimeType: 'text/csv', buffer: Buffer.from(`Winery,Wine name,Vintage,Region,Country,Wine type,Your rating\n${Array.from({ length: 6 }, (_, n) => `House ${n},Wine ${n},2019,Napa,United States,Red,4`).join('\n')}\n`) }
const PHOTO = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
const wine = (n, owner, title, photos = []) => ({
  id: `44444444-0000-4000-8000-00000000000${n}`, user_id: owner, name: title, winery: 'Vietti', vintage: 2019, type: 'Red', varietal: 'Nebbiolo', region: 'Piedmont, Italy',
  price: 20 + n, glass_price: null, bottle_price: 20 + n, rating: 9, rating_enjoyment: 9, rating_scale: 10, notes: '', tasting_tags: [], with_friend_ids: [], compared_with_ids: [], purchased_at: '',
  tried_on: '2026-06-15', pours: [], photo_urls: photos, taste: {}, taste_source: 'typical', status: 'tried', added_at: NOW - n * 86_400_000,
})

/** The Pro sheet, from everywhere it opens, and while money is moving. */
async function proSheet(options, where) {
  const app = { ...options, tabBar: 'ios', nativeTabs: true, store: true, phone: 'ios' }
  await withApp({ ...app, account: 'free' }, async (page) => {
    const from = {
      Stats: () => page.locator('.stats-teaser .btn.primary').click(),
      Cellar: () => button(page, 'Upgrade').click(),
      Add: () => page.locator('.menu-scan-note .link-btn').first().click(),
      More: () => button(page, /^Export cellar/).click(),
    }
    for (const [tab, open] of Object.entries(from)) {
      await tapTab(page, tab)
      await open()
      await pro(page).waitFor()
      if (tab === 'Stats') await shot(page, 'pro-open', where)
      await closes(page, tab === 'More' ? 'Cellar' : 'More', `${where}: Pro from ${tab}`)
      if (tab === 'Stats') await shot(page, 'pro-closed', where)
    }

    // The tab already showing: it closes, and the page stays where it was scrolled.
    await tapTab(page, 'Cellar')
    await page.locator('.wine-card').nth(12).scrollIntoViewIfNeeded()
    const scrolled = () => page.evaluate(() => Math.round(document.scrollingElement.scrollTop + document.querySelector('.content').scrollTop))
    await page.evaluate(() => [...document.querySelectorAll('button')].find((each) => each.innerText === 'Upgrade').click())
    await pro(page).waitFor()
    const before = await scrolled()
    assert.ok(before > 0, where)
    await closes(page, 'Cellar', `${where}: Pro, same tab`)
    assert.equal(await scrolled(), before, `${where}: the same tab doesn't scroll as well`)

    // Sort and filter, from deep in the list: the same tab closes it and scrolls nothing.
    for (const tab of ['Cellar', 'Stats']) {
      await page.locator('.cellar-order-btn').click()
      await page.locator('.cellar-view-sheet').waitFor()
      await closes(page, tab, `${where}: sort and filter`)
      if (tab === 'Cellar') assert.equal(await scrolled(), before, `${where}: sort and filter, same tab`)
    }

    // From the import, and with it underneath.
    await tapTab(page, 'More')
    await button(page, /^Import your wines/).click()
    await page.locator('#import-title').waitFor()
    await page.locator('.modal, [role=dialog]').locator('input[type=file]').first().setInputFiles(HISTORY)
    await page.getByRole('button', { name: 'Go Pro, import all' }).click()
    await pro(page).waitFor()
    // The first tap closes only the Pro sheet: the picked file is still there (#877).
    await tapTab(page, 'Stats')
    await pro(page).waitFor({ state: 'detached' })
    await later(300)
    assert.deepEqual([await page.locator('#import-title').count(), (await seen(page)).bar], [1, 'More'], `${where}: Pro over the import`)
    await closes(page, 'Stats', `${where}: the import after it`)

    // A purchase and a restore held open, ended each way.
    const during = { purchase: '.pro-paywall-footer .btn.primary', restore: /restore/i }
    for (const [what, target] of Object.entries(during)) {
      for (const failure of ['The store is down.', undefined]) {
        if (what === 'purchase' && failure === undefined) continue
        const each = `${where}: ${what}, ${failure ?? 'then Pro'}`
        await tapTab(page, 'Stats')
        await page.locator('.stats-teaser .btn.primary').click()
        await pro(page).waitFor()
        await page.evaluate(() => {
          window.harnessStoreHold = true
          window.harnessStoreEnd = undefined
        })
        await (typeof target === 'string' ? page.locator(target) : pro(page).getByRole('button', { name: target })).first().click()
        await page.waitForFunction(() => window.harnessStoreEnd)
        for (const tab of ['Cellar', 'Stats']) await ignores(page, tab, `${each}, tapping ${tab}`)
        assert.equal(await pro(page).count(), 1, each)
        if (!failure) await shot(page, `${what}-held`, where)
        await page.evaluate((message) => window.harnessStoreEnd(message), failure)
        if (failure) {
          await pro(page).locator('[role="alert"], .form-error').first().waitFor()
          await closes(page, 'Cellar', `${each}: a tap works again`)
        } else {
          // It finishes as it would have: Pro is on.
          await page.locator('.stats-teaser').waitFor({ state: 'detached' })
          await later(600)
          await closes(page, 'Cellar', `${each}: a tap works again`)
        }
      }
    }
  })
  await withApp({ ...app, account: 'free' }, async (page) => {
    await tapTab(page, 'More')
    await button(page, /^Export cellar/).click()
    await page.evaluate(() => (window.harnessStoreHold = true))
    await page.locator('.pro-paywall-footer .btn.primary').click()
    await page.waitForFunction(() => window.harnessStoreEnd)
    await ignores(page, 'Cellar', `${where}: a purchase that succeeds`)
    await page.evaluate(() => window.harnessStoreEnd())
    await later(1000)
    await closes(page, 'Cellar', `${where}: after the purchase`)
    assert.equal(await page.getByText("You've used all 20 free wines").count(), 0, `${where}: Pro is on`)
  })
}

/** The add-wine form, alone and under other sheets, and the sheets that follow a save. */
async function wineForm(options, where) {
  const app = { ...options, tabBar: 'ios', nativeTabs: true }
  await withApp({ ...app, account: 'guest', store: true }, async (page) => {
    const form = page.locator('.wine-form-modal')
    await openWineForm(page)
    await closes(page, 'Cellar', `${where}: an untouched form`)
    await openWineForm(page)
    await moreDetails(page)
    await closes(page, 'More', `${where}: only its details opened`)

    // Every field someone can type in, without leaving it: a native tap doesn't.
    const fields = {
      name: () => page.getByPlaceholder('e.g. Barolo Riserva'),
      winery: () => page.getByPlaceholder('e.g. Marchesi di Barolo'),
      vintage: () => page.getByPlaceholder('e.g. 2019'),
      varietal: () => page.getByLabel('Custom varietal'),
      region: () => form.locator('.region-picker input').first(),
      'glass price': () => form.getByPlaceholder('Optional').nth(0),
      'bottle price': () => form.getByPlaceholder('Optional').nth(1),
      place: () => form.locator('.place-picker input').first(),
      notes: () => form.locator('textarea').first(),
    }
    for (const [what, find] of Object.entries(fields)) {
      await openWineForm(page)
      await moreDetails(page)
      if (ROW_OF[what]) await detailRow(page, ROW_OF[what])
      if (what === 'notes') await form.getByRole('button', { name: 'Write a note' }).click()
      if (what === 'varietal') {
        // A grape that isn't listed keeps its box open; a listed one is typed over.
        await form.locator('.varietal-select select').selectOption('Merlot')
        await tapTab(page, 'Stats')
        await question(page).getByRole('button', { name: 'Keep editing' }).click()
        await question(page).waitFor({ state: 'detached' })
      } else await find().pressSequentially(/price|vintage/.test(what) ? '21' : 'Zq')
      // Out of sight in its closed line, it is still asked about.
      if (what === 'bottle price') await detailRow(page, ROW_OF[what])
      if (what === 'name' || what === 'place') await asks(page, 'Stats', 'Discard this wine?', values(page, '.wine-form-modal'), `${where}: ${what}`)
      else {
        await tapTab(page, 'Stats')
        await question(page).waitFor({ timeout: 4000 }).catch(() => assert.fail(`${where}: ${what} was lost unasked`))
        await question(page).getByRole('button', { name: 'Discard' }).click()
        await expectAt(page, 'Stats', `${where}: ${what}`)
      }
    }
    // A tag, and the Pro sheet over the form.
    await openWineForm(page)
    await moreDetails(page)
    await detailRow(page, 'Tasting tags')
    await form.locator('.tasting-tag-chip').first().click()
    await tapTab(page, 'Stats')
    await question(page).getByRole('button', { name: 'Discard' }).click()
    await expectAt(page, 'Stats', `${where}: a tag`)

    // Pro over the form: the text underneath is asked about too.
    await openWineForm(page)
    await fields.name().fill('Under Pro')
    await moreDetails(page)
    await detailRow(page, 'Tasting tags')
    await form.locator('.tasting-tags-pro-note .link-btn').click()
    await pro(page).waitFor()
    await asks(page, 'Cellar', 'Discard this wine?', values(page, '.wine-form-modal'), `${where}: Pro over the form`)

    // A failed save keeps the text, and it still counts. A wine already there asks twice at most.
    await openWineForm(page)
    await fields.name().fill('Barolo Riserva')
    await moreDetails(page)
    await fields.winery().fill('Marchesi di Barolo')
    await fields.vintage().fill('2016')
    await form.locator('.type-chips').getByText('Red', { exact: true }).click()
    await form.locator('[type=submit]').first().click()
    await page.getByRole('dialog').filter({ hasText: /already/i }).waitFor()
    await asks(page, 'Cellar', 'Discard this wine?', values(page, '.wine-form-modal'), `${where}: the same wine twice`)

    // Editing: untouched closes with its details, changed asks.
    for (const changed of [false, true]) {
      await tapTab(page, 'Cellar')
      await button(page, 'Barolo Riserva, show details').click()
      if (!changed) await closes(page, 'Stats', `${where}: wine details`)
      if (!changed) await tapTab(page, 'Cellar')
      if (!changed) await button(page, 'Barolo Riserva, show details').click()
      await page.locator('.wine-detail-edit').click()
      await page.locator('.wine-form-modal').waitFor()
      if (changed) {
        await fields.notes().waitFor({ timeout: 1000 }).catch(() => moreDetails(page))
        await fields.notes().fill('Changed my mind')
        await asks(page, 'Stats', 'Discard your changes?', values(page, '.wine-form-modal'), `${where}: an edit`)
      } else await closes(page, 'Stats', `${where}: an untouched edit`)
    }

    // What isn't typed counts too, on an edit that is otherwise untouched.
    const calendarDay = async () => {
      await detailRow(page, 'Tried on')
      await form.getByRole('button', { name: 'Previous month' }).click()
      await form.locator('.tried-on-day').first().click()
    }
    const changes = {
      '"Tried on"': calendarDay,
      'a "Had it again" date': async () => {
        await detailRow(page, 'Had it again')
        await form.locator('.repeat-pours').getByRole('button', { name: 'Add a date' }).click()
      },
      'a taste slider': async () => {
        await detailRow(page, /^Taste/)
        await form.locator('.taste-section').getByRole('slider').first().press('End')
      },
      'the value score': async () => {
        await detailRow(page, 'Price and value')
        await form.getByRole('slider', { name: 'Value' }).press('End')
      },
      'an added photo': async () => {
        await form.getByRole('button', { name: 'Add a photo' }).click()
        await form.locator('.wine-photo-field input[type=file]').nth(1).setInputFiles({ name: 'a.png', mimeType: 'image/png', buffer: Buffer.from(PHOTO.split(',')[1], 'base64') })
        await form.locator('.wine-photo-editor-item').waitFor()
      },
      'the wine type': async () => {
        await form.getByRole('button', { name: 'Change type' }).click()
        await form.locator('.type-chips').getByText('White', { exact: true }).click()
      },
    }
    for (const [what, change] of Object.entries(changes)) {
      await tapTab(page, 'Cellar')
      await button(page, 'Barolo Riserva, show details').click()
      await page.locator('.wine-detail-edit').click()
      await form.waitFor()
      await fields.notes().waitFor()
      await moreDetails(page)
      await change()
      await tapTab(page, 'Stats')
      await question(page).waitFor({ timeout: 4000 }).catch(() => assert.fail(`${where}: ${what} was lost unasked`))
      await question(page).getByRole('button', { name: 'Discard' }).click()
      await expectAt(page, 'Stats', `${where}: ${what}`)
    }

    // Saved: its place in the ranking, then the share card from there.
    for (const share of [false, true]) {
      await openWineForm(page)
      await fields.name().fill(`Reveal ${share}`)
      await form.locator('.type-chips').getByText('Red', { exact: true }).click()
      await form.getByRole('slider').first().press('End')
      await form.locator('[type=submit]').first().click()
      const reveal = page.locator('.rank-reveal-panel')
      await reveal.waitFor()
      if (share) {
        await reveal.getByRole('button', { name: /share/i }).click()
        await page.locator('#share-sheet-title').waitFor()
      }
      await closes(page, 'More', `${where}: ${share ? 'the share card' : 'the rank reveal'}`)
    }
  })
}

/** A photo removed and a friend picked; a wine from a menu scan; a label scan on its way. */
async function formScans(options, where) {
  const app = { ...options, tabBar: 'ios', nativeTabs: true }
  const friend = '33333333-0000-4000-8000-000000000001'
  let release = null
  const routes = {
    'GET /rest/v1/wines': ({ url }) => (url.searchParams.get('user_id') === `eq.${USER_ID}` ? { status: 200, body: [wine(1, USER_ID, 'Photo One', [PHOTO, PHOTO])] } : undefined),
    'GET /rest/v1/friendships': [{ id: friend, requester_id: USER_ID, addressee_id: friend, status: 'accepted', created_at: new Date(NOW).toISOString() }],
    'POST /rest/v1/rpc/friend_profiles': [{ id: friend, display_name: 'Alex Moreau', avatar_url: null, taste_prior: null }],
    'POST /functions/v1/scan-label': () => new Promise((resolve) => (release = () => resolve({ status: 500, body: { error: 'down' } }))),
  }
  await withApp({ ...app, account: 'pro', routes }, async (page) => {
    const form = page.locator('.wine-form-modal')
    for (const [what, change] of Object.entries({
      'a removed photo': () => form.getByRole('button', { name: 'Remove photo 1' }).click(),
      '"Drank with"': async () => {
        await detailRow(page, 'Drank with')
        await form.locator('.form-row-body').getByRole('button', { name: /Alex/ }).click()
      },
    })) {
      await tapTab(page, 'Cellar')
      await button(page, 'Photo One, show details').click()
      await page.locator('.wine-detail-edit').click()
      await form.waitFor()
      await moreDetails(page)
      await change()
      await tapTab(page, 'Stats')
      await question(page).waitFor({ timeout: 4000 }).catch(() => assert.fail(`${where}: ${what} was lost unasked`))
      await question(page).getByRole('button', { name: 'Discard' }).click()
      await expectAt(page, 'Stats', `${where}: ${what}`)
    }

    // A label scan on its way: the tap does nothing, and works again after.
    await openWineForm(page)
    await form.locator('.scan-box input[type=file]').setInputFiles({ name: 'label.png', mimeType: 'image/png', buffer: Buffer.from(PHOTO.split(',')[1], 'base64') })
    await page.locator('.scan-pour-overlay').waitFor()
    for (let waited = 0; !release && waited < 100; waited++) await later(50)
    assert.ok(release, `${where}: the scan is on its way`)
    for (const tab of ['Stats', 'Add']) await ignores(page, tab, `${where}: a label scan, tapping ${tab}`)
    assert.equal(await page.locator('.scan-pour-overlay').count(), 1, `${where}: still scanning`)
    await shot(page, 'label-scan-held', where)
    release()
    await page.locator('.scan-pour-overlay').waitFor({ state: 'detached' })
    await closes(page, 'Stats', `${where}: after the scan`)
  })

  const menu = { 'POST /functions/v1/scan-menu': { wines: [{ name: 'Plain Creek Pinot Noir', vintage: '2021', price: '$48' }], remaining: 29 } }
  await withApp({ ...app, account: 'pro', routes: menu }, async (page) => {
    await scanMenuPhoto(page, 'menu')
    await button(page, /^Add to cellar/).click()
    await page.locator('.wine-form-modal').waitFor()
    await asks(page, 'Cellar', 'Discard this wine?', values(page, '.wine-form-modal'), `${where}: a wine from a menu scan`, "This wine isn't in your cellar yet.")
  })
}

/** Save your account, and Pro under it. */
async function saveAccount(options, where) {
  const unconfirmed = { 'PUT /auth/v1/user': () => ({ status: 200, body: { id: USER_ID, email: '', new_email: 'someone@example.com', is_anonymous: true } }) }
  await withApp({ ...options, tabBar: 'ios', nativeTabs: true, account: 'guest', phone: 'ios', routes: unconfirmed }, async (page) => {
    const sheet = page.getByRole('dialog', { name: 'Save your account' })
    const open = async () => {
      await tapTab(page, 'More')
      await button(page, /^Save your account/).click()
      await sheet.waitFor()
    }
    await open()
    await closes(page, 'Cellar', `${where}: save your account`)
    for (const input of ['displayName', 'email', 'password']) {
      await open()
      if (!(await sheet.locator('.auth-form').count())) await sheet.getByRole('button', { name: /email/i }).first().click()
      await sheet.locator(`input[name=${input}]`).fill('someone@example.com')
      await asks(page, 'Stats', 'Discard your changes?', values(page, '.auth-form'), `${where}: save your account, ${input}`)
    }

    // Sent, waiting for the code: nothing unsent is left.
    await open()
    if (!(await sheet.locator('.auth-form').count())) await sheet.getByRole('button', { name: /email/i }).first().click()
    await sheet.locator('input[name=displayName]').fill('Someone')
    await sheet.locator('input[name=email]').fill('someone@example.com')
    await sheet.locator('input[name=password]').fill('a-long-password-1')
    await sheet.locator('.auth-form [type=submit]').click()
    await sheet.getByRole('heading', { name: 'Enter the code' }).waitFor()
    await shot(page, 'code-sent', where)
    await closes(page, 'Stats', `${where}: save your account, sent`)

    // Back in its form, what is typed there counts again (#700).
    await open()
    await sheet.getByRole('button', { name: 'Use a different email' }).click()
    await sheet.locator('input[name=email]').fill('another@example.com')
    await asks(page, 'Stats', 'Discard your changes?', values(page, '.auth-form'), `${where}: save your account, another email after the code was sent`)
  })
}

/** Save your account opened from the Pro sheet, which stays under it. */
async function saveOverPro(options, where) {
  await withApp({ ...options, tabBar: 'ios', nativeTabs: true, store: true, phone: 'ios', account: 'guest' }, async (page) => {
    const sheet = page.getByRole('dialog', { name: 'Save your account' })
    for (const typed of [false, true]) {
      await tapTab(page, 'More')
      await button(page, /^Export cellar/).click()
      await page.getByRole('button', { name: 'Save your account to continue' }).click()
      await sheet.waitFor()
      assert.equal(await pro(page).count(), 1, `${where}: Pro is under it`)
      if (typed) {
        await sheet.getByRole('button', { name: /email/i }).first().click()
        await sheet.locator('input[name=email]').fill('someone@example.com')
        await asks(page, 'Stats', 'Discard your changes?', values(page, '.auth-form'), `${where}: over Pro`)
      } else await closes(page, 'Stats', `${where}: save your account over Pro`)
    }
  })
}

/** Sheets with nothing typed: they close, and nothing is recorded as an answer. */
async function plainSheets(options, where) {
  const app = { ...options, tabBar: 'ios', nativeTabs: true }
  const kept = (page) => page.evaluate(() => Object.keys(localStorage).filter((key) => /skipped|snooze|dismiss|ranking-prompt/.test(key)))

  const withPhoto = { 'GET /rest/v1/wines': ({ url }) => (url.searchParams.get('user_id') === `eq.${USER_ID}` ? { status: 200, body: [wine(1, USER_ID, 'Photo One', [PHOTO, PHOTO]), wine(2, USER_ID, 'Two'), wine(3, USER_ID, 'Three')] } : undefined) }
  await withApp({ ...app, account: 'pro', phone: 'ios', routes: withPhoto }, async (page) => {
    await page.evaluate(() => Object.keys(localStorage).filter((key) => key.includes('quiz-skipped')).forEach((key) => localStorage.removeItem(key)))
    const before = await kept(page)
    await tapTab(page, 'More')
    await button(page, /^Taste quiz/).click()
    await page.locator('.taste-quiz').waitFor()
    await closes(page, 'Cellar', `${where}: the taste quiz`)
    assert.deepEqual(await kept(page), before, `${where}: the quiz isn't marked as skipped`)

    await tapTab(page, 'More')
    await button(page, /^Import your wines/).click()
    await page.locator('#import-title').waitFor()
    await closes(page, 'Stats', `${where}: the import, Pro`)

    const profile = () => page.getByRole('button', { name: 'Profile', exact: true }).click()
    await profile()
    await page.locator('.year-entry').click()
    await page.locator('.year-recap').waitFor()
    await closes(page, 'Cellar', `${where}: the year recap`)

    for (const [what, open] of Object.entries({
      'badge tiers': async () => {
        await profile()
        await button(page, /^Badges/).click()
        await button(page, 'How badge tiers work').click()
      },
      'Stats leaders': async () => {
        await tapTab(page, 'Stats')
        await page.locator('button', { hasText: 'Best value' }).first().click()
      },
      'the wines behind a Stats figure': async () => {
        await tapTab(page, 'Stats')
        await page.locator('.stats-tabs-row button', { hasText: 'Scores' }).click()
        await page.locator('button.score-column').last().click()
        await page.locator('#stats-wines-title').waitFor()
      },
      'stamp wines': async () => {
        await profile()
        await button(page, /^Passport/).click()
        await page.locator('.passport-stamp-btn').first().click()
      },
      'the shop age check': async () => {
        await tapTab(page, 'Cellar')
        await button(page, 'Photo One, show details').click()
        await page.getByRole('button', { name: /^Find a bottle on .*, Photo One$/ }).first().click()
        await page.locator('#shop-age-title').waitFor()
      },
      'the cellar share card': async () => {
        await tapTab(page, 'Cellar')
        await button(page, 'Photo One, show details').click()
        await page.locator('.wine-detail-modal, .modal').getByRole('button', { name: /^Share/ }).first().click()
        await page.locator('#share-sheet-title').waitFor()
      },
      notifications: async () => {
        await tapTab(page, 'Social')
        await page.getByRole('button', { name: 'Notifications', exact: true }).click()
      },
      'a wine photo': async () => {
        await tapTab(page, 'Cellar')
        await button(page, 'Photo One, show details').click()
        await page.locator('.wine-photo-thumb').first().click()
        await page.locator('.wine-photo-lightbox').waitFor()
      },
    })) {
      await open()
      await page.locator(SHEETS).first().waitFor()
      await closes(page, 'More', `${where}: ${what}`)
    }

    // A question counts the tap as its Cancel, and the wine it was about stays open (#1083).
    await tapTab(page, 'Cellar')
    const wines = await savedCopy(page)
    await button(page, 'Photo One, show details').click()
    await page.locator('.wine-detail-sheet').waitFor()
    const details = await seen(page)
    await page.getByRole('button', { name: 'Delete Photo One' }).click()
    await question(page).waitFor()
    await tapTab(page, 'Stats')
    await question(page).waitFor({ state: 'detached' })
    assert.deepEqual(await seen(page), details, `${where}: a question`)
    assert.equal(await page.locator('.wine-detail-sheet').count(), 1, `${where}: a question`)
    assert.equal(await savedCopy(page), wines, `${where}: nothing deleted`)
  })

  // The tour moves between tabs itself: a tap is ignored, as before.
  await withApp({ ...app, account: 'pro' }, async (page) => {
    await tapTab(page, 'More')
    await button(page, /^App tour/).click()
    await page.locator('#user-guide-title').waitFor()
    // It goes to its first stop, the cellar.
    await later(400)
    const [tab, title] = [await page.locator('h1').first().innerText(), await page.locator('#user-guide-title').innerText()]
    await tapTab(page, 'Stats')
    await later(400)
    assert.deepEqual([await page.locator('h1').first().innerText(), await page.locator('#user-guide-title').innerText()], [tab, title], `${where}: the tour`)
  })

  // A tag typed but not added (Pro), and the form still loading its code.
  await withApp({ ...app, account: 'pro' }, async (page) => {
    const code = []
    let loaded = false
    await page.route(/WineForm[^/]*\.js/, (route) => (loaded ? route.fallback() : code.push(route)))
    // The app fetches that code by itself 2.5 seconds after it opens, which a slow machine has already done by now.
    const asked = page.waitForRequest(/WineForm[^/]*\.js/)
    await page.reload()
    await tapTab(page, 'Add')
    await button(page, 'Type it in').click()
    await asked
    await later(400)
    assert.ok(code.length > 0, 'the form loads on its own')
    await closes(page, 'Stats', `${where}: a form still loading`)
    loaded = true
    await Promise.all(code.map((route) => route.fallback()))
    await later(600)
    await expectAt(page, 'Stats', `${where}: and it doesn't turn up afterwards`)
    await openWineForm(page)
    await moreDetails(page)
    await detailRow(page, 'Tasting tags')
    await page.getByPlaceholder(/^Add your own tag/).pressSequentially('flint')
    await asks(page, 'Stats', 'Discard this wine?', values(page, '.wine-form-modal'), `${where}: a tag not added yet`)
  })

  // Offered once, and offered again: neither tap is an answer.
  await withApp({ ...app, account: 'free' }, async (page) => {
    await page.evaluate(([id, wines]) => localStorage.setItem('decanti.guest-carry-over.v1', JSON.stringify([{ fromUserId: id, wines }])), [SECOND_USER_ID, [{ id: 'guest-1', name: 'From before', winery: 'Vietti', vintage: 2019, type: 'Red', status: 'tried', rating: 8, addedAt: NOW }]])
    for (let time = 0; time < 2; time++) {
      await page.reload()
      await page.locator('#upload-local-title').waitFor()
      await closes(page, 'More', `${where}: bring your wines, time ${time + 1}`)
    }
  })

  // The ranking question isn't answered "Not now".
  const server = planServer('free')
  server.set({ ranking_preference: null })
  await withApp({ ...app, account: 'free', routes: server.routes }, async (page) => {
    await rankingQuestion(page).waitFor()
    const before = await kept(page)
    await closes(page, 'Stats', `${where}: the ranking question`)
    assert.deepEqual(await kept(page), before, `${where}: the ranking question isn't answered`)
    // It doesn't come back over the new tab once the next sheet closes.
    await tapTab(page, 'More')
    await button(page, /^Export cellar/).click()
    await page.locator('#pro-paywall-title').waitFor()
    await tapTab(page, 'Cellar')
    await later(600)
    await expectAt(page, 'Cellar', `${where}: the ranking question stays closed`)
    await page.reload()
    await rankingQuestion(page).waitFor()
    await closes(page, 'Cellar', `${where}: the ranking question, asked again, on the same tab`)
    assert.deepEqual(await kept(page), before, `${where}: nor on the same tab`)
  })

  // A report with a note.
  const friend = '33333333-0000-4000-8000-000000000001'
  let hold = null
  const routes = {
    'GET /rest/v1/friendships': [{ id: friend, requester_id: USER_ID, addressee_id: friend, status: 'accepted', created_at: new Date(NOW).toISOString() }],
    'POST /rest/v1/rpc/friend_profiles': [{ id: friend, display_name: 'Alex Moreau', avatar_url: null, taste_prior: null }],
    'GET /rest/v1/wines': ({ url }) => (url.searchParams.get('user_id')?.includes(friend) ? { status: 200, body: [wine(9, friend, 'Theirs')] } : undefined),
    'POST /rest/v1/user_reports': () => new Promise((resolve) => (hold = () => resolve({ status: 500, body: { message: 'down' } }))),
  }
  await withApp({ ...app, account: 'pro', routes }, async (page) => {
    const open = async () => {
      await tapTab(page, 'Social')
      await button(page, /^Friends/).click()
      await button(page, 'View cellar').click()
      await page.locator('.friend-cellar-safety button').first().click()
      await page.getByRole('menuitem', { name: /^Report/ }).click()
      await page.locator('.report-sheet').waitFor()
    }
    await open()
    await closes(page, 'Stats', `${where}: a report`)
    await open()
    await page.locator('.report-sheet textarea').fill('Rude words')
    await page.locator('.report-reasons label').first().click()
    const sending = page.waitForRequest((request) => request.url().includes('/user_reports'))
    await page.locator('.report-sheet [type=submit]').click()
    await sending
    await ignores(page, 'Stats', `${where}: a report on its way`)
    hold()
    await page.locator('.report-sheet .form-error').waitFor()
    await asks(page, 'Stats', 'Discard your changes?', values(page, '.report-sheet'), `${where}: a report that failed`)
  })

  await withApp({ ...app, account: 'signed-out' }, async (page) => {
    await page.getByRole('button', { name: /^Try it first/ }).click()
    await page.getByRole('button', { name: 'Skip' }).click({ timeout: 5000 }).catch(() => {})
    await bar(page).waitFor()
    await tapTab(page, 'Cellar')
    await button(page, /Pick 3/).click()
    await page.locator('#loved-wines-title').waitFor()
    await closes(page, 'Stats', `${where}: three loved wines`)
  })
}

export const check = async () => {
  for (const look of looks) {
    const where = Object.values(look).join(' ')
    await Promise.all([proSheet, wineForm, formScans, saveAccount, saveOverPro, plainSheets].map((run) => run(look, where)))
  }
}
