import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  buildDestinationUrl,
  destinationIsAffiliate,
  normalizeAffiliateSuffix,
  resolveShopDestination,
} from '../src/lib/shopLink'

const wine = { name: 'Barolo', winery: 'Vietti', vintage: 2019 }

test('no settings: plain Wine-Searcher search, not affiliate', () => {
  const dest = resolveShopDestination({})
  assert.equal(dest.retailerName, 'Wine-Searcher')
  assert.equal(destinationIsAffiliate(dest), false)
  assert.equal(buildDestinationUrl(wine, dest), 'https://www.wine-searcher.com/find/Vietti%20Barolo%202019')
})

test('Wine-Searcher affiliate id adds Xaff', () => {
  const dest = resolveShopDestination({ VITE_WINE_SEARCHER_AFFILIATE_ID: 'abc' })
  assert.equal(destinationIsAffiliate(dest), true)
  assert.equal(
    buildDestinationUrl(wine, dest),
    'https://www.wine-searcher.com/find/Vietti%20Barolo%202019?Xaff=abc',
  )
  assert.equal(normalizeAffiliateSuffix('&Xaff=abc'), '?Xaff=abc')
})

test('retailer with network deep link wraps the encoded search URL', () => {
  const dest = resolveShopDestination({
    VITE_SHOP_RETAILER_NAME: 'Example Shop',
    VITE_SHOP_URL_TEMPLATE: 'https://shop.example.com/search?q={query}',
    VITE_SHOP_AFFILIATE_LINK: 'https://net.example.com/click?pub=7&url={url}',
    VITE_WINE_SEARCHER_AFFILIATE_ID: 'ignored',
  })
  assert.equal(dest.retailerName, 'Example Shop')
  assert.equal(destinationIsAffiliate(dest), true)
  const url = buildDestinationUrl(wine, dest)
  assert.ok(url.startsWith('https://net.example.com/click?pub=7&url='))
  const landing = decodeURIComponent(url.split('&url=')[1])
  assert.equal(landing, 'https://shop.example.com/search?q=Vietti%20Barolo%202019')
})

test('retailer without affiliate link is a plain, non-affiliate link', () => {
  const dest = resolveShopDestination({ VITE_SHOP_URL_TEMPLATE: 'https://shop.example.com/s/{query}' })
  assert.equal(destinationIsAffiliate(dest), false)
  assert.equal(dest.retailerName, 'the shop')
  assert.equal(buildDestinationUrl(wine, dest), 'https://shop.example.com/s/Vietti%20Barolo%202019')
})

test('malformed settings fall back safely', () => {
  const dest = resolveShopDestination({
    VITE_SHOP_URL_TEMPLATE: 'https://shop.example.com/search',
    VITE_SHOP_AFFILIATE_LINK: 'https://net.example.com/click',
  })
  assert.equal(dest.retailerName, 'Wine-Searcher')
  assert.equal(destinationIsAffiliate(dest), false)
})
