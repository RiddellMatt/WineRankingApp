import assert from 'node:assert/strict'
import { SIGN_UP, TOKEN, fillEmail, later, tap, withApp } from '../check-helpers.mjs'

export const name = 'the email forms say what happened above the keyboard, and that they are working until then (#890)'

const KEYBOARD_PX = 260
const LOST = "Couldn't reach Decanti. Check your connection and try again."
const RECOVER = 'POST /auth/v1/recover'

/** A keyboard over the bottom of the page while a field has the focus, 250 ms after it. Only the visual viewport tells, as in a browser on a phone. */
const pretendKeyboard = (page) => page.evaluate((px) => {
  const view = window.visualViewport
  let up = false
  Object.defineProperty(view, 'height', { get: () => innerHeight - (up ? px : 0) })
  const settle = () => setTimeout(() => {
    const typing = document.activeElement.matches('input')
    if (typing === up) return
    up = typing
    view.dispatchEvent(new Event('resize'))
  }, 250)
  for (const event of ['focusin', 'focusout']) document.addEventListener(event, settle)
}, KEYBOARD_PX)

/** Throws unless all of it is on the screen and above the keyboard. */
async function inView(page, selector, what) {
  await later(600)
  const { top, bottom, keyboard } = await page.locator(selector).evaluate((el) => {
    const box = el.getBoundingClientRect()
    return { top: box.top, bottom: box.bottom, keyboard: visualViewport.height }
  })
  assert.ok(top >= 0 && bottom <= keyboard, `${what}: at ${top.toFixed(0)} to ${bottom.toFixed(0)}, with the keyboard at ${keyboard}`)
  return keyboard
}

const FORMS = { 'Sign in': TOKEN, 'Create account': SIGN_UP, 'Send code': RECOVER }
const lost = () => later(1500).then(() => null)
const wrong = () => ({ status: 400, body: { code: 'invalid_credentials', message: 'Invalid login credentials' } })
const waiting = () => ({ status: 200, body: { id: '33333333-3333-4333-8333-333333333333', aud: 'authenticated', email: 'second@example.com', identities: [{ id: '1', provider: 'email' }] } })

/** Where the form is: the top of its Email field, which going again must not move. */
const emailTop = (page) => page.locator('.auth-form [name="email"]').evaluate((field) => Math.round(field.getBoundingClientRect().top))
const slowWrong = () => later(1500).then(wrong)

const CASES = [
  ...Object.keys(FORMS).flatMap((form) => ['go', 'put away first', 'tap'].map((way) => ({ form, way, answer: lost, says: LOST }))),
  { form: 'Sign in', way: 'go', answer: wrong, says: /password/i },
  { form: 'Create account', way: 'go', answer: waiting, says: /^We sent a confirmation link/, status: true },
  // Sent a second time, with the first answer still on the screen.
  ...['go', 'tap'].map((way) => ({ form: 'Sign in', way, answer: slowWrong, says: /password/i, again: true })),
  ...Object.keys(FORMS).map((form) => ({ form, way: 'go', answer: lost, says: LOST, again: true })),
]

export const check = async () => {
  const cases = ['375x667', '430x932'].flatMap((size) => [100, 150].flatMap((textScale) => CASES.map((one) => ({ size, textScale, ...one }))))
  const failed = []
  const run = async ({ size, textScale, form, way, answer, says, status, again }) => {
    const what = `${form}, ${way}${again ? ' twice' : ''}, ${answer.name}, ${size} at ${textScale}%`
    await withApp({ account: 'signed-out', size, textScale, routes: { [FORMS[form]]: answer } }, async (page) => {
      await pretendKeyboard(page)
      await fillEmail(page, form)
      const last = page.locator(form === 'Send code' ? '[name="email"]' : '[name="password"]')
      await later(700)
      if (way === 'put away first') {
        await last.evaluate((field) => field.blur())
        await later(700)
        await last.tap()
        await later(700)
      }
      if (way === 'tap') await tap(page, form)
      else await last.press('Enter')
      if (answer === lost) {
        await inView(page, '.auth-submit', `${what}: the button`).catch((error) => failed.push(error.message.split('\n')[0]))
        assert.equal(await page.locator('.auth-submit').innerText(), 'Please wait…', what)
      }
      const message = status ? '.auth-form > .auth-info' : '.auth-form > .form-error'
      await page.locator(message).waitFor()
      const text = await page.locator(message).innerText()
      assert.ok(typeof says === 'string' ? text === says : says.test(text), `${what}: it says "${text}"`)
      const keyboard = await inView(page, message, `${what}: the message`)
      if (way !== 'tap') assert.equal(keyboard, Number(size.split('x')[1]) - KEYBOARD_PX, `${what}: the keyboard is still up`)
      if (!again) return
      const left = await emailTop(page)
      if (way === 'tap') await tap(page, form)
      else await last.press('Enter')
      await inView(page, '.auth-submit', `${what}: the button, the second time`)
      assert.equal(await page.locator('.auth-submit').innerText(), 'Please wait…', what)
      assert.equal(await emailTop(page), left, `${what}: waiting again, Email stays where it was`)
      await page.locator(message).waitFor()
      await inView(page, message, `${what}: the message, the second time`)
      assert.equal(await emailTop(page), left, `${what}: Email is where the first answer left it`)
    }).catch((error) => failed.push(error.message.split('\n')[0]))
  }
  for (let i = 0; i < cases.length; i += 8) await Promise.all(cases.slice(i, i + 8).map(run))
  assert.deepEqual(failed, [])
}
