import assert from 'node:assert/strict'
import { DEAD, GOOGLE, NEEDS_CONNECTION, PROFILES, TOKEN, fillEmail, holdReads, later, looks, openSaveSheet, planServer, renewing, skipAhead, startSignIn, submit, tab, withApp } from '../check-helpers.mjs'
import { SECOND_USER_ID, createBackend } from '../backend.mjs'
import { assertClearOfTabBar, finishSignIn } from '../index.mjs'

export const name = 'name card: asks on Profile and Friends while nobody chose the name, saves without a relaunch, stays after a failed save, waits 7 days after "Not now" (#610)'

const DAY = 86_400_000
const card = (page) => page.locator('.name-prompt')
const openProfile = (page) => page.getByRole('button', { name: 'Profile', exact: true }).click()

/** An account called `displayName`. */
function called(displayName, account = 'free') {
  const server = planServer(account)
  server.set({ display_name: displayName })
  return server
}

/** `openEditProfile`, with the tab bar drawn over the page's own tabs. */
async function editFromMore(page) {
  await tab(page, 'More')
  await page.getByRole('button', { name: /Edit profile|Account/ }).first().click()
  return page.getByLabel('Display name')
}

async function fits(page, where, line = 'Friends see “Wine lover” right now.') {
  const box = await card(page).evaluate((element) => ({
    words: element.innerText.split('\n').filter(Boolean),
    spills: [element, ...element.querySelectorAll('*')].some((part) => part.scrollWidth > part.clientWidth + 1 || part.getBoundingClientRect().right > innerWidth),
    small: [...element.querySelectorAll('button')].some((button) => button.getBoundingClientRect().height < 44),
  }))
  assert.deepEqual(box, { words: ['Choose the name friends see', line, 'Choose name', 'Not now'], spills: false, small: false }, where)
  for (const label of ['Choose name', 'Not now']) await assertClearOfTabBar(page.getByRole('button', { name: label }))
}

const shot = async (page, file) => {
  if (process.env.HARNESS_SHOTS) await page.screenshot({ path: `${process.env.HARNESS_SHOTS}/${file.replaceAll(' ', '-')}.png` })
}

export const check = async () => {
  // Fits everywhere, on both tabs, large text included.
  for (const look of looks.flatMap((one) => [one, { ...one, textScale: 150 }])) {
    const where = Object.values(look).join(' ')
    await withApp({ ...look, account: 'free', tabBar: 'ios', routes: called('Wine lover').routes }, async (page) => {
      await later(500)
      assert.equal(await page.locator('.header-page-title').innerText(), 'Cellar', `${where}: nobody is moved`)
      assert.equal(await card(page).count(), 0, `${where}: not on the cellar`)
      await openProfile(page)
      await card(page).waitFor()
      await fits(page, `profile ${where}`)
      await shot(page, `profile ${where}`)
      await tab(page, 'Social')
      await card(page).waitFor()
      await fits(page, `friends ${where}`)
      await shot(page, `friends ${where}`)
      await page.getByRole('button', { name: /^Friends/ }).first().click()
      assert.equal(await card(page).count(), 1, where)
    })
  }

  // Each name nobody chose; the person's own screens call a blank one Wine lover.
  for (const blank of ['', 'harness']) {
    await withApp({ account: 'free', tabBar: 'ios', routes: called(blank).routes }, async (page) => {
      await openProfile(page)
      await card(page).waitFor()
      const shown = blank || 'Wine lover'
      assert.equal(await page.locator('.profile-panel-name').innerText(), shown)
      assert.equal(await page.locator('.header-profile .avatar').getAttribute('title'), shown)
      await fits(page, shown, blank ? `Friends see “${blank}” right now.` : 'Friends see no name for you right now.')
      // Through More the field is as it was: only the card starts it empty.
      const field = await editFromMore(page)
      assert.equal(await page.locator('.account-hero-name').innerText(), shown)
      assert.equal(await field.inputValue(), blank)
      assert.equal(await field.evaluate((input) => input === document.activeElement), false)
      assert.equal(await page.locator('.nav-back').innerText(), 'More')
    })
  }

  // Nobody else: a real name, a guest, a profile that can't be read, and offline.
  const none = async (page, where) => {
    for (const go of [() => openProfile(page), () => tab(page, 'Social')]) {
      await go()
      await later(400)
      assert.equal(await card(page).count(), 0, where)
    }
  }
  await withApp({ account: 'free', tabBar: 'ios' }, async (page) => {
    await none(page, 'a real name')
    const field = await editFromMore(page)
    assert.equal(await field.inputValue(), 'Harper Ness')
    assert.equal(await field.evaluate((input) => input === document.activeElement), false)
    assert.equal(await page.locator('.nav-back').innerText(), 'More')
  })
  await withApp({ account: 'guest', tabBar: 'ios', routes: called('Wine lover', 'guest').routes }, (page) => none(page, 'guest'))
  // Unread, someone whose sign-in carries no name isn't called Wine lover in the header.
  const unnamed = async (page, where) => {
    assert.equal(await page.locator('.header-profile .avatar').getAttribute('title'), 'You', where)
    await none(page, where)
  }
  await withApp({ account: 'free', tabBar: 'ios', offline: true }, (page) => unnamed(page, 'offline start'))
  const down = called('Wine lover')
  down.down = { status: 500, body: { message: 'down' } }
  await withApp({ account: 'free', tabBar: 'ios', routes: down.routes }, (page) => unnamed(page, 'unread'))

  // Choose name: an empty field, ready to type. A refused save and an offline one keep the card, a good
  // one ends it, and Back returns to the tab the card was on.
  for (const from of ['Social', 'Profile']) {
    const server = called('Wine lover')
    let refuse = false
    const route = server.routes[PROFILES]
    const routes = { ...server.routes, [PROFILES]: (request) => (refuse && request.method === 'PATCH' ? { status: 500, body: { message: 'Could not save.' } } : route(request)) }
    await withApp({ account: 'free', tabBar: 'ios', routes }, async (page) => {
      const field = page.getByLabel('Display name')
      const save = page.getByRole('button', { name: 'Save name' })
      const title = () => page.locator('.header-page-title').innerText()
      const choose = async () => {
        await page.getByRole('button', { name: 'Choose name' }).click()
        await field.waitFor()
        assert.equal(await title(), 'Edit profile', from)
        assert.equal(await field.inputValue(), '', from)
        assert.equal(await field.evaluate((input) => input === document.activeElement), true, `${from}: ready to type`)
        assert.equal(await page.locator('.nav-back').innerText(), from)
      }
      const back = async () => {
        await page.locator('.nav-back').click()
        await page.locator('.header-profile').waitFor()
        await later(400)
        assert.equal(await title(), from)
      }
      if (from === 'Social') await tab(page, 'Social')
      else await openProfile(page)
      await choose()
      await assertClearOfTabBar(field)
      await shot(page, `edit profile from ${from}`)

      refuse = true
      await page.keyboard.type('Ada Vale')
      await save.click()
      await page.locator('.account-flash .form-error').waitFor()
      assert.equal(await field.inputValue(), 'Ada Vale', 'what was typed stays')
      await back()
      await card(page).waitFor()
      refuse = false

      await choose()
      await field.fill('Ada Vale')
      await page.context().setOffline(true)
      await save.click()
      await page.getByText(NEEDS_CONNECTION).first().waitFor()
      await page.context().setOffline(false)
      await back()
      await card(page).waitFor()

      await choose()
      await field.fill('Ada Vale')
      await save.click()
      await page.getByText('Display name saved.').waitFor()
      assert.equal(await field.inputValue(), 'Ada Vale', 'the saved name shows')
      await back()
      assert.equal(await card(page).count(), 0, 'saved')
      assert.equal(await page.getByText('Display name saved.').count(), 0, `${from}: the message stays behind`)
      await none(page, 'saved')
      await openProfile(page)
      assert.equal(await page.locator('.profile-panel-name').innerText(), 'Ada Vale')
      // Edit profile reached through More afterwards is as before.
      await editFromMore(page)
      assert.equal(await field.inputValue(), 'Ada Vale')
      assert.equal(await page.locator('.nav-back').innerText(), 'More')
    })
  }

  // Left by the tab bar instead, the card's visit is over.
  await withApp({ account: 'free', tabBar: 'ios', routes: called('Wine lover').routes }, async (page) => {
    await openProfile(page)
    await page.getByRole('button', { name: 'Choose name' }).click()
    await tab(page, 'Social')
    const field = await editFromMore(page)
    assert.equal(await field.inputValue(), 'Wine lover')
    assert.equal(await page.locator('.nav-back').innerText(), 'More')
  })

  // The visit ends with the sign-in: deleting the account or a session that runs out on that page, then
  // another account, or the same one again, finds its name in the field and More behind it.
  for (const [ends, who] of [['delete', 'another'], ['runs out', 'another'], ['runs out', 'the same']]) {
    const where = `${ends}, then ${who} account`
    const server = called('Wine lover')
    const route = server.routes[PROFILES]
    let dead = false
    const routes = {
      [PROFILES]: (request) => (String(request.url).includes(SECOND_USER_ID) ? undefined : route(request)),
      'POST /functions/v1/delete-account': { ok: true },
      ...renewing(() => (dead ? DEAD : undefined)),
    }
    if (who === 'the same') {
      const { session } = createBackend({ account: 'free' })
      routes[TOKEN] = ({ url, body }) => (url.searchParams.get('grant_type') === 'password' ? { status: 200, headers: {}, body: session() } : dead && body.refresh_token.startsWith('harness-1') ? DEAD : undefined)
    }
    await withApp({ account: 'free', emailAccount: who === 'another' ? 'free' : null, tabBar: 'ios', routes }, async (page) => {
      await openProfile(page)
      await page.getByRole('button', { name: 'Choose name' }).click()
      await page.getByLabel('Display name').waitFor()
      if (ends === 'delete') {
        await page.locator('.content').getByRole('button', { name: 'Delete account' }).click()
        await page.getByLabel('Type DELETE to confirm').fill('DELETE')
        await page.locator('.account-delete-form button[type=submit]').click()
      } else {
        dead = true
        await skipAhead(page, 25 * 3_600_000)
        await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
      }
      await page.locator('.auth-choices').waitFor({ timeout: 60_000 })
      dead = false
      await fillEmail(page)
      await submit(page)
      await page.locator('.tabs-dock').waitFor({ state: 'attached', timeout: 15_000 })
      const field = page.getByLabel('Display name')
      await field.waitFor()
      await later(1500)
      assert.equal(await field.inputValue(), who === 'another' ? 'Sam Vale' : 'Wine lover', where)
      assert.equal(await page.locator('.nav-back').innerText(), 'More', where)
    })
  }

  // A save that lands after Back and a second visit leaves what is being typed, and says what was saved.
  // A field nobody has typed in shows the saved name.
  for (const [from, again] of [['Profile', 'Adele'], ['Social', ''], ['More', 'Adele']]) {
    const where = `late save, from ${from}, ${again ? 'typing' : 'untouched'}`
    const server = called('Wine lover')
    const route = server.routes[PROFILES]
    let land
    const routes = { [PROFILES]: (request) => (request.method === 'PATCH' && !land ? new Promise((resolve) => (land = () => resolve(route(request)))) : route(request)) }
    await withApp({ account: 'free', tabBar: 'ios', routes }, async (page) => {
      const field = page.getByLabel('Display name')
      const visit = async () => {
        if (from === 'More') return void (await editFromMore(page))
        await page.getByRole('button', { name: 'Choose name' }).click()
        await field.waitFor()
      }
      if (from === 'Social') await tab(page, 'Social')
      else if (from === 'Profile') await openProfile(page)
      await visit()
      await field.fill('Ada Vale')
      await page.getByRole('button', { name: 'Save name' }).click()
      await page.getByRole('button', { name: 'Saving…' }).waitFor()
      await page.locator('.nav-back').click()
      await later(600)
      await visit()
      if (again) await field.fill(again)
      land()
      await later(800)
      assert.equal(await field.inputValue(), again || 'Ada Vale', where)
      assert.equal(await page.locator('.account-hero-name').innerText(), 'Ada Vale', where)
      // Through More the page stays mounted, and its own "Saved" message gives way to the name.
      if (again) assert.equal(await page.locator('.account-flash').innerText(), 'Saved as “Ada Vale”.', where)
      await shot(page, where)
      // What they typed can still be saved.
      if (again) {
        await page.getByRole('button', { name: 'Save name' }).click()
        await page.getByText('Display name saved.').waitFor()
        assert.equal(await field.inputValue(), again, where)
      }
    })
  }

  // Not now: gone from both tabs and after a relaunch, back after 7 days.
  await withApp({ account: 'free', tabBar: 'ios', routes: called('Wine lover').routes }, async (page) => {
    await openProfile(page)
    await page.getByRole('button', { name: 'Not now' }).click()
    await none(page, 'Not now')
    await page.reload()
    await page.locator('.wine-list').waitFor()
    await none(page, 'Not now, relaunched')
    await skipAhead(page, 7 * DAY + 60_000)
    await openProfile(page)
    await card(page).waitFor()
  })

  // Saving the name as it is says it is wanted, after a relaunch too.
  await withApp({ account: 'free', routes: called('harness').routes }, async (page) => {
    await editFromMore(page)
    await page.getByRole('button', { name: 'Save name' }).click()
    await page.getByText('Display name saved.').waitFor()
    await tab(page, 'Social')
    await none(page, 'kept')
    await page.reload()
    await page.locator('.wine-list').waitFor()
    await none(page, 'kept, relaunched')
  })

  // The guide goes through Social: the card waits until it is over.
  await withApp({ account: 'free', routes: called('Wine lover').routes }, async (page) => {
    await tab(page, 'More')
    await page.getByRole('button', { name: /tour|guide/i }).first().click()
    await page.getByRole('button', { name: 'Next' }).click()
    await page.getByRole('button', { name: 'Next' }).click()
    await page.locator('#user-guide-title', { hasText: 'Social' }).waitFor()
    assert.equal(await card(page).count(), 0, 'behind the guide')
    await page.getByRole('button', { name: 'Skip' }).click()
    await card(page).waitFor()
  })

  // A guest who saves their account: the name read as a guest is out of date, so nothing is asked until the next read.
  const saved = called('Wine lover', 'guest')
  const held = holdReads(saved)
  await withApp({ account: 'guest', emailAccount: 'free', phone: 'ios', routes: saved.routes }, async (page) => {
    await later(1000)
    await openSaveSheet(page)
    held.at(1)
    await startSignIn(page, GOOGLE)
    await finishSignIn(page)
    await held.asked
    await page.getByText('Account saved. Your cellar is safe.').waitFor()
    await tab(page, 'Social')
    await page.locator('.friends-panel').waitFor()
    await none(page, 'just saved, name not read yet')
    held.release()
    await card(page).waitFor()
  })
}
