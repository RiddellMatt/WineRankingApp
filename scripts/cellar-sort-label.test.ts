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
const sortMenu = await server.ssrLoadModule('/src/components/CellarSortMenu.tsx')

test.after(async () => {
  await server.close()
})

const options = [
  { key: 'rating', label: 'Best first' },
  { key: 'price', label: 'Highest price' },
  { key: 'name', label: 'A to Z' },
  { key: 'vintage', label: 'Newest vintage' },
  { key: 'addedAt', label: 'Recently added' },
]

test('the cellar sort control shows Recently added before anyone picks a sort', () => {
  const html = renderToStaticMarkup(
    createElement(sortMenu.CellarSortMenu, {
      value: 'addedAt',
      options,
      filters: 0,
      open: false,
      onOpen: () => {},
    }),
  )
  assert.match(html, /Recently added/)
  assert.equal(html.includes('Category'), false)
  assert.match(html, /Sort by, Recently added\. No filters on/)
})

test('the cellar order button shows and says how many filters are on', () => {
  const html = (filters: number) =>
    renderToStaticMarkup(createElement(sortMenu.CellarSortMenu, { value: 'rating', options, filters, open: false, onOpen: () => {} }))
  assert.match(html(1), /Sort by, Best first\. 1 filter on/)
  assert.match(html(2), /Sort by, Best first\. 2 filters on/)
  assert.match(html(2), /cellar-order-count">2</)
  assert.equal(html(0).includes('cellar-order-count'), false)
})
