import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import test from 'node:test'

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url))
const css = read('src/index.css').toString()

test('provider buttons take no theme colours, in any state (#482)', () => {
  const rules = [...css.matchAll(/([^{}]*\.btn\.oauth\.(?:apple|google|provider)[^{}]*)\{([^}]*)\}/g)]
  assert.ok(rules.length >= 4)
  for (const [, selector, body] of rules) {
    assert.doesNotMatch(body, /(?:background|color|border)[\w-]*:[^;]*var\(/, selector.trim())
  }
})

test("Google's G is the bundle's own artwork, untouched (#482)", () => {
  // Changing the file on purpose? Take it from Google's bundle (src/assets/sign-in/README.md), then update this.
  assert.equal(createHash('sha256').update(read('src/assets/sign-in/google-g.png')).digest('hex'), '9cde0975c3c98fee7797580f71a40894d7be327de95b9db43ebff9a623a25e30')
})

test('Google Sans ships in the app with its licence, and only the Google button uses it (#482)', () => {
  assert.match(read('src/main.tsx').toString(), /@fontsource\/google-sans\/latin-500\.css/)
  assert.ok(existsSync(new URL('../public/fonts/GoogleSans-OFL.txt', import.meta.url)))
  assert.equal(css.match(/'Google Sans'/g)?.length, 1)
  assert.match(css, /\.btn\.oauth\.google:hover \{[^}]*font-family: 'Google Sans'/)
})
