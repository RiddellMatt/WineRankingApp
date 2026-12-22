import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

// White sets --wordmark-gradient to none, so text painted only by that gradient vanishes (#415).
const css = readFileSync(new URL('../src/index.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, selector, body]) => ({ selector: selector.trim(), body }))

function token(theme: string, name: string): string {
  const block = rules.find((r) => r.selector.split(/,\s*/).includes(`[data-theme='${theme}']`) && r.body.includes('--surface:'))
  const value = block?.body.match(new RegExp(`${name}:\\s*([^;]+);`))?.[1]
  assert.ok(value, `${name} not found in ${theme}`)
  return value.trim()
}

function luminance(hex: string): number {
  assert.match(hex, /^#[0-9a-f]{6}$/i)
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = Number.parseInt(hex.slice(i, i + 2), 16) / 255
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

for (const theme of ['classic', 'light']) {
  test(`the "Your new #1" headline reaches 4.5:1 on its sheet in ${theme} (#415)`, () => {
    const body = rules.filter((r) => r.selector === '.rank-reveal-title.is-top').map((r) => r.body).join('')
    const name = body.match(/(?:^|[;\s])color:\s*var\((--[\w-]+)\)/)?.[1]
    assert.ok(name, 'the headline needs a solid colour token, not transparent text')
    assert.doesNotMatch(body, /text-fill-color|background-clip/)
    const [a, b] = [luminance(token(theme, name)), luminance(token(theme, '--surface'))]
    const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
    assert.ok(ratio >= 4.5, `${ratio.toFixed(2)}:1`)
  })
}

test('any text painted by a background is drawn solid in White (#415)', () => {
  for (const { selector } of rules.filter((r) => /[^-]background-clip:\s*text/.test(r.body))) {
    const light = rules.find((r) => r.selector === `[data-theme='light'] ${selector}`)
    assert.match(light?.body ?? '', /-webkit-text-fill-color:\s*currentColor/, `${selector} is invisible in White`)
  }
})
