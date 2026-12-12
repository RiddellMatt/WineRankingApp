import assert from 'node:assert/strict'
import test from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer, type ViteDevServer } from 'vite'

const server: ViteDevServer = await createServer({
  server: { middlewareMode: true },
  appType: 'custom',
  logLevel: 'error',
})
const tips = await server.ssrLoadModule('/src/components/RatingTips.tsx')
const ranking = await server.ssrLoadModule('/src/lib/ranking.ts')
const guide = await server.ssrLoadModule('/src/lib/ratingGuide.ts')

test.after(async () => {
  await server.close()
})

function render(rankingPreference = 'balanced') {
  return renderToStaticMarkup(
    createElement(tips.RatingTips, { rankingPreference, onOpenRankingPreference: () => {} }),
  )
}

test('both scales describe every whole score from 1 to 10', () => {
  for (const scale of ['enjoyment', 'value']) {
    const entries = guide.SCALE_GUIDE[scale]
    assert.equal(entries.length, 10, `${scale} needs ten scores`)
    for (const tip of entries) {
      assert.ok(tip.title && tip.body, `${scale} has an empty entry`)
    }
  }
})

test('the scale list opens on enjoyment, numbered 1 to 10', () => {
  const html = render()
  const list = html.slice(html.indexOf('class="rating-tip-list"'))
  const items = list.split('<li>').slice(1)
  assert.equal(items.length, 10)
  for (const [index, item] of items.entries()) {
    assert.match(item, new RegExp(`>${index + 1}<`))
  }
  assert.match(list, /Undrinkable/)
  assert.doesNotMatch(list, /A rip-off/)
})

test('ranking options and the worked example come from the real ranking code', () => {
  const html = render()
  for (const option of ranking.RANKING_PREFERENCE_OPTIONS) {
    assert.match(html, new RegExp(option.title))
  }
  // Enjoyment 8 and value 4 blend to 6.5, 6 and 5.5 with 60/40, 50/50 and 40/60.
  assert.match(html, /<strong>6\.5<\/strong> with Great taste/)
  assert.match(html, /<strong>6<\/strong> with Both equally/)
  assert.match(html, /<strong>5\.5<\/strong> with Great value/)
  assert.doesNotMatch(html, /Taste-first|Value-first|Balanced/)
})

test('the reader’s own ranking preference is marked', () => {
  const html = render('value_first')
  const mine = html.slice(html.indexOf('class="is-mine"'))
  assert.match(mine.slice(0, 200), /Great value/)
  assert.match(mine.slice(0, 200), /yours/)
})
