import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { scrollEdgeOf } from '../src/lib/scrollEdge'

test('nothing overflows: no divider, no fade', () => {
  assert.deepEqual(scrollEdgeOf({ scrollTop: 0, clientHeight: 400, scrollHeight: 400 }), { scrolls: false, moreBelow: false })
  // Sub-pixel rounding does not count as overflow.
  assert.deepEqual(scrollEdgeOf({ scrollTop: 0, clientHeight: 400, scrollHeight: 400.8 }), { scrolls: false, moreBelow: false })
})

test('overflow at the top: the fade shows', () => {
  assert.deepEqual(scrollEdgeOf({ scrollTop: 0, clientHeight: 200, scrollHeight: 500 }), { scrolls: true, moreBelow: true })
})

test('scrolled part way: the fade still shows', () => {
  assert.deepEqual(scrollEdgeOf({ scrollTop: 150, clientHeight: 200, scrollHeight: 500 }), { scrolls: true, moreBelow: true })
})

test('scrolled to the end: the fade goes, the divider stays', () => {
  assert.deepEqual(scrollEdgeOf({ scrollTop: 300, clientHeight: 200, scrollHeight: 500 }), { scrolls: true, moreBelow: false })
  // iOS can stop a fraction of a pixel short of the end.
  assert.deepEqual(scrollEdgeOf({ scrollTop: 299.5, clientHeight: 200, scrollHeight: 500 }), { scrolls: true, moreBelow: false })
})

test('ranking choice titles use the type scale, so they grow with the root size (#381)', () => {
  const css = readFileSync(new URL('../src/index.css', import.meta.url), 'utf8')
  const rule = css.match(/\n\.ranking-preference-title \{([^}]*)\}/)
  assert.ok(rule, '.ranking-preference-title rule not found')
  // Buttons default to a fixed ~13.3px; a type-scale token is in rem.
  assert.match(rule[1], /font-size:\s*var\(--fs-(15|16|17)\)/)
})
