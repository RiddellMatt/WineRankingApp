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

/** Whole days in a store trial period, or null for periods we don't show as a day count. */
export function trialPeriodDays(period: { unit: string; value: number } | null | undefined): number | null {
  if (!period || !Number.isFinite(period.value) || period.value <= 0) return null
  const unit = period.unit.toUpperCase()
  if (unit === 'DAY') return period.value
  if (unit === 'WEEK') return period.value * 7
  return null
}

/** Short date for trial copy, e.g. "Dec 20". */
export function trialEndLabel(endsAt: Date | string): string {
  const date = typeof endsAt === 'string' ? new Date(endsAt) : endsAt
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}
