/**
 * Prices as wine lists print them: "$18", "18 €", "£14.00", "17,50", "1,200".
 * One spelling, shared by the on-device menu reader and by saving a result.
 * No lookbehind in these patterns: the app still installs on iOS 15, whose WebKit has none.
 */

/** Digits only, no currency: "1,200", "1.200", "120", "8.50", "17,50". */
const NUMBER = String.raw`(?:\d{1,3}[.,]\d{3}|\d{1,5})(?:[.,]\d{1,2})?`

/** A price with its currency sign, if any, on either side. "€18 €45" keeps each sign with its own number. */
export const PRICE = String.raw`(?:[$£€]\s?)?${NUMBER}(?!\d)(?:\s?(?:[$£€](?!\s?\d)|EUR\b))?`

/** "17,50" is 17.5 and "1,200" is 1200: a separator before three digits groups thousands. */
export function priceValue(text: string): number {
  const digits = text.replace(/[^\d.,]/g, '').replace(/[.,](?=\d{3}(?:\D|$))/g, '')
  return Number.parseFloat(digits.replace(',', '.'))
}

/** A bare 2019 is a year. "$2,000" and "$2000" are prices. */
export function looksLikeYear(price: string): boolean {
  return /^(?:19|20)\d{2}$/.test(price.trim())
}

/**
 * Every amount in a price as printed or as the AI scan sent it. Pour sizes
 * ("750ml") are left out, and so is a year when there is another amount.
 */
export function priceAmounts(text: string): number[] {
  const found = [...text.matchAll(new RegExp(String.raw`(?:^|[^\d.,])(${PRICE})(?!\s?(?:ml|cl|oz|l|liters?|litres?)\b)`, 'gi'))]
    .map((m) => m[1]!)
  const amounts = found.filter((price) => !looksLikeYear(price))
  return (amounts.length > 0 ? amounts : found).map(priceValue).filter((value) => Number.isFinite(value))
}
