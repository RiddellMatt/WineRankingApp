import assert from 'node:assert/strict'
import { createBackend, NOW, USER_ID } from '../backend.mjs'
import { confirmEmail } from '../confirmEmail.mjs'
import { GOOGLE, cancelSignIn, authState, later, openAdd, openSaveSheet, saveSheet, scanMenuPhoto, skipAhead, startSignIn, withApp } from '../check-helpers.mjs'
import { finishSignIn } from '../index.mjs'

export const name = 'closing a form with something entered asks first, whichever way it is closed, and closes at once with nothing entered (#696)'

const ENTERED = "What you've entered won't be saved."
const CHANGES = ['Discard your changes?', ENTERED]
const WINE = ['Discard this wine?', ENTERED]
const unsavedWine = (list) => ['Discard this wine?', `This wine isn't in your ${list} yet.`]

const question = (page) => page.getByRole('alertdialog')
const form = (page) => page.locator('.wine-form-modal')
const report = (page) => page.locator('.report-sheet')
const button = (page, words) => page.getByRole('button', { name: words }).first()
const entered = (sheet) => sheet.locator('input:not([type=file]), textarea').evaluateAll((fields) => fields.map((field) => (field.type === 'radio' ? field.checked : field.value)))

const close = (sheet) => () => sheet.getByRole('button', { name: 'Close' }).first().click()
const press = (sheet, words) => () => sheet.getByRole('button', { name: words, exact: true }).click()
const escape = (page) => () => page.keyboard.press('Escape')
const drag = (page, grabber) => async () => {
  // A drag presses at a point, so the sheet must be at rest there: it may still be springing back from the
  // last one. Asked of its animations, since on a busy machine two readings can match before it has moved.
  await page.waitForFunction((selector) => {
    for (let part = document.querySelector(selector); part; part = part.parentElement) {
      if (part.getAnimations().some((animation) => animation.playState !== 'finished')) return false
    }
    return true
  }, grabber)
  const { x, y } = await page.locator(grabber).boundingBox()
  await page.mouse.move(x + 5, y + 2)
  await page.mouse.down()
  await page.mouse.move(x + 5, y + 400, { steps: 5 })
  await page.mouse.up()
}
const outside = (page, backdrop) => () => page.locator(backdrop).click({ position: { x: 8, y: 8 } })

const wineWays = (page) => ({ X: close(form(page)), Escape: escape(page), 'a drag': drag(page, '.wine-form-modal .sheet-grabber') })
const saveWays = (page) => ({
  X: close(saveSheet(page)),
  'a tap outside': outside(page, '.auth-save-scrim'),
  'a drag': drag(page, '.auth-save-grabber'),
  'Not now': press(saveSheet(page), 'Not now'),
})
const reportWays = (page) => ({ X: close(report(page)), 'a tap outside': outside(page, '.modal-backdrop'), Cancel: press(report(page), 'Cancel') })

/** All of the question is on screen, and no word is cut. */
async function fits(page, where) {
  const faults = await question(page).evaluate((sheet) => {
    const { top, left, right, bottom } = sheet.getBoundingClientRect()
    const cut = [sheet, ...sheet.querySelectorAll('h2, p, button')].filter((part) => part.scrollWidth > part.clientWidth + 1 || part.scrollHeight > part.clientHeight + 1)
    return [...(top < 0 || left < 0 || right > innerWidth || bottom > innerHeight ? ['off the screen'] : []), ...cut.map((part) => `cut: ${part.className || part.tagName}`)]
  })
  assert.deepEqual(faults, [], `${where}: the question`)
}

async function asked(page, [title, message], where) {
  await question(page).waitFor({ timeout: 4000 }).catch(() => assert.fail(`${where}: it didn't ask`))
  assert.deepEqual([await question(page).getByRole('heading').innerText(), await question(page).locator('p').innerText()], [title, message], where)
  assert.deepEqual(await question(page).getByRole('button').allInnerTexts(), ['Discard', 'Keep editing'], where)
}

/** It asks; Escape and "Keep editing" change nothing, "Discard" closes it. */
async function asks(page, sheet, leave, words, where) {
  const before = await entered(sheet)
  await leave()
  await asked(page, words, where)
  await fits(page, where)
  if (process.env.HARNESS_SHOTS) {
    await later(350)
    await page.screenshot({ path: `${process.env.HARNESS_SHOTS}/696-${where}.png`.replaceAll(/[ ?:',"]+/g, '-') })
  }
  await page.keyboard.press('Escape')
  await question(page).waitFor({ state: 'detached' })
  await later(150)
  assert.deepEqual([await question(page).count(), await sheet.count()], [0, 1], `${where}: Escape on the question`)
  assert.deepEqual(await entered(sheet), before, `${where}: Escape on the question`)
  await leave()
  await question(page).getByRole('button', { name: 'Keep editing' }).click()
  await question(page).waitFor({ state: 'detached' })
  assert.deepEqual(await entered(sheet), before, `${where}: Keep editing`)
  await leave()
  await question(page).getByRole('button', { name: 'Discard' }).click()
  await sheet.waitFor({ state: 'detached' })
}

/** It closes without a question. */
async function closes(page, sheet, leave, where) {
  await leave()
  await sheet.waitFor({ state: 'detached', timeout: 4000 }).catch(() => assert.fail(`${where}: it stayed`))
  assert.equal(await question(page).count(), 0, where)
}

/** Nothing happens at all. */
async function ignored(page, sheet, leave, where) {
  await leave()
  await later(200)
  assert.deepEqual([await sheet.count(), await question(page).count()], [1, 0], where)
}
/** Until the request is out and held. */
async function heldBack(count, where) {
  for (let waited = 0; !count() && waited < 100; waited++) await later(50)
  assert.ok(count(), `${where}: the request is out`)
}
/** For a button that is off meanwhile: a tap on it all the same. */
const tapAnyway = (sheet, words) => () => sheet.getByRole('button', { name: words, exact: true }).first().click({ force: true })

/**
 * Scores the wine with a tap on the track, as a finger does. A key would need the focus, which the form
 * takes away a few times just after it opens or reads a label, to keep the keyboard down.
 */
async function score(page, where) {
  const slider = form(page).getByRole('slider').first()
  const { width, height } = await slider.boundingBox()
  await slider.click({ position: { x: width * 0.8, y: height / 2 } })
  assert.notEqual(await slider.getAttribute('aria-valuenow'), '0', `${where}: the score`)
}

async function addAndEdit(look, where) {
  await withApp({ ...look, account: 'guest' }, async (page) => {
    const nameField = page.getByPlaceholder('e.g. Barolo Riserva')
    const open = async () => {
      await openAdd(page)
      await button(page, 'Type it in').click()
      await form(page).waitFor()
    }
    for (const [way, leave] of Object.entries(wineWays(page))) {
      await open()
      await closes(page, form(page), leave, `${where}: an untouched new wine, ${way}`)
      await open()
      await nameField.fill('Zq')
      await asks(page, form(page), leave, WINE, `${where}: a new wine, ${way}`)
    }

    // A place typed and not chosen counts. Escape closes its list first, and only that.
    await open()
    await form(page).locator('.form-details-toggle').click()
    await page.locator('.form-row-head').filter({ hasText: 'Where you drank it' }).click()
    const place = form(page).locator('.place-picker input').first()
    await place.pressSequentially('Zq')
    await page.keyboard.press('Escape')
    await later(200)
    assert.deepEqual([await form(page).count(), await question(page).count(), await place.inputValue()], [1, 0, ''], `${where}: Escape in the place list`)
    await place.pressSequentially('Zq')
    await asks(page, form(page), close(form(page)), WINE, `${where}: a place not chosen`)

    // A photo still "Adding…" is the only thing in the form.
    await open()
    await form(page).locator('.form-details-toggle').click().catch(() => {})
    await form(page).getByRole('button', { name: 'Add a photo' }).click()
    await page.evaluate(() => {
      const real = window.createImageBitmap
      window.createImageBitmap = async (...file) => {
        await new Promise((resolve) => (window.letPhotoIn = resolve))
        window.createImageBitmap = real
        return real(...file)
      }
    })
    const buffer = await page.screenshot({ clip: { x: 0, y: 0, width: 60, height: 60 } })
    await form(page).locator('.wine-photo-field input[type=file]').nth(1).setInputFiles({ name: 'a.png', mimeType: 'image/png', buffer })
    await form(page).getByRole('button', { name: 'Adding…' }).waitFor()
    await close(form(page))()
    await asked(page, WINE, `${where}: a photo still being added`)
    await question(page).getByRole('button', { name: 'Keep editing' }).click()
    await page.evaluate(() => window.letPhotoIn())
    await form(page).locator('.wine-photo-editor-item').waitFor()
    await asks(page, form(page), close(form(page)), WINE, `${where}: the photo once added`)

    await page.locator('.tabs-dock button').first().click()
    const edit = async () => {
      await page.locator('.wine-card .wine-main').first().click()
      await page.locator('.wine-detail-edit').click()
      await form(page).waitFor()
    }
    for (const [way, leave] of Object.entries(wineWays(page))) {
      await edit()
      await closes(page, form(page), leave, `${where}: an untouched edit, ${way}`)
      await edit()
      if (!(await form(page).locator('.note-field, textarea').count())) await form(page).getByRole('button', { name: 'Write a note' }).click()
      await form(page).locator('textarea').first().fill('Changed my mind')
      await asks(page, form(page), leave, CHANGES, `${where}: an edit, ${way}`)
    }
  })
}

async function scanned(look, where) {
  const routes = {
    // Nobody can tell its type, so both buttons open the form to ask.
    'POST /functions/v1/scan-menu': { wines: [{ name: 'Hollow Lane Reserve', vintage: '2021', price: '$48' }], remaining: 29 },
    'POST /functions/v1/scan-label': { label: { name: 'Hill House Merlot', winery: 'Hill Estate', vintage: 2019, varietal: '', region: 'Oregon', type: null, uncertain: [] }, remaining: 3 },
  }
  await withApp({ ...look, account: 'pro', routes }, async (page) => {
    await scanMenuPhoto(page, 'menu')
    for (const [list, add] of [['cellar', /^Add to cellar/], ['wishlist', /^Save to try/]]) {
      for (const [way, leave] of Object.entries(wineWays(page))) {
        await button(page, add).click()
        await form(page).waitFor()
        await asks(page, form(page), leave, unsavedWine(list), `${where}: from a menu, for the ${list}, ${way}`)
      }
    }
    await button(page, /^Add to cellar/).click()
    await score(page, `${where}: from a menu`)
    await asks(page, form(page), close(form(page)), WINE, `${where}: from a menu, then scored`)
  })
  await withApp({ ...look, account: 'pro', routes }, async (page) => {
    const scan = async () => {
      await openAdd(page)
      const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('button', { name: 'Scan label' }).click()])
      await chooser.setFiles({ name: 'label.png', mimeType: 'image/png', buffer: await page.screenshot({ clip: { x: 0, y: 60, width: 200, height: 200 } }) })
      await page.locator('.read-wine h3').waitFor()
    }
    for (const [way, leave] of Object.entries(wineWays(page))) {
      await scan()
      await asks(page, form(page), leave, unsavedWine('cellar'), `${where}: from a label, ${way}`)
    }
    await scan()
    await score(page, `${where}: from a label`)
    await asks(page, form(page), close(form(page)), WINE, `${where}: from a label, then scored`)
  })
}

async function saveAccount(look, where) {
  const mail = confirmEmail({ user: createBackend({ account: 'guest' }).session().user })
  // While `holding`, a code checked or sent again gets no answer until it is let go.
  let holding = false
  const held = []
  const maybeHeld = async (request) => {
    if (holding) await new Promise((resolve) => held.push(resolve))
    return mail.handle(request)
  }
  const routes = {
    ...mail.routes,
    ...Object.fromEntries(['POST /auth/v1/verify', 'POST /auth/v1/resend', 'PUT /auth/v1/user', 'POST /auth/v1/recover'].map((what) => [what, maybeHeld])),
  }
  await withApp({ ...look, account: 'guest', phone: 'ios', events: true, routes }, async (page) => {
    const sheet = saveSheet(page)
    const withEmail = async () => {
      await openSaveSheet(page)
      await sheet.getByRole('button', { name: 'Continue with email' }).click()
    }
    const field = (input) => sheet.locator(`input[name=${input}]`)
    /** What a way out leaves behind: events, and what the phone keeps. */
    const recorded = () => page.evaluate(() => ({ events: window.harnessEvents.map(({ name }) => name), kept: JSON.stringify(Object.entries(localStorage).filter(([key]) => !/auth-token/.test(key)).sort()) }))

    const ways = Object.entries(saveWays(page))
    for (const [way, leave] of ways) {
      await openSaveSheet(page)
      await closes(page, sheet, leave, `${where}: save your account, untouched, ${way}`)
      await withEmail()
      await closes(page, sheet, leave, `${where}: save your account, its empty form, ${way}`)
      await withEmail()
      await field('email').fill('someone@example.com')
      await asks(page, sheet, leave, CHANGES, `${where}: save your account, ${way}`)
    }
    for (const input of ['displayName', 'password']) {
      await withEmail()
      await field(input).fill('Someone')
      await asks(page, sheet, close(sheet), CHANGES, `${where}: save your account, only the ${input}`)
    }

    // "Not now": kept, it records nothing; discarded, the same as with nothing typed.
    const notNow = press(sheet, 'Not now')
    await withEmail()
    const before = await recorded()
    await notNow()
    await sheet.waitFor({ state: 'detached' })
    const plain = await recorded()
    await withEmail()
    await field('email').fill('someone@example.com')
    const open = await recorded()
    await notNow()
    await question(page).getByRole('button', { name: 'Keep editing' }).click()
    assert.deepEqual(await recorded(), open, `${where}: "Not now", then Keep editing`)
    await notNow()
    await question(page).getByRole('button', { name: 'Discard' }).click()
    await sheet.waitFor({ state: 'detached' })
    const after = await recorded()
    assert.deepEqual([after.events.slice(open.events.length), after.kept], [plain.events.slice(before.events.length), plain.kept], `${where}: "Not now", then Discard`)

    // The code screen: everything has been sent, so nothing asks, a half-typed code included.
    await withEmail()
    await field('displayName').fill('Someone')
    await field('email').fill('someone@example.com')
    await field('password').fill('a-long-password-1')
    await sheet.locator('.auth-form [type=submit]').click()
    for (const [way, leave] of ways) {
      await sheet.getByRole('heading', { name: 'Enter the code' }).waitFor()
      await page.locator('.reset-code-input').fill('12')
      await closes(page, sheet, leave, `${where}: save your account, the code screen, ${way}`)
      await page.locator('.tabs-dock button').first().click()
      await button(page, 'Enter code').click()
    }

    // A code checked or sent again may never be answered: the ways out do what they did before, and nothing asks (#696).
    const codeScreen = async () => {
      if (!(await sheet.count())) {
        await page.locator('.tabs-dock button').first().click()
        await button(page, 'Enter code').click()
      }
      await sheet.getByRole('heading', { name: 'Enter the code' }).waitFor()
    }
    const typeCode = () => page.locator('.reset-code-input').fill(mail.code('someone@example.com'))
    const sendAgain = async () => {
      await skipAhead(page, 61_000)
      await sheet.getByRole('button', { name: 'Send a new code', exact: true }).click()
    }
    holding = true
    const { 'a drag': dragIt, ...stillWork } = saveWays(page)
    for (const [request, start, dragCloses] of [['the code is checked', typeCode, false], ['a new code is sent', sendAgain, true]]) {
      for (const [way, leave] of Object.entries(dragCloses ? saveWays(page) : stillWork)) {
        await codeScreen()
        const before = held.length
        await start()
        await heldBack(() => held.length > before, `${where}: while ${request}`)
        // As before, a drag is held off only while a code is checked.
        if (!dragCloses) await ignored(page, sheet, dragIt, `${where}: while ${request}, a drag`)
        await closes(page, sheet, leave, `${where}: while ${request}, ${way}`)
      }
    }
    // Saved: the app closes it, and never asks.
    await codeScreen()
    const last = held.length
    await typeCode()
    await heldBack(() => held.length > last, `${where}: the last check`)
    holding = false
    held.at(-1)()
    await sheet.waitFor({ state: 'detached', timeout: 8000 })
    assert.equal(await question(page).count(), 0, `${where}: saved`)
  })
  // "Use a different email" while a new code is on its way: the email form still holds what was typed,
  // so it asks, and Discard closes with the request still out.
  const slow = confirmEmail({ user: createBackend({ account: 'guest' }).session().user })
  const noAnswer = () => new Promise(() => {})
  let resends = 0
  await withApp({ ...look, account: 'guest', phone: 'ios', routes: slow.routes }, async (page) => {
    const sheet = saveSheet(page)
    await openSaveSheet(page)
    await sheet.getByRole('button', { name: 'Continue with email' }).click()
    await sheet.locator('input[name=displayName]').fill('Someone')
    await sheet.locator('input[name=email]').fill('someone@example.com')
    await sheet.locator('input[name=password]').fill('a-long-password-1')
    await sheet.locator('.auth-form [type=submit]').click()
    await sheet.getByRole('heading', { name: 'Enter the code' }).waitFor()
    for (const what of ['POST /auth/v1/resend', 'PUT /auth/v1/user']) slow.routes[what] = () => (resends++, noAnswer())
    await skipAhead(page, 61_000)
    await sheet.getByRole('button', { name: 'Send a new code', exact: true }).click()
    await heldBack(() => resends, `${where}: a new code, then a different email`)
    await sheet.getByRole('button', { name: 'Use a different email' }).click()
    const typed = ['Someone', 'someone@example.com', 'a-long-password-1']
    const fields = () => Promise.all(['displayName', 'email', 'password'].map((input) => sheet.locator(`input[name=${input}]`).inputValue()))
    assert.deepEqual(await fields(), typed, `${where}: back on the email form`)
    for (const [way, leave] of Object.entries(saveWays(page))) {
      await leave()
      await asked(page, CHANGES, `${where}: a different email while a code is sent, ${way}`)
      await question(page).getByRole('button', { name: 'Keep editing' }).click()
      await question(page).waitFor({ state: 'detached' })
      assert.deepEqual(await fields(), typed, `${where}: a different email while a code is sent, ${way}`)
    }
    await asks(page, sheet, close(sheet), CHANGES, `${where}: a different email while a code is sent, Discard`)
  })
  // A password reset's code screen, where what was typed is still in the form.
  // Its own server: the guest above has saved.
  const other = confirmEmail({ user: createBackend({ account: 'guest' }).session().user })
  const resetRoutes = {
    ...other.routes,
    'POST /auth/v1/verify': async (request) => {
      await new Promise((resolve) => held.push(resolve))
      return other.handle(request)
    },
  }
  await withApp({ ...look, account: 'guest', phone: 'ios', routes: resetRoutes }, async (page) => {
    const sheet = saveSheet(page)
    await openSaveSheet(page)
    await sheet.getByRole('button', { name: 'Continue with email' }).click()
    await sheet.getByRole('button', { name: 'Already have an account? Sign in' }).click()
    await sheet.getByRole('button', { name: 'Forgot password?' }).click()
    await sheet.locator('input[name=email]').fill('reset@example.com')
    await sheet.locator('.auth-form [type=submit]').click()
    await sheet.getByRole('heading', { name: 'Enter the code' }).waitFor()
    const before = held.length
    await page.locator('.reset-code-input').fill('123456')
    await heldBack(() => held.length > before, `${where}: a reset code`)
    await closes(page, sheet, close(sheet), `${where}: while a reset code is checked, X`)
  })
}

/** A sign-in given up on arrives while the question is up: the app closes the sheet, and the question goes with it. */
async function lateSignIn() {
  for (const way of ['X', 'Not now', 'a tab tap']) {
    await withApp({ account: 'guest', phone: 'ios', tabBar: 'ios', nativeTabs: true }, async (page) => {
      const sheet = saveSheet(page)
      const tab = (name) => page.getByRole('navigation', { name: 'Tab bar' }).getByRole('button', { name, exact: true }).click()
      await tab('More')
      await button(page, /^Save your account/).click()
      await sheet.getByRole('button', { name: 'Continue with email' }).click()
      const before = await authState(page)
      await startSignIn(page, GOOGLE)
      await cancelSignIn(page, before)
      await sheet.locator('input[name=email]').fill('someone@example.com')
      const leave = { X: close(sheet), 'Not now': press(sheet, 'Not now'), 'a tab tap': () => tab('Cellar') }[way]
      await leave()
      await asked(page, CHANGES, `late sign-in, ${way}`)
      await finishSignIn(page)
      await sheet.waitFor({ state: 'detached', timeout: 15_000 })
      await question(page).waitFor({ state: 'detached', timeout: 4000 }).catch(() => assert.fail(`late sign-in, ${way}: the question stayed`))
    })
  }
}

async function reporting(look, where) {
  const friend = '33333333-0000-4000-8000-000000000001'
  let answer = null
  const routes = {
    'GET /rest/v1/friendships': [{ id: friend, requester_id: USER_ID, addressee_id: friend, status: 'accepted', created_at: new Date(NOW).toISOString() }],
    'POST /rest/v1/rpc/friend_profiles': [{ id: friend, display_name: 'Alex Moreau', avatar_url: null, taste_prior: null }],
    'POST /rest/v1/user_reports': () => new Promise((resolve) => (answer = () => resolve({ status: 201, body: null }))),
  }
  await withApp({ ...look, account: 'pro', routes }, async (page) => {
    const note = report(page).locator('textarea')
    await page.locator('.tabs-dock button').filter({ hasText: 'Social' }).click()
    await button(page, /^Friends/).click()
    await button(page, 'View cellar').click()
    const open = async () => {
      await page.locator('.friend-cellar-safety button').first().click()
      await page.getByRole('menuitem', { name: /^Report/ }).click()
      await report(page).waitFor()
    }
    for (const [way, leave] of Object.entries(reportWays(page))) {
      // A reason, or only spaces, is nothing entered.
      await open()
      await report(page).locator('.report-reasons label').first().click()
      await note.fill('  ')
      await closes(page, report(page), leave, `${where}: a report without a note, ${way}`)
      await open()
      await note.fill('Rude words')
      await asks(page, report(page), leave, CHANGES, `${where}: a report, ${way}`)
    }
    const send = async () => {
      answer = null
      await open()
      await note.fill('Rude words')
      await report(page).locator('.report-reasons label').first().click()
      await report(page).locator('[type=submit]').click()
      await heldBack(() => answer, `${where}: a report`)
    }
    const others = reportWays(page)
    delete others.Cancel
    // A report on its way may never be answered: X and a tap outside close, as before, and nothing asks (#696).
    for (const [way, leave] of Object.entries(others)) {
      await send()
      await ignored(page, report(page), tapAnyway(report(page), 'Cancel'), `${where}: a report on its way, Cancel`)
      await closes(page, report(page), leave, `${where}: a report on its way, ${way}`)
    }
    for (const [way, leave] of Object.entries({ ...others, Done: press(report(page), 'Done') })) {
      await send()
      answer()
      await report(page).getByText('Thanks.').waitFor()
      await closes(page, report(page), leave, `${where}: a report that was sent, ${way}`)
    }
  })
}

// Large text on both sizes: the question stands over each of the three sheets.
const looks = ['375x667', '430x932'].flatMap((size) => ['red', 'white'].flatMap((theme) => [100, 150].map((textScale) => ({ size, theme, textScale }))))

export const check = async () => {
  for (const look of looks) {
    const where = Object.values(look).join(' ')
    await Promise.all([addAndEdit, scanned, saveAccount, reporting].map((run) => run(look, where)))
  }
  await lateSignIn()
}
