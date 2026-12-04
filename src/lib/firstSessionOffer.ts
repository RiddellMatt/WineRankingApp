import { STORAGE_PREFIX } from '../brand'
import type { ProPlan } from '../config'

const DISMISS_PREFIX = `${STORAGE_PREFIX}.first-price.dismissed.v1.`

function dismissKey(userId: string | null): string {
  return `${DISMISS_PREFIX}${userId ?? 'device'}`
}

export function firstSessionPriceDismissed(userId: string | null): boolean {
  try {
    return localStorage.getItem(dismissKey(userId)) === '1'
  } catch {
    return false
  }
}

export function dismissFirstSessionPrice(userId: string | null): void {
  try {
    localStorage.setItem(dismissKey(userId), '1')
  } catch {
    // The card can still close for this page view.
  }
}

/**
 * The offer appears only while the example ranking is on screen, once per account.
 * Dismissing it does not block logging a bottle.
 */
export function shouldShowFirstSessionPrice(input: {
  exampleVisible: boolean
  dismissed: boolean
  wineCount: number
  pro: boolean
}): boolean {
  if (input.pro || input.dismissed || !input.exampleVisible) return false
  return input.wineCount === 0
}

export function canLogFirstBottleAfterPriceDismiss(): boolean {
  return true
}

export function firstSessionPlanLabel(plan: ProPlan, annual: string, monthly: string): string {
  return plan === 'annual' ? `Yearly — ${annual}` : `Monthly — ${monthly}`
}
