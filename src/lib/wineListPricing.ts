/** Pricing math for the Wine List Sheet. The Excel file uses the same rules. */

export const BOTTLE_MULTIPLE = 3

export const DEFAULTS = {
  poursStill: 4.5,
  poursSparkling: 4,
  bottleMultiple: BOTTLE_MULTIPLE,
  targets: {
    House: 0.25,
    Mid: 0.28,
    Premium: 0.32,
  },
} as const

export type Tier = keyof typeof DEFAULTS.targets

export type GlassQuote = {
  exact: number
  menu: number
  costPerPour: number
  pourCostAtMenu: number
  profitPerGlass: number
}

export type MonthWineCost = {
  used: number
  actual: number
  targetSpend: number
  dollarsApart: number
}

/** Next whole dollar. An exact dollar stays put. */
export function roundUpDollar(amount: number): number {
  const cents = Math.round(amount * 100)
  return Math.ceil((cents - 1e-6) / 100)
}

export function glassQuote(
  bottleCost: number,
  targetPourCost: number,
  poursSold: number,
): GlassQuote | null {
  if (!(bottleCost > 0) || !(targetPourCost > 0) || targetPourCost >= 1 || !(poursSold > 0)) {
    return null
  }
  const exact = bottleCost / targetPourCost / poursSold
  const menu = roundUpDollar(exact)
  if (!(menu > 0)) return null
  const costPerPour = bottleCost / poursSold
  return {
    exact,
    menu,
    costPerPour,
    pourCostAtMenu: costPerPour / menu,
    profitPerGlass: menu - costPerPour,
  }
}

/** Nearest dollar. Glass prices round up; bottle prices use this. */
export function bottleMenuPrice(bottleCost: number, multiple = BOTTLE_MULTIPLE): number | null {
  if (!(bottleCost > 0) || !(multiple > 0)) return null
  return Math.round(bottleCost * multiple)
}

export function monthWineCost(input: {
  beginning: number
  purchases: number
  ending: number
  sales: number
  target: number
}): MonthWineCost | null {
  const { beginning, purchases, ending, sales, target } = input
  if (
    !Number.isFinite(beginning) ||
    !Number.isFinite(purchases) ||
    !Number.isFinite(ending) ||
    !(sales > 0) ||
    !(target > 0) ||
    target >= 1
  ) {
    return null
  }
  const used = roundCents(beginning + purchases - ending)
  const targetSpend = roundCents(sales * target)
  return {
    used,
    actual: used / sales,
    targetSpend,
    dollarsApart: roundCents(used - targetSpend),
  }
}

function roundCents(amount: number): number {
  return Math.round(amount * 100) / 100
}

export function poursUsed(
  color: string,
  override: number | null,
  settings = DEFAULTS,
): number {
  if (override != null && override > 0) return override
  if (color === 'Sparkling') return settings.poursSparkling
  return settings.poursStill
}

export function targetForTier(tier: Tier, settings = DEFAULTS): number {
  return settings.targets[tier]
}

/** Blank when the row is fine. Wording matches the Flag column in the sheet. */
export function listFlag(row: {
  byTheGlass: boolean
  tier: Tier
  targetPourCost: number
  pourCostAtMenu: number | null
}): string {
  if (!row.byTheGlass) return 'Bottle only'
  if (row.pourCostAtMenu != null && row.pourCostAtMenu > row.targetPourCost + 0.005) {
    return 'Glass price is under your target'
  }
  if (row.tier === 'Premium') return 'Premium by the glass spoils if it sits'
  return ''
}

export function formatMoney(amount: number): string {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(amount)
}

export function formatMenuPrice(amount: number): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 0,
  }).format(amount)
}

export function formatPercent(fraction: number): string {
  return new Intl.NumberFormat('en-US', {
    style: 'percent',
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  }).format(fraction)
}

export function formatTypedPercent(percent: number): string {
  const rounded = Math.round(percent * 10) / 10
  return `${Number.isInteger(rounded) ? rounded.toFixed(0) : rounded.toFixed(1)}%`
}

export function formatDollarsApart(dollarsApart: number): string {
  if (Math.abs(dollarsApart) < 0.005) return 'On the target'
  const money = formatMoney(Math.abs(dollarsApart))
  return dollarsApart > 0 ? `${money} over the target` : `${money} under the target`
}
