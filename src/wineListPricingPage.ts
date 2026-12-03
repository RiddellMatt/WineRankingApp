import {
  bottleMenuPrice,
  formatDollarsApart,
  formatMenuPrice,
  formatMoney,
  formatPercent,
  formatTypedPercent,
  glassQuote,
  monthWineCost,
} from './lib/wineListPricing.ts'

function field(id: string): number {
  const el = document.querySelector<HTMLInputElement>(id)
  if (!el || el.value.trim() === '') return Number.NaN
  return Number(el.value)
}

function text(id: string, value: string) {
  const el = document.querySelector(id)
  if (el) el.textContent = value
}

function renderGlass() {
  const cost = field('#bottle-cost')
  const percent = field('#target-pct')
  const pours = field('#pours')
  const error = document.querySelector<HTMLElement>('#glass-error')
  const result = document.querySelector<HTMLElement>('#glass-result')
  const quote = glassQuote(cost, percent / 100, pours)
  if (!error || !result) return
  if (!quote) {
    error.hidden = false
    error.textContent =
      'Enter a bottle cost, a pour-cost target between 1% and 80%, and the glasses you expect to sell.'
    result.hidden = true
    return
  }
  error.hidden = true
  result.hidden = false
  text('#menu-price', formatMenuPrice(quote.menu))
  text('#exact-price', formatMoney(quote.exact))
  text('#cost-per-pour', formatMoney(quote.costPerPour))
  text('#pour-cost', formatPercent(quote.pourCostAtMenu))
  text('#profit', formatMoney(quote.profitPerGlass))
  const bottle = bottleMenuPrice(cost)
  text('#bottle-price', bottle == null ? '' : formatMenuPrice(bottle))
  text(
    '#glass-sentence',
    `A ${formatMoney(cost)} bottle, a ${formatTypedPercent(percent)} target, and ${pours} glasses is ${formatMenuPrice(quote.menu)} on the list.`,
  )
}

function renderMonth() {
  const error = document.querySelector<HTMLElement>('#month-error')
  const result = document.querySelector<HTMLElement>('#month-result')
  const report = monthWineCost({
    beginning: field('#begin'),
    purchases: field('#purchases'),
    ending: field('#ending'),
    sales: field('#sales'),
    target: field('#month-target') / 100,
  })
  if (!error || !result) return
  if (!report) {
    error.hidden = false
    error.textContent =
      'Enter the inventory dollars, the wine you bought, wine sales, and a target between 1% and 80%.'
    result.hidden = true
    return
  }
  error.hidden = true
  result.hidden = false
  text('#wine-used', formatMoney(report.used))
  text('#actual-pour', formatPercent(report.actual))
  text('#apart', formatDollarsApart(report.dollarsApart))
}

function wireCheckout() {
  const paymentUrl = window.WINE_LIST_SHEET_PAYMENT_URL?.trim() ?? ''
  const note = document.querySelector<HTMLElement>('#checkout-note')
  if (paymentUrl) {
    document.querySelectorAll<HTMLAnchorElement>('[data-buy]').forEach((link) => {
      link.href = paymentUrl
    })
    if (note) note.hidden = true
    return
  }
  if (note) {
    note.hidden = false
    note.textContent = 'Checkout opens here after the Stripe link is added. The price is $79.'
  }
}

function listen(selector: string, render: () => void) {
  document.querySelectorAll<HTMLInputElement>(selector).forEach((input) => {
    input.addEventListener('input', render)
  })
}

declare global {
  interface Window {
    WINE_LIST_SHEET_PAYMENT_URL?: string
  }
}

wireCheckout()
listen('#bottle-cost, #target-pct, #pours', renderGlass)
listen('#begin, #purchases, #ending, #sales, #month-target', renderMonth)
renderGlass()
renderMonth()
