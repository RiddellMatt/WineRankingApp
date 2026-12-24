import assert from 'node:assert/strict'
import { APPLE, EMAIL_FORMS, GOOGLE, authState, cancelSignIn, fillEmail, savedUser, startSignIn, text, withApp } from '../check-helpers.mjs'

export const name = 'welcome screen: closing the browser makes it ready again, with no red message, and what was typed stays (#458)'

export const check = async () => {
  await Promise.all(['ios', 'android'].flatMap((phone) => [GOOGLE, APPLE].flatMap((button) => ['choices', ...EMAIL_FORMS.slice(0, 2)].map((step) => withApp({ account: 'signed-out', phone }, async (page) => {
    if (step !== 'choices') await fillEmail(page, step)
    const before = await authState(page)
    for (let i = 0; i < 2; i++) {
      await startSignIn(page, button)
      await cancelSignIn(page, before)
    }
    assert.doesNotMatch(await text(page), /cancelled/i)
    assert.equal(await savedUser(page), null)
  })))))
}
