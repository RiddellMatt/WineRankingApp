import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import {
  bottleMenuPrice,
  formatDollarsApart,
  glassQuote,
  listFlag,
  monthWineCost,
  poursUsed,
  roundUpDollar,
  targetForTier,
} from '../src/lib/wineListPricing.ts'

test('an $11 house cabernet at 25% and 4.5 glasses is a $10 glass', () => {
  const quote = glassQuote(11, 0.25, 4.5)
  assert.ok(quote)
  assert.equal(roundUpDollar(quote.exact), 10)
  assert.equal(quote.menu, 10)
  assert.ok(Math.abs(quote.exact - 9.777777) < 0.001)
  assert.ok(Math.abs(quote.costPerPour - 2.444444) < 0.001)
  assert.ok(Math.abs(quote.pourCostAtMenu - 0.244444) < 0.001)
  assert.ok(Math.abs(quote.profitPerGlass - 7.555555) < 0.001)
  assert.equal(bottleMenuPrice(11), 33)
})

test('a $22 pinot at 28% and 4.5 glasses rounds up to $18', () => {
  const quote = glassQuote(22, 0.28, 4.5)
  assert.ok(quote)
  assert.equal(quote.menu, 18)
  assert.ok(Math.abs(quote.pourCostAtMenu - 22 / 4.5 / 18) < 0.0001)
})

test('sparkling prosecco uses 4 glasses and prices at $13', () => {
  const pours = poursUsed('Sparkling', null)
  assert.equal(pours, 4)
  const quote = glassQuote(14, targetForTier('Mid'), pours)
  assert.ok(quote)
  assert.equal(quote.menu, 13)
  assert.equal(quote.costPerPour, 3.5)
})

test('an exact $8 glass stays $8', () => {
  const quote = glassQuote(9, 0.25, 4.5)
  assert.ok(quote)
  assert.equal(quote.exact, 8)
  assert.equal(quote.menu, 8)
})

test('bottle price rounds to the nearest dollar', () => {
  assert.equal(bottleMenuPrice(10.5), 32)
})

test('last month at the sample numbers is $140 over a 28% target', () => {
  const month = monthWineCost({
    beginning: 4200,
    purchases: 3100,
    ending: 3800,
    sales: 12000,
    target: 0.28,
  })
  assert.ok(month)
  assert.equal(month.used, 3500)
  assert.ok(Math.abs(month.actual - 3500 / 12000) < 0.0000001)
  assert.equal(month.dollarsApart, 140)
  assert.equal(formatDollarsApart(140), '$140.00 over the target')
  assert.equal(formatDollarsApart(-20), '$20.00 under the target')
  assert.equal(formatDollarsApart(0), 'On the target')
})

test('flags match the sheet wording', () => {
  assert.equal(
    listFlag({
      byTheGlass: false,
      tier: 'Premium',
      targetPourCost: 0.32,
      pourCostAtMenu: 0.2,
    }),
    'Bottle only',
  )
  assert.equal(
    listFlag({
      byTheGlass: true,
      tier: 'Premium',
      targetPourCost: 0.32,
      pourCostAtMenu: 0.3125,
    }),
    'Premium by the glass spoils if it sits',
  )
  assert.equal(
    listFlag({
      byTheGlass: true,
      tier: 'House',
      targetPourCost: 0.25,
      pourCostAtMenu: 0.3,
    }),
    'Glass price is under your target',
  )
  assert.equal(
    listFlag({
      byTheGlass: true,
      tier: 'House',
      targetPourCost: 0.25,
      pourCostAtMenu: 0.244,
    }),
    '',
  )
})

test('blank or impossible inputs do not invent a price', () => {
  assert.equal(glassQuote(0, 0.25, 4.5), null)
  assert.equal(glassQuote(11, 0, 4.5), null)
  assert.equal(glassQuote(11, 1, 4.5), null)
  assert.equal(glassQuote(11, 0.25, 0), null)
  assert.equal(
    monthWineCost({ beginning: 1, purchases: 1, ending: 1, sales: 0, target: 0.28 }),
    null,
  )
})

test('the sales page names the price and the headline', () => {
  const html = readFileSync(new URL('../wine-list-pricing.html', import.meta.url), 'utf8')
  assert.match(html, /Price every glass from the invoice\./)
  assert.match(html, /one restaurant or wine bar/)
  assert.match(html, /Buy the Wine List Sheet — \$79/)
  assert.match(html, /\$11 cabernet/)
  assert.doesNotMatch(html, /Decanti Pro/)
})
