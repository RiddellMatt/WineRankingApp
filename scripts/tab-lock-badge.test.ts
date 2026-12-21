import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

// #326: on the HTML tab bar (Android, and the website) the Stats lock must sit
// on the icon's corner. It used to be placed against the whole tab button,
// whose corner is far from the icon on the wide dock tabs.

const app = readFileSync('src/App.tsx', 'utf8')
const css = readFileSync('src/index.css', 'utf8')

function rule(selector: string): string {
  const start = css.indexOf(`\n${selector} {`)
  assert.ok(start >= 0, `missing CSS rule ${selector}`)
  return css.slice(start, css.indexOf('}', start))
}

test('the Stats lock is inside the icon anchor, next to the chart icon', () => {
  const anchor = app.match(/<span className="tab-icon-anchor">([\s\S]*?)<\/span>\s*<span className="tab-dock-label">Stats<\/span>/)
  assert.ok(anchor, 'Stats tab should wrap its icon in .tab-icon-anchor, before the label')
  assert.match(anchor[1], /<IconBarChart className="tab-icon-svg"/)
  assert.match(anchor[1], /className="tab-lock-badge"/)
  assert.equal(app.match(/className="tab-lock-badge"/g)?.length, 1, 'only one lock badge')
})

test('the anchor is the positioning box and the badge overhangs its top-right corner', () => {
  assert.match(rule('.tab-icon-anchor'), /position: relative;/)
  const badge = rule('.tab-lock-badge')
  assert.match(badge, /position: absolute;/)
  assert.match(badge, /top: -[\d.]+rem;/)
  assert.match(badge, /right: -[\d.]+rem;/)
})

test('iOS keeps its native tab bar: the HTML bar is not rendered there', () => {
  assert.match(app, /\{!isNativeIosTabBar\(\) && \(\s*<nav className="tabs tabs-dock"/)
})
