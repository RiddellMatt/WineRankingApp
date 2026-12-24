import assert from 'node:assert/strict'
import { SETTINGS, TAKEN, WAYS_IN, later, tap, withApp } from '../check-helpers.mjs'

export const name = 'save sheet: a login that already has an account turns its own button into "Sign in with …" (#482)'

export const check = async () => {
  // A browser can't finish Apple or Google, so the app's own "sign-in failed" event stands in for the answer.
  const refuse = (page) => page.evaluate((detail) => window.dispatchEvent(new CustomEvent('decanti:oauth-error', { detail })), TAKEN)
  const titles = (page) => page.locator('.auth-oauth button').allInnerTexts()
  const box = (page) => page.locator('.auth-oauth button').evaluateAll((buttons) => buttons.map((b) => [b.getBoundingClientRect().top, b.offsetHeight]))
  const rect = (locator) => locator.evaluate((element) => element.getBoundingClientRect().toJSON())
  const message = (page) => page.locator('.auth-taken p').innerText()
  /** The sheet's messages that can be seen. */
  const shown = (page) => page.locator('.auth-save :is(.auth-info, .form-error)').filter({ visible: true }).allInnerTexts()
  /** Notes each message put into a live region that was already on the page, and each region added or taken away. */
  const watchAnnouncements = (page) => page.evaluate(() => {
    window.heard = []
    window.hearing?.disconnect()
    window.hearing = new MutationObserver((changes) => {
      for (const { target, addedNodes, removedNodes } of changes) {
        for (const node of [...addedNodes, ...removedNodes]) if (node.matches?.('.auth-taken')) window.heard.push('region moved')
        for (const node of addedNodes) if (target.matches('.auth-taken[role="status"]') && node.isConnected) window.heard.push(node.innerText)
      }
    })
    window.hearing.observe(document.querySelector('.auth-oauth'), { childList: true, subtree: true })
  })
  /** A screen reader hears the explanation once, and each "Sign in with …" button is described by it. */
  const assertAnnounced = async (page, tapped) => {
    assert.deepEqual(await page.evaluate(() => window.heard), [TAKEN], `${tapped}: announced`)
    const described = await page.locator('.auth-oauth button').evaluateAll((buttons) => buttons.map((button) => [button.innerText.startsWith('Sign in'), document.getElementById(button.getAttribute('aria-describedby'))?.innerText]))
    for (const [signsIn, words] of described) assert.equal(words, signsIn ? TAKEN : undefined, `${tapped}: described by`)
  }
  const openSheet = async (page) => {
    await page.getByRole('button', { name: /^Save your account/ }).first().click()
    await page.locator('.auth-save').waitFor()
  }
  for (const [tapped, after] of [['Apple', ['Sign in with Apple', 'Continue with Google']], ['Google', ['Continue with Apple', 'Sign in with Google']]]) {
    let hold = false
    await withApp({ account: 'guest', routes: { [SETTINGS]: () => (hold ? later(1500).then(() => ({ status: 200, body: {} })) : { status: 200, body: {} }) } }, async (page) => {
      await page.locator('.tabs-dock button').last().click()
      await openSheet(page)
      assert.deepEqual(await titles(page), WAYS_IN.slice(0, 2))
      await tap(page, `Continue with ${tapped}`)
      await page.locator('.auth-oauth button:not(:disabled)').first().waitFor()
      await watchAnnouncements(page)
      await refuse(page)
      await page.getByRole('button', { name: `Sign in with ${tapped}`, exact: true }).waitFor()
      await assertAnnounced(page, tapped)
      assert.deepEqual(await titles(page), after)
      assert.equal(await message(page), TAKEN)
      assert.equal(await page.locator('.auth-save .form-error').count(), 0, 'guidance, not an error')
      assert.equal(await page.locator('.auth-commit button', { hasText: 'instead' }).count(), 0)

      // It signs in rather than linking, after keeping the guest's wines to bring along; the message stays, and nothing moves.
      const carried = () => page.evaluate(() => Object.keys(localStorage).filter((key) => /carry/i.test(key)).length)
      assert.equal(await carried(), 0)
      const before = await box(page)
      hold = true
      await tap(page, `Sign in with ${tapped}`)
      await page.getByRole('button', { name: 'Connecting…' }).waitFor()
      assert.deepEqual(await box(page), before)
      assert.equal(await page.locator('.auth-commit button:not(:disabled)').count(), 0)
      assert.equal(await message(page), TAKEN)
      assert.equal(await carried(), 1)
      hold = false
      await page.locator('.auth-oauth button:not(:disabled)').first().waitFor()

      // A tap without signal says so in the message's place, and the explanation is back with the signal.
      await page.context().setOffline(true)
      await tap(page, `Sign in with ${tapped}`)
      await page.locator('.auth-taken p', { hasText: 'connection' }).waitFor()
      assert.equal((await shown(page)).length, 1, 'one message')
      await page.context().setOffline(false)
      await page.locator('.auth-taken p', { hasText: 'connection' }).waitFor({ state: 'detached', timeout: 20000 })
      assert.deepEqual(await titles(page), after)
      assert.equal(await message(page), TAKEN)
      assert.equal((await shown(page)).length, 1, 'one message')

      await tap(page, 'Not now')
      await page.locator('.auth-save').waitFor({ state: 'detached' })
      await openSheet(page)
      assert.deepEqual(await titles(page), WAYS_IN.slice(0, 2))
      assert.equal(await page.locator('.auth-taken p').count(), 0)
    })
  }

  // The tapped button stays under the finger, with the message against it and readable.
  for (const size of ['375x667', '430x932']) {
    for (const textScale of [87.5, 100, 150]) {
      await withApp({ account: 'guest', size, textScale }, async (page) => {
        await page.locator('.tabs-dock button').last().click()
        for (const [name, email] of [['Apple', false], ['Apple', true], ['Google', false], ['Google', true]]) {
          const at = `${size} ${textScale}% ${name}${email ? ', email open' : ''}`
          const provider = page.locator(`.auth-oauth .${name.toLowerCase()}`)
          // A first tap tells the app which provider it was. Reopening drops the browser's own "use the app" error.
          await openSheet(page)
          await provider.click()
          await page.locator('.auth-oauth button:not(:disabled)').first().waitFor()
          await tap(page, 'Not now')
          await page.locator('.auth-save').waitFor({ state: 'detached' })
          await openSheet(page)
          await page.waitForTimeout(350) // The sheet's slide up.
          if (email) await tap(page, 'Continue with email')
          await provider.scrollIntoViewIfNeeded()
          const was = await rect(provider)
          await refuse(page)
          await page.locator('.auth-taken p').waitFor()
          const stays = async (when) => {
            const now = await rect(provider)
            assert.ok(Math.abs(now.top - was.top) <= 1 && Math.abs(now.height - was.height) <= 1, `${at}, ${when}: moved from ${was.top}/${was.height} to ${now.top}/${now.height}`)
            const note = await rect(page.locator('.auth-taken p'))
            const gap = note.top > now.top ? note.top - now.bottom : now.top - note.bottom
            assert.ok(gap >= 0 && gap <= 16, `${at}, ${when}: ${gap}px between the message and its button`)
            const pinned = await rect(page.locator('.auth-save-pinned'))
            assert.ok(note.top >= pinned.bottom - 1 && note.bottom <= Number(size.split('x')[1]), `${at}, ${when}: the message is cut off`)
            assert.ok((await rect(page.locator('.auth-save-pinned button'))).top >= 0, `${at}, ${when}: Close is off screen`)
            assert.equal((await shown(page)).length, 1, `${at}, ${when}: one message`)
          }
          await stays('refused')
          await page.context().setOffline(true)
          await provider.click()
          await page.locator('.auth-taken p', { hasText: 'connection' }).waitFor()
          await stays('offline')
          await page.context().setOffline(false)

          // Scrolled to the end, "Not now" is in reach and the title hasn't gone.
          const notNow = page.getByRole('button', { name: 'Not now' })
          await page.locator('.auth-save .auth-card').evaluate((card) => { card.scrollTop = card.scrollHeight })
          const title = await rect(page.locator('#auth-save-title'))
          const sheet = await rect(page.locator('.auth-save .auth-card'))
          assert.ok(title.top >= sheet.top && title.bottom <= sheet.bottom, `${at}: the title scrolled away`)
          if (!email) await notNow.click({ trial: true })
          await tap(page, 'Not now')
          await page.locator('.auth-save').waitFor({ state: 'detached' })
        }
      })
    }
  }

  // The second login refused too, in either order: announced again, with the one message between the two.
  for (const order of [['Apple', 'Google'], ['Google', 'Apple']]) {
    await withApp({ account: 'guest' }, async (page) => {
      await page.locator('.tabs-dock button').last().click()
      await openSheet(page)
      for (const name of order) {
        await tap(page, `Continue with ${name}`)
        await page.locator('.auth-oauth button:not(:disabled)').first().waitFor()
        // Not measured before this: the browser's own error sits under the buttons, where a phone has none.
        await watchAnnouncements(page)
        await refuse(page)
        await page.getByRole('button', { name: `Sign in with ${name}` }).waitFor()
        await assertAnnounced(page, order.join(', then '))
      }
      assert.equal((await shown(page)).length, 1)
      const [apple, note, google] = await Promise.all(['.auth-oauth .apple', '.auth-taken p', '.auth-oauth .google'].map((selector) => rect(page.locator(selector))))
      assert.ok(note.top > apple.bottom && note.bottom < google.top)
    })
  }
}
