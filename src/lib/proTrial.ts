/** Formats a store free-trial period, e.g. { unit: 'DAY', value: 7 } → "7-day free trial". */
export function freeTrialLabel(period: { unit: string; value: number } | null | undefined): string | null {
  if (!period || !Number.isFinite(period.value) || period.value <= 0) return null
  const unit = period.unit.toUpperCase()
  const word =
    unit === 'DAY' ? 'day' : unit === 'WEEK' ? 'week' : unit === 'MONTH' ? 'month' : unit === 'YEAR' ? 'year' : null
  if (!word) return null
  if (word === 'week' && period.value === 1) return '7-day free trial'
  return `${period.value}-${word} free trial`
}

/**
 * Percent saved by paying yearly instead of 12 monthly payments, rounded down
 * so the claim is never overstated. Null when the numbers don't support one.
 */
export function yearlySavingsPercent(
  annualPrice: number | null | undefined,
  monthlyPrice: number | null | undefined,
): number | null {
  if (!annualPrice || !monthlyPrice || annualPrice <= 0 || monthlyPrice <= 0) return null
  const percent = Math.floor((1 - annualPrice / (monthlyPrice * 12)) * 100)
  return percent >= 5 ? percent : null
}
