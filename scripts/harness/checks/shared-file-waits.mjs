import assert from 'node:assert/strict'
import { confirmEmail } from '../confirmEmail.mjs'
import { finishSignIn, openPaywall, shareFile, sharedCopies } from '../index.mjs'
import {
  closePro, comeBack, DEAD, fillEmail, gate, goProFromImport, importFile, importSheet, importTitle, later, openEditProfile, openSaveSheet, pickImport,
  renewing, reopenLater, saveSheet, signIn, signOut, submit, tap, typeWine, versionFile, WAYS_IN, withApp, withImport,
} from '../check-helpers.mjs'

export const name = 'a shared file waits for whatever is open, a form above all, then opens; an open import takes it or asks which file to keep (#940)'

const BUSY = 'Your file will open when you finish here.'
const SIGNED_OUT = "Your file is ready. Sign in or tap Try it first, and we'll open it."
/** Signed out it is a line on the screen; in the app, a toast. */
const said = (page, words) => page.locator(words === SIGNED_OUT ? '.auth-shared-file' : '.toast', { hasText: words }).waitFor()
/** Stands for anything open: it stays through a sign-out, which a form of the app's own can't. */
const holdOpen = (page) => page.evaluate(() => { const mark = Object.assign(document.createElement('div'), { id: 'held-open' }); mark.setAttribute('data-unsaved', ''); document.body.append(mark) })
const letGo = (page) => page.evaluate(() => document.getElementById('held-open').remove())
const offerOf = (page) => page.getByRole('dialog', { name: 'Bring your wines with you?' })
const question = (page) => page.getByRole('alertdialog', { name: 'Use the new file?' })
const tab = (page, n) => page.locator('.tabs-dock button').nth(n).click()
const file = (wines, title) => ({ ...importFile(wines, title), name: `${wines}.csv` })
const spreadsheet = (wines) => `${wines} wines from your spreadsheet`

/** Shares a file where it has to wait, and checks that it says so, shows nothing and leaves `kept` as it was. */
async function waits(page, where, { words = BUSY, kept = async () => null } = {}) {
  const before = await kept()
  await shareFile(page, file(3))
  await said(page, words)
  await later(900)
  assert.equal(await importSheet(page).count(), 0, `${where}: the import opened over it`)
  assert.deepEqual(await kept(), before, `${where}: something changed`)
  // Read already, so the copy is gone.
  assert.deepEqual(await sharedCopies(page), [], where)
}
const opens = (page, where) => importTitle(page, spreadsheet(3)).catch((error) => {
  throw new Error(`${where}: the file didn't open after it (${error.message.split('\n')[0]})`)
})
const value = (locator) => () => locator.inputValue()

/** Each on a page of its own: get there, what must be kept, and the way out. */
const PLACES = {
  'the add form': {
    open: async (page) => {
      await page.locator('.tab-fab').click()
      await tap(page, 'Type it in')
      await page.locator('.wine-form-body input[type=text], .wine-form-body input:not([type])').first().fill('Half a name')
      await page.locator('.wine-form-body input').first().blur()
    },
    kept: (page) => value(page.locator('.wine-form-body input[type=text], .wine-form-body input:not([type])').first()),
    leave: async (page) => {
      await page.locator('.wine-form-backdrop').getByRole('button', { name: /^(Close|Cancel)$/ }).first().click()
      await tap(page, 'Discard')
    },
  },
  'wine details, then its edit form': {
    open: async (page) => {
      await page.locator('.wine-list .wine-name').first().click()
      await page.locator('.wine-detail-sheet').waitFor()
    },
    leave: async (page) => {
      // From one sheet to the next: the file doesn't slip in between.
      await page.locator('.wine-detail-sheet').getByRole('button', { name: 'Edit' }).click()
      await page.locator('.wine-form-backdrop').waitFor()
      await later(900)
      assert.equal(await importSheet(page).count(), 0, 'between details and the form')
      await page.locator('.wine-form-backdrop').getByRole('button', { name: /^(Close|Cancel)$/ }).first().click()
    },
  },
  'the add form, then the ranking its save opens': {
    open: (page) => typeWine(page, 'Later Rated'),
    leave: async (page) => {
      await page.locator('.wine-form-submit').click()
      const reveal = page.locator('.rank-reveal-panel[aria-labelledby="rank-reveal-title"]')
      await reveal.waitFor()
      await later(1200)
      assert.equal(await importSheet(page).count(), 0, 'over the ranking')
      await reveal.getByRole('button', { name: /^(Done|Not now|See my cellar)/ }).first().click()
    },
  },
  'the 21 or older question': {
    open: async (page) => {
      await page.locator('.cellar-segment-btn').nth(1).click()
      await page.locator('.wishlist-list').getByRole('button', { name: /^Find / }).first().click()
      await page.locator('.shop-age-gate').waitFor()
    },
    leave: (page) => page.locator('.shop-age-gate .btn.ghost').click(),
  },
  'the Pro sheet': { account: 'free', open: openPaywall, leave: closePro },
  'the save sheet': {
    account: 'guest',
    open: async (page) => {
      await openSaveSheet(page)
      await saveSheet(page).getByRole('button', { name: 'Continue with email' }).click()
      await saveSheet(page).locator('[name="email"]').fill('gus@example.com')
    },
    kept: (page) => value(saveSheet(page).locator('[name="email"]')),
    leave: async (page) => {
      await tap(page, 'Not now')
      await tap(page, 'Discard')
    },
  },
  'the guide': {
    open: async (page) => {
      await tab(page, 4)
      await page.getByRole('button', { name: /App tour/ }).click()
      await page.locator('.user-guide-card').waitFor()
    },
    leave: (page) => tap(page, 'Skip'),
  },
  'filters': {
    open: async (page) => {
      await page.locator('.cellar-search-wrap, .cellar-filter-bar').first().waitFor().catch(() => {})
      await page.getByRole('button', { name: /^(Sort|Order|Filter)/ }).first().click()
      await page.locator('.cellar-view-sheet').waitFor()
    },
    leave: (page) => page.locator('.cellar-view-sheet').getByRole('button', { name: /^(Close|Done|Show)/ }).first().click(),
  },
  'a name on Edit profile, left without saving': {
    open: async (page) => {
      const field = await openEditProfile(page)
      await field.fill('Half a na')
      await field.blur()
    },
    kept: (page) => value(page.getByLabel('Display name')),
    leave: (page) => page.getByLabel('Display name').evaluate((field) => field.form.querySelector('button').click()),
  },
  'notification settings changed, not saved': {
    open: async (page) => {
      await tab(page, 4)
      await page.getByRole('button', { name: /^Notifications/ }).first().click()
      await page.getByLabel('Friend requests').click()
      await page.getByLabel('Friend requests').evaluate((box) => box.blur())
      await page.locator('.settings-commit').getByRole('button', { name: 'Cancel' }).and(page.locator(':enabled')).waitFor()
    },
    leave: (page) => page.locator('.settings-commit').getByRole('button', { name: 'Cancel' }).click(),
  },
  'a field with the keyboard up': {
    open: (page) => page.locator('.cellar-search input, input[type=search], .filter-bar input').first().fill('bar'),
    kept: (page) => value(page.locator('.cellar-search input, input[type=search], .filter-bar input').first()),
    leave: (page) => page.evaluate(() => document.activeElement.blur()),
  },
  "a friend's address": {
    open: async (page) => {
      await tab(page, 1)
      await page.locator('.friends-tab').nth(1).click()
      await page.getByLabel('Their Decanti sign-in email').fill('fri')
      await page.getByLabel('Their Decanti sign-in email').blur()
    },
    kept: (page) => value(page.getByLabel('Their Decanti sign-in email')),
    leave: (page) => page.getByLabel('Their Decanti sign-in email').fill('').then(() => page.evaluate(() => document.activeElement.blur())),
  },
  'typing DELETE': {
    open: async (page) => {
      await openEditProfile(page)
      await page.locator('#delete-account').getByRole('button', { name: 'Delete account' }).click()
      await page.getByLabel('Type DELETE to confirm').fill('DEL')
      await page.getByLabel('Type DELETE to confirm').blur()
    },
    kept: (page) => value(page.getByLabel('Type DELETE to confirm')),
    leave: (page) => page.locator('.account-delete-form').getByRole('button', { name: 'Cancel' }).click(),
  },
}

async function overPlaces() {
  const results = await Promise.allSettled(Object.entries(PLACES).map(([where, place]) =>
    withApp({ account: place.account ?? 'pro', phone: 'ios' }, async (page) => {
      await place.open(page)
      await waits(page, where, { kept: place.kept?.(page) })
      await place.leave(page)
      await opens(page, where)
    }).catch((error) => {
      throw new Error(`${where}: ${error.message}`)
    })))
  const failed = results.filter(({ status }) => status === 'rejected').map(({ reason }) => reason.message)
  assert.equal(failed.length, 0, failed.join('\n\n'))
}

async function signedOut() {
  // On the choices. Trying it first opens the file, and so does signing in.
  await withApp({ account: 'signed-out', phone: 'ios' }, async (page) => {
    await waits(page, 'the welcome screen', { words: SIGNED_OUT })
    // The button it names can be tapped with the message up.
    await tap(page, WAYS_IN[2])
    await opens(page, 'a new guest')
  })
  await withApp({ account: 'signed-out', phone: 'ios', emailAccount: 'pro' }, async (page) => {
    await waits(page, 'the welcome screen', { words: SIGNED_OUT })
    await signIn(page)
    await opens(page, 'signing in')
  })
  // A sign-in in the browser still finds its way back, with a file waiting.
  await withApp({ account: 'signed-out', phone: 'ios', emailAccount: 'pro' }, async (page) => {
    await waits(page, 'before Google', { words: SIGNED_OUT })
    await tap(page, WAYS_IN[1])
    await page.waitForFunction(() => window.harnessPhone.opened.length === 1)
    await finishSignIn(page)
    await opens(page, 'Google')
  })
  // Closed meanwhile: nothing opens, and sharing again works.
  await withApp({ account: 'signed-out', phone: 'ios' }, async (page) => {
    await waits(page, 'before closing', { words: SIGNED_OUT })
    await page.reload()
    await tap(page, WAYS_IN[2])
    await page.locator('.tabs-dock').waitFor()
    await later(1500)
    assert.equal(await importSheet(page).count(), 0, 'after a restart')
    await shareFile(page, file(3))
    await opens(page, 'shared again')
  })
  // The emailed code, then choosing a password.
  const mail = confirmEmail()
  await withApp({ account: 'signed-out', phone: 'ios', routes: mail.routes }, async (page) => {
    await fillEmail(page, 'Create account')
    await submit(page)
    await page.getByRole('heading', { name: 'Enter the code' }).waitFor()
    await page.locator('.reset-code-input').fill('12')
    await waits(page, 'the code', { kept: value(page.locator('.reset-code-input')) })
    // The app forgets the password when it closes, so one is asked for after the code.
    await page.reload()
    await page.locator('.reset-code-input').fill(mail.code('second@example.com'))
    await page.getByRole('heading', { name: 'Set your password' }).waitFor()
    await page.locator('.auth-form input').fill('grapes-')
    await waits(page, 'choosing a password', { kept: value(page.locator('.auth-form input')) })
    await page.locator('.auth-form input').fill('grapes-789')
    await tap(page, 'Save password')
    await tap(page, 'Continue to Decanti')
    await opens(page, 'choosing a password')
  })
}

/** From "Save your account" to an account that exists already: the offer comes first, when its cellar does. */
async function guestSignsIn() {
  let slow = false
  const routes = { 'GET /rest/v1/wines': () => (slow ? later(1800) : undefined) }
  await withApp({ account: 'guest', phone: 'ios', emailAccount: 'pro', routes }, async (page) => {
    await openSaveSheet(page)
    await saveSheet(page).getByRole('button', { name: 'Continue with email' }).click()
    await saveSheet(page).getByRole('button', { name: 'Already have an account? Sign in' }).click()
    await waits(page, 'saving the account')
    await saveSheet(page).locator('[name="email"]').fill('second@example.com')
    await saveSheet(page).locator('[name="password"]').fill('not-a-secret')
    slow = true
    await saveSheet(page).locator('.auth-submit').click()
    await offerOf(page).waitFor({ timeout: 15_000 })
    await later(1200)
    assert.equal(await importSheet(page).count(), 0, 'the import opened behind "Bring your wines with you?"')
    await offerOf(page).getByRole('button', { name: 'Not now' }).click()
    await opens(page, 'answering the offer')
  })
  // Saved where it is, it is the same account.
  await withApp({ account: 'guest', phone: 'ios' }, async (page) => {
    await openSaveSheet(page)
    await waits(page, 'saving with Google')
    await saveSheet(page).getByRole('button', { name: 'Continue with Google' }).click()
    await page.waitForFunction(() => window.harnessPhone.opened.length === 1)
    await finishSignIn(page)
    await opens(page, 'a saved account')
  })
}

/** A file still waiting when a session ends was for whoever was in: nobody after them hears of it. */
async function sessionEnds() {
  const gone = async (page, where) => {
    await page.locator('.auth-choices').waitFor({ timeout: 15_000 })
    await later(900)
    assert.equal(await page.locator('.auth-shared-file').innerText(), '', `${where}: the next person is told of it`)
    assert.deepEqual(await sharedCopies(page), [], where)
  }
  const nothingOpens = async (page, where) => {
    await later(1500)
    assert.equal(await importSheet(page).count(), 0, `${where}: the file opened for the next person`)
  }

  // Signing out.
  await withApp({ account: 'pro', phone: 'ios', emailAccount: 'pro' }, async (page) => {
    await holdOpen(page)
    await waits(page, 'before signing out')
    await signOut(page)
    await gone(page, 'signed out')
    await letGo(page)
    await signIn(page)
    await nothingOpens(page, 'after signing out')
  })

  // A guest the server ends, with a wine half typed.
  let dead = false
  await withApp({ account: 'guest', phone: 'ios', emailAccount: 'pro', routes: renewing(() => (dead ? DEAD : undefined)) }, async (page) => {
    await reopenLater(page)
    await typeWine(page, 'Half typed')
    await waits(page, 'before the session ends')
    dead = true
    await page.context().setOffline(false)
    await page.waitForFunction(() => !Object.keys(localStorage).some((name) => name.endsWith('-auth-token')), undefined, { timeout: 60_000 })
    await later(1500)
    await page.locator('.wine-form-backdrop').getByRole('button', { name: /^(Close|Cancel)$/ }).first().click()
    await tap(page, 'Discard')
    await gone(page, 'a guest ended by the server')
    await signIn(page)
    await offerOf(page).or(page.locator('.import-sheet')).first().waitFor({ timeout: 2000 }).catch(() => {})
    if (await offerOf(page).count()) await offerOf(page).getByRole('button', { name: 'Not now' }).click()
    await nothingOpens(page, 'after a guest ended')
  })
}

async function tooOld() {
  const server = versionFile()
  server.allow()
  await withApp({ account: 'pro', phone: 'ios', routes: server.routes }, async (page) => {
    server.block()
    await comeBack(page)
    await gate(page).waitFor()
    await shareFile(page, file(3))
    await later(1200)
    assert.deepEqual([await importSheet(page).count(), await page.locator('.toast').count()], [0, 0], 'behind "Time to update"')
    server.allow()
    await comeBack(page)
    await gate(page).waitFor({ state: 'detached' })
    await opens(page, 'Time to update')
  })
}

async function onTheImport() {
  await withImport({ server: { cellar: 15 } }, async (page, server) => {
    // The first step: it loads there.
    await tab(page, 4)
    await page.getByRole('button', { name: /^Import your wines/ }).click()
    await shareFile(page, file(4))
    await importTitle(page, spreadsheet(4))
    assert.equal(await question(page).count(), 0)

    // At the preview it asks. Keeping this one drops the other for good.
    await shareFile(page, file(6))
    await question(page).getByText("The one you're looking at hasn't been imported.").waitFor()
    await question(page).getByRole('button', { name: 'Keep this one' }).click()
    await later(900)
    await importTitle(page, spreadsheet(4))
    assert.equal(await question(page).count(), 0)

    // A newer one replaces the one being asked about.
    await shareFile(page, file(6))
    await question(page).waitFor()
    await shareFile(page, file(7))
    await later(300)
    await question(page).getByRole('button', { name: 'Use new file' }).click()
    await importTitle(page, spreadsheet(7))

    // One that can't be opened doesn't take this one away.
    await shareFile(page, { name: 'gone.csv' }, { gone: true })
    await said(page, "We couldn't open that file. Share it again, or pick it with Choose file.")
    await importTitle(page, spreadsheet(7))

    // Under the Pro sheet it waits, then asks; the held wines of the old file go.
    await goProFromImport(page)
    await shareFile(page, file(3))
    await said(page, BUSY)
    await later(600)
    assert.equal(await question(page).count(), 0, 'asked under the Pro sheet')
    await closePro(page)
    await question(page).getByRole('button', { name: 'Use new file' }).click()
    await importTitle(page, spreadsheet(3))

    // While saving it waits, and it opens when the sheet is closed.
    const saving = Promise.withResolvers()
    server.before = ({ method }) => (method === 'POST' ? saving.promise : undefined)
    await importSheet(page).getByRole('button', { name: 'Import 3 wines' }).click()
    await importSheet(page).getByRole('button', { name: 'Importing…' }).waitFor()
    await shareFile(page, file(5, 'Second'))
    await said(page, BUSY)
    saving.resolve()
    await importTitle(page, 'Added 3 wines')
    await later(900)
    await importTitle(page, 'Added 3 wines')
    assert.deepEqual(server.imported(), [3, 3])
    await tap(page, 'See my cellar')
    await importTitle(page, spreadsheet(5))
  })

  // Which columns are which.
  await withApp({ account: 'pro', phone: 'ios' }, async (page) => {
    await shareFile(page, { name: 'b.csv', buffer: 'one,two\nHill Block,x\nGrand Pré,y\n' })
    await importTitle(page, 'Which columns are which?')
    await shareFile(page, file(3))
    await question(page).getByRole('button', { name: 'Use new file' }).click()
    await opens(page, 'the columns')
    // Two at once, before either opened: the last one.
    await tap(page, 'Choose a different file')
    await tap(page, 'Cancel')
    await importSheet(page).waitFor({ state: 'detached' })
    await shareFile(page, file(8))
    await shareFile(page, file(9))
    await importTitle(page, spreadsheet(9))
    // A picked file still takes the usual way.
    await tap(page, 'Choose a different file')
    await pickImport(page, importFile(2))
    await importTitle(page, spreadsheet(2))
  })
}

export const check = async () => {
  await overPlaces()
  await signedOut()
  await guestSignsIn()
  await sessionEnds()
  await tooOld()
  await onTheImport()
}
