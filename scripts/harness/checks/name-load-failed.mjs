import assert from 'node:assert/strict'
import { DOWN, PROFILES, holdReads, later, looks, openEditProfile, planServer, tab, withApp } from '../check-helpers.mjs'

export const name = 'Edit profile: a name that fails to load says so, with Try again (#643)'

const MESSAGE = "Couldn't load your name."

export const check = async () => {
  await Promise.all(looks.map(async (look) => {
    const where = Object.values(look).join(' ')
    const server = planServer('pro')
    const held = holdReads(server)
    await withApp({ account: 'pro', routes: server.routes, ...look }, async (page) => {
      let saves = 0
      page.on('request', (request) => (saves += request.method() === 'PATCH' && request.url().includes(PROFILES) ? 1 : 0))
      const card = page.getByRole('alert').filter({ hasText: MESSAGE })
      const button = card.getByRole('button')
      const field = page.getByLabel('Display name')

      // It loaded: nothing to say.
      await openEditProfile(page)
      await page.waitForFunction(() => document.querySelector('.account-profile-form input').value === 'Harper Ness')
      assert.equal(await card.count(), 0, `${where}: loaded`)

      // The first load is still running: nothing either. Then it fails.
      held.at(1, DOWN)
      await page.reload()
      await held.asked
      await openEditProfile(page)
      await later(1000)
      assert.equal(await card.count(), 0, `${where}: still loading`)
      server.down = DOWN
      await held.release()
      await card.waitFor()
      assert.equal(await card.innerText(), `${MESSAGE}\n\nTry again`, where)

      // Beside the field, on screen, and 44px to tap without taking a tap meant for its neighbours.
      const box = await button.evaluate((element) => {
        element.scrollIntoView({ block: 'center' })
        const { x, y, width, height } = element.getBoundingClientRect()
        const at = (top) => document.elementFromPoint(x + width / 2, top) === element
        let from = y + height / 2
        let to = from
        while (at(from - 0.5)) from -= 0.5
        while (at(to + 0.5)) to += 0.5
        const sides = [...document.querySelectorAll('.account-profile-form input, .account-profile-form .btn[type=submit]')].map((control) => control.getBoundingClientRect())
        return { width, tall: to - from, overlaps: sides.some((side) => from < side.bottom && to > side.top), wide: document.documentElement.scrollWidth > innerWidth }
      })
      assert.ok(box.width >= 44 && box.tall >= 43.5 && !box.overlaps && !box.wide, `${where}: ${JSON.stringify(box)}`)

      // Nothing can be typed over a name that hasn't loaded, or saved.
      await field.focus()
      await page.keyboard.type('Typed too soon')
      await page.keyboard.press('Enter')
      assert.deepEqual([await field.inputValue(), await page.getByRole('button', { name: 'Save name' }).isDisabled(), saves], ['', true, 0], where)

      // Tried again, twice as fast as a finger can: one read, shown as working, and the message stays when it fails.
      held.at(1, DOWN)
      await button.evaluate((element) => {
        element.click()
        element.click()
      })
      await held.asked
      let more = 0
      page.on('request', (request) => (more += request.method() === 'GET' && request.url().includes(PROFILES) && request.url().includes('referral_code') ? 1 : 0))
      await later(1000)
      assert.deepEqual([await card.innerText(), await button.isDisabled()], [`${MESSAGE}\n\nTrying…`, true], where)
      await button.evaluate((element) => element.click())
      await later(300)
      assert.equal(more, 0, `${where}: a second read`)
      await held.release()
      await card.getByRole('button', { name: 'Try again' }).waitFor()
      assert.ok(await button.isEnabled(), where)

      // A failure that comes at once still shows the tap.
      await button.click()
      assert.equal(await button.innerText(), 'Trying…', where)
      await card.getByRole('button', { name: 'Try again' }).waitFor()

      // Without a connection it isn't said; back online, the name loads by itself.
      if (look.size === '430x932') {
        await page.context().setOffline(true)
        await card.waitFor({ state: 'detached' })
        server.down = undefined
        await page.context().setOffline(false)
      } else {
        server.down = undefined
        await button.click()
      }
      await page.waitForFunction(() => document.querySelector('.account-profile-form input').value === 'Harper Ness')
      assert.equal(await card.count(), 0, `${where}: loaded again`)
      await field.fill('Harper N')
      await page.getByRole('button', { name: 'Save name' }).click()
      await page.getByText('Display name saved.').waitFor()
      assert.equal(saves, 1, where)
      await tab(page, 'Cellar')
      await openEditProfile(page)
      assert.deepEqual([await field.inputValue(), await card.count()], ['Harper N', 0], where)
    })
  }))

  // A read that never gets an answer (the app's limit is 10 seconds).
  const server = planServer('pro')
  const held = holdReads(server)
  await withApp({ account: 'pro', routes: server.routes, ...looks[0] }, async (page) => {
    page.on('request', (r) => { if (/rest|auth|functions/.test(r.url())) console.log('REQ', Date.now() % 1e6, r.method(), new URL(r.url()).pathname, new URL(r.url()).search.slice(0, 50)) })
    page.on('requestfailed', (r) => { if (r.url().includes(PROFILES)) console.log('ABORT', Date.now() % 1e6) })
    const card = page.getByRole('alert').filter({ hasText: MESSAGE })
    const again = card.getByRole('button', { name: 'Try again' })
    const field = page.getByLabel('Display name')

    // A first load that is slow says nothing, however long it takes, until it fails.
    held.at(1, DOWN)
    console.log('STEP', 112, Date.now() % 1e6)
    await page.reload()
    console.log('STEP', 113, Date.now() % 1e6)
    await held.asked
    console.log('STEP', 114, Date.now() % 1e6)
    await openEditProfile(page)
    console.log('STEP', 115, Date.now() % 1e6)
    await later(12_000)
    assert.equal(await card.count(), 0, 'a slow first load')
    server.down = DOWN
    console.log('STEP', 118, Date.now() % 1e6)
    await held.release()
    console.log('STEP', 119, Date.now() % 1e6)
    await again.waitFor()
    server.down = undefined

    // A Try again that gets no answer gives the button back, and the next tap is a fresh read.
    const abandoned = []
    for (let tries = 0; tries < 2; tries++) {
      held.at(1)
      console.log('STEP', 126, Date.now() % 1e6)
      await again.click()
      console.log('STEP', 127, Date.now() % 1e6)
      await held.asked
      assert.equal(await card.getByRole('button').innerText(), 'Trying…')
      assert.ok(await card.getByRole('button').isDisabled())
      abandoned.push(held.release)
      console.log('STEP', 131, Date.now() % 1e6)
      await again.waitFor({ timeout: 15_000 })
      assert.ok(await again.isEnabled())
    }
    const [answerFirst, answerSecond] = abandoned

    console.log('STEP', 136, Date.now() % 1e6)
    await again.click()
    console.log('STEP', 137, Date.now() % 1e6)
    await page.waitForFunction(() => document.querySelector('.account-profile-form input').value === 'Harper Ness')
    assert.equal(await card.count(), 0, 'loaded by a third read')

    // The abandoned reads answer late, with the name as it was: neither what is typed nor what is saved changes.
    console.log('STEP', 141, Date.now() % 1e6)
    await field.fill('Harper typing')
    console.log('STEP', 142, Date.now() % 1e6)
    await answerFirst()
    console.log('STEP', 143, Date.now() % 1e6)
    await later(1000)
    assert.equal(await field.inputValue(), 'Harper typing')
    console.log('STEP', 145, Date.now() % 1e6)
    await field.fill('Harper N')
    console.log('STEP', 146, Date.now() % 1e6)
    await page.getByRole('button', { name: 'Save name' }).click()
    console.log('STEP', 147, Date.now() % 1e6)
    await page.getByText('Display name saved.').waitFor()
    console.log('STEP', 148, Date.now() % 1e6)
    await answerSecond()
    console.log('STEP', 149, Date.now() % 1e6)
    await later(1000)
    assert.deepEqual([await field.inputValue(), await card.count()], ['Harper N', 0])
  })

  console.log('STEP', 153, Date.now() % 1e6)
  await slowFollowUp()
}

const slowFollowUp = async () => {
  // A Try again whose first read answers: the name was read, so a held follow-up is no failure.
  const server = planServer('free')
  const held = holdReads(server)
  await withApp({ account: 'free', routes: server.routes, ...looks[0] }, async (page) => {
    const card = page.getByRole('alert').filter({ hasText: MESSAGE })
    server.down = DOWN
    console.log('STEP', 163, Date.now() % 1e6)
    await page.reload()
    console.log('STEP', 164, Date.now() % 1e6)
    await openEditProfile(page)
    console.log('STEP', 165, Date.now() % 1e6)
    await card.waitFor()
    server.down = undefined
    held.at(2)
    console.log('STEP', 168, Date.now() % 1e6)
    await card.getByRole('button', { name: 'Try again' }).click()
    console.log('STEP', 169, Date.now() % 1e6)
    await held.asked
    console.log('STEP', 170, Date.now() % 1e6)
    await later(12_000)
    assert.equal(await card.count(), 0, 'first read answered, follow-up held')
    console.log('STEP', 172, Date.now() % 1e6)
    await held.release()
    console.log('STEP', 173, Date.now() % 1e6)
    await page.waitForFunction(() => document.querySelector('.account-profile-form input').value !== '')
  })
}
