import { useEffect, useState } from 'react'
import type { ProPlan } from '../config'
import { APP_NAME_PRO } from '../brand'
import type { PaywallSource } from '../lib/analytics'
import { storeName } from '../lib/iapConfig'
import { lockAppScroll } from '../lib/lockAppScroll'
import { paywallCopy } from '../lib/paywallCopy'
import { LegalDocLink } from './LegalDocLink'
import { useProCheckout } from './useProCheckout'

interface Props {
  source: PaywallSource
  signedIn: boolean
  cloudConfigured: boolean
  offlineMode: boolean
  pro: boolean
  profileId?: string | null
  onSignIn: () => void
  onProUnlocked: (opts?: { fromNativeIap?: boolean }) => void
  /** Opens subscription settings (promo codes, manage billing). */
  onMoreOptions: () => void
  onClose: () => void
}

/**
 * Pro offer shown at the moment a limit or Pro feature is reached, with copy
 * for that moment. Yearly is selected by default.
 */
export function ProPaywallSheet({
  source,
  signedIn,
  cloudConfigured,
  offlineMode,
  pro,
  profileId,
  onSignIn,
  onProUnlocked,
  onMoreOptions,
  onClose,
}: Props) {
  const [plan, setPlan] = useState<ProPlan>('annual')
  const checkout = useProCheckout({
    signedIn,
    cloudConfigured,
    offlineMode,
    pro,
    profileId,
    onSignIn,
    onProUnlocked,
  })
  const copy = paywallCopy(source)

  useEffect(() => lockAppScroll(), [])

  useEffect(() => {
    if (pro) onClose()
  }, [pro, onClose])

  const busy = checkout.checkoutPlan !== null
  const trial = plan === 'annual' ? checkout.annualTrialLabel : null
  const priceLabel = plan === 'annual' ? checkout.annualPriceLabel : checkout.monthlyPriceLabel
  const cancelWhere = checkout.path === 'store' ? ` in ${storeName()}` : ''

  let ctaLabel: string
  if (busy) ctaLabel = checkout.storeIap ? 'Processing…' : 'Starting checkout…'
  else if (!checkout.canCheckout) ctaLabel = 'Sign in to continue'
  else if (trial) ctaLabel = `Start ${trial}`
  else ctaLabel = plan === 'annual' ? 'Continue with yearly' : 'Continue with monthly'

  const terms = trial
    ? `${trial[0].toUpperCase()}${trial.slice(1)}, then ${priceLabel}. Auto-renews; cancel anytime${cancelWhere} before the trial ends and you won’t be charged.`
    : `${priceLabel}, auto-renews until you cancel${cancelWhere}.`

  async function handleContinue() {
    if (!checkout.canCheckout) {
      onClose()
      onSignIn()
      return
    }
    const done = await checkout.upgrade(plan)
    if (done) onClose()
  }

  async function handleRestore() {
    const done = await checkout.restore()
    if (done) onClose()
  }

  return (
    <div
      className="modal-backdrop pro-paywall-backdrop"
      role="presentation"
      onClick={(event) => event.target === event.currentTarget && !busy && onClose()}
    >
      <div className="modal pro-paywall" role="dialog" aria-labelledby="pro-paywall-title">
        <div className="modal-header">
          <span className="pro-badge">PRO</span>
          <button
            type="button"
            className="icon-btn"
            onClick={onClose}
            disabled={busy}
            aria-label="Close"
          >
            ×
          </button>
        </div>

        <h2 id="pro-paywall-title" className="pro-paywall-title">
          {copy.title}
        </h2>
        <p className="pro-paywall-lead">{copy.lead}</p>

        <ul className="pro-paywall-benefits">
          {copy.benefits.map((benefit) => (
            <li key={benefit}>{benefit}</li>
          ))}
        </ul>

        {checkout.path === 'unavailable' ? (
          <p className="account-hint">Purchases are unavailable in this build.</p>
        ) : (
          <>
            <div className="pro-paywall-plans" role="radiogroup" aria-label="Choose a plan">
              <button
                type="button"
                role="radio"
                aria-checked={plan === 'annual'}
                className={`pro-paywall-plan ${plan === 'annual' ? 'selected' : ''}`}
                onClick={() => setPlan('annual')}
                disabled={busy}
              >
                <span className="pro-paywall-plan-name">
                  Yearly
                  {checkout.savingsPercent ? (
                    <span className="pro-paywall-save">Save {checkout.savingsPercent}%</span>
                  ) : null}
                </span>
                <span className="pro-paywall-plan-price">{checkout.annualPriceLabel}</span>
                {checkout.annualTrialLabel && (
                  <span className="pro-paywall-plan-note">{checkout.annualTrialLabel}</span>
                )}
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={plan === 'monthly'}
                className={`pro-paywall-plan ${plan === 'monthly' ? 'selected' : ''}`}
                onClick={() => setPlan('monthly')}
                disabled={busy}
              >
                <span className="pro-paywall-plan-name">Monthly</span>
                <span className="pro-paywall-plan-price">{checkout.monthlyPriceLabel}</span>
              </button>
            </div>

            <button
              type="button"
              className="btn primary pro-paywall-cta"
              onClick={() => void handleContinue()}
              disabled={busy}
            >
              {ctaLabel}
            </button>
            {checkout.canCheckout && <p className="pro-paywall-terms">{terms}</p>}
          </>
        )}

        {checkout.error && <p className="form-error">{checkout.error}</p>}

        <div className="pro-paywall-links">
          {checkout.path === 'store' && checkout.canCheckout && (
            <button
              type="button"
              className="link-btn"
              disabled={checkout.restoreBusy || busy}
              onClick={() => void handleRestore()}
            >
              {checkout.restoreBusy ? 'Restoring…' : 'Restore purchases'}
            </button>
          )}
          <button
            type="button"
            className="link-btn"
            disabled={busy}
            onClick={() => {
              onClose()
              onMoreOptions()
            }}
          >
            Promo code
          </button>
        </div>
        <p className="account-legal-links pro-paywall-legal">
          {APP_NAME_PRO} ·{' '}
          <LegalDocLink file="privacy.html">Privacy policy</LegalDocLink>
          <LegalDocLink file="terms.html">Terms of use</LegalDocLink>
        </p>
      </div>
    </div>
  )
}
