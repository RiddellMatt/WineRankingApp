/**
 * Outcomes of private.redeem_promo_code (migration 20261220_promo_code_caps)
 * and what redeem-pro tells the app for each.
 */
export type PromoOutcome = 'ok' | 'already' | 'invalid' | 'expired' | 'used_up'

export type PromoResponse =
  | { unlock: true }
  | { unlock: false; status: number; body: { error: string; code?: string } }

export function promoResponse(outcome: unknown): PromoResponse {
  switch (outcome) {
    case 'ok':
    case 'already':
      return { unlock: true }
    case 'expired':
      return { unlock: false, status: 400, body: { error: 'That code has expired.', code: 'expired' } }
    case 'used_up':
      return {
        unlock: false,
        status: 400,
        body: { error: 'That code has been fully claimed.', code: 'used_up' },
      }
    default:
      return { unlock: false, status: 400, body: { error: 'That code is not valid.' } }
  }
}

/** Only a wrong code counts against the daily guess limit. */
export function countsAsSuccessfulAttempt(outcome: unknown): boolean {
  return outcome === 'ok' || outcome === 'already' || outcome === 'expired' || outcome === 'used_up'
}
