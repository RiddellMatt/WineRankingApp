import assert from 'node:assert/strict'
import { GOOGLE, NEEDS_CONNECTION, PROFILES, holdReads, later, looks, openEditProfile, openSaveSheet, planServer, skipAhead, startSignIn, tab, withApp } from '../check-helpers.mjs'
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

async function fits(page, where) {
  const box = await card(page).evaluate((element) => ({
    words: element.innerText.split('\n').filter(Boolean),
    spills: [element, ...element.querySelectorAll('*')].some((part) => part.scrollWidth > part.clientWidth + 1 || part.getBoundingClientRect().right > innerWidth),
    small: [...element.querySelectorAll('button')].some((button) => button.getBoundingClientRect().height < 44),
  }))
  assert.deepEqual(box, { words: ['Choose the name friends see', 'Choose name', 'Not now'], spills: false, small: false }, where)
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
    await withApp({ account: 'free', routes: called(blank).routes }, async (page) => {
      await openProfile(page)
      await card(page).waitFor()
      const shown = blank || 'Wine lover'
      assert.equal(await page.locator('.profile-panel-name').innerText(), shown)
      assert.equal(await page.locator('.header-profile .avatar').getAttribute('title'), shown)
      const field = await openEditProfile(page)
      assert.equal(await page.locator('.account-hero-name').innerText(), shown)
      assert.equal(await field.inputValue(), blank)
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
  await withApp({ account: 'free', tabBar: 'ios' }, (page) => none(page, 'a real name'))
  await withApp({ account: 'guest', tabBar: 'ios', routes: called('Wine lover', 'guest').routes }, (page) => none(page, 'guest'))
  await withApp({ account: 'free', tabBar: 'ios', offline: true, routes: called('Wine lover').routes }, (page) => none(page, 'offline start'))
  const down = called('Wine lover')
  down.down = { status: 500, body: { message: 'down' } }
  await withApp({ account: 'free', tabBar: 'ios', routes: down.routes }, (page) => none(page, 'unread'))

  // Choose name: Edit profile, a refused save and an offline one keep the card, a good one ends it.
  const server = called('Wine lover')
  let refuse = false
  const route = server.routes[PROFILES]
  const routes = { ...server.routes, [PROFILES]: (request) => (refuse && request.method === 'PATCH' ? { status: 500, body: { message: 'Could not save.' } } : route(request)) }
  await withApp({ account: 'free', tabBar: 'ios', routes }, async (page) => {
    await tab(page, 'Social')
    await page.getByRole('button', { name: 'Choose name' }).click()
    const field = page.getByLabel('Display name')
    await field.waitFor()
    assert.equal(await page.locator('.header-page-title').innerText(), 'Edit profile')
    await assertClearOfTabBar(field)
    await shot(page, 'edit profile')
    const save = page.getByRole('button', { name: 'Save name' })

    refuse = true
    await field.fill('Ada Vale')
    await save.click()
    await page.locator('.account-flash .form-error').waitFor()
    await openAgain(page)
    refuse = false

    await page.getByRole('button', { name: 'Choose name' }).click()
    await field.fill('Ada Vale')
    await page.context().setOffline(true)
    await save.click()
    await page.getByText(NEEDS_CONNECTION).first().waitFor()
    await page.context().setOffline(false)
    await openAgain(page)

    await page.getByRole('button', { name: 'Choose name' }).click()
    await field.fill('Ada Vale')
    await save.click()
    await page.getByText('Display name saved.').waitFor()
    await tab(page, 'Social')
    await none(page, 'saved')
    await openProfile(page)
    assert.equal(await page.locator('.profile-panel-name').innerText(), 'Ada Vale')
  })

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
    await openEditProfile(page)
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

/** Edit profile has Back where the avatar was, so by the tab bar. */
async function openAgain(page) {
  await tab(page, 'Social')
  await card(page).waitFor()
}
