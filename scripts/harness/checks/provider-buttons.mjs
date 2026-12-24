import assert from 'node:assert/strict'
import { withApp } from '../check-helpers.mjs'

export const name = "provider buttons: the email button's height, centred, and Apple's logo as tall as its button (#482)"

export const check = async () => {
  for (const account of ['signed-out', 'guest']) {
    await withApp({ account }, async (page) => {
      if (account === 'guest') {
        await page.locator('.tabs-dock button').last().click()
        await page.getByRole('button', { name: /^Save your account/ }).first().click()
        await page.locator('.auth-save').waitFor()
      }
      for (const size of [{ width: 375, height: 667 }, { width: 430, height: 932 }]) for (const textScale of [87.5, 100, 130, 150]) {
        await page.setViewportSize(size)
        const [apple, google, email] = await page.evaluate((px) => {
          document.documentElement.style.fontSize = `${px}px`
          return [...document.querySelectorAll('.btn.oauth')].map((button) => {
            const box = button.getBoundingClientRect()
            const logo = button.querySelector('.oauth-logo')?.getBoundingClientRect()
            const words = document.createRange()
            words.selectNodeContents(button.querySelector('.oauth-title') ?? button)
            const right = box.right - Math.max(...[...words.getClientRects()].map((line) => line.right))
            return { height: box.height, width: box.width, right, logo: logo && { left: logo.left - box.left, height: logo.height } }
          })
        }, 16 * textScale / 100)
        const at = `${account} ${size.width}px ${textScale}%`
        for (const button of apple.logo ? [apple, google] : [google]) {
          assert.ok(Math.abs(button.height - email.height) < 0.2, `${at}: ${button.height}px against ${email.height}px`)
          assert.ok(button.right >= button.width * 0.08, `${at}: ${button.right}px after the title`)
        }
        assert.ok(Math.abs(google.logo.left - google.right) < 1, `${at}: Google is off centre`)
        if (!apple.logo) continue // Not fetched here: the build has already said so.
        assert.ok(Math.abs(apple.logo.height - apple.height) < 0.2, `${at}: the logo is ${apple.logo.height}px in ${apple.height}px`)
        // Apple's file has 7.75 of its 44 units empty before the logo.
        assert.ok(Math.abs(apple.logo.left + (apple.height * 7.75) / 44 - apple.right) < 1, `${at}: Apple is off centre`)
      }
    })
  }
}
