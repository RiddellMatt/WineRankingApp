/**
 * Whether a purchase made since the app opened is waiting for someone's
 * approval (Ask to Buy). An import picked for it is then never dropped (#877).
 */
let waiting = false

/** RevenueCat's PAYMENT_PENDING_ERROR, or its words when only those are left. */
export function isPaymentPending(error: unknown): boolean {
  const { code, message } = (error ?? {}) as { code?: string | number; message?: string }
  return String(code) === '20' || /payment is pending/i.test(String(message ?? ''))
}

export function notePaymentPending(error: unknown): void {
  if (isPaymentPending(error)) waiting = true
}

export const purchasePending = (): boolean => waiting
