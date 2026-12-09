import { useEffect, useState } from 'react'
import type { ProPlan } from '../config'
import type { PaywallSource } from '../lib/analytics'
import { storeName } from '../lib/iapConfig'
import { isNativeApp } from '../lib/platform'
import { trialEndLabel } from '../lib/proTrial'
import { TRIAL_REMINDER_DAYS_BEFORE } from '../../supabase/functions/_shared/proTrial'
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
  const trialDays = trial ? checkout.annualTrialDays : null
  const trialEnds = trialDays ? new Date(Date.now() + trialDays * 24 * 60 * 60 * 1000) : null
  // The reminder push is sent only in the native apps.
  const showReminderStep =
    trialDays !== null && trialDays > TRIAL_REMINDER_DAYS_BEFORE && isNativeApp()
  const benefits = trialEnds ? copy.benefits.slice(0, 3) : copy.benefits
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
      <div className="modal pro-paywall" role="dialog" aria-modal="true" aria-labelledby="pro-paywall-title">
        <span className="pro-paywall-grabber" aria-hidden="true" />
        <div className="pro-paywall-body">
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
            {benefits.map((benefit) => (
              <li key={benefit}>{benefit}</li>
            ))}
          </ul>

          {trialEnds && trialDays && checkout.canCheckout && (
            <ol className="pro-paywall-timeline" aria-label="How the free trial works">
              <li>
                <strong>Today</strong>
                <span>Every Pro feature, free</span>
              </li>
              {showReminderStep && (
                <li>
                  <strong>Day {trialDays - TRIAL_REMINDER_DAYS_BEFORE}</strong>
                  <span>We remind you before the trial ends</span>
                </li>
              )}
              <li>
                <strong>{trialEndLabel(trialEnds)}</strong>
                <span>Yearly starts at {checkout.annualPriceLabel}. Cancel before then and pay nothing.</span>
              </li>
            </ol>
          )}

          {checkout.path === 'unavailable' && (
            <p className="account-hint">Purchases are unavailable in this build.</p>
          )}
        </div>

        {/* Pinned to the bottom so the plans, button and terms are always on screen. */}
        <div className="pro-paywall-footer">
          {checkout.path !== 'unavailable' && (
            <>
              {/* The billed amount stays the largest price on each card (App Store 3.1.2). */}
              <div className="pro-paywall-plans" role="radiogroup" aria-label="Choose a plan">
                <button
                  type="button"
                  role="radio"
                  aria-checked={plan === 'annual'}
                  className={`pro-paywall-plan ${plan === 'annual' ? 'selected' : ''}`}
                  onClick={() => setPlan('annual')}
                  disabled={busy}
                >
                  <span className="pro-paywall-plan-check" aria-hidden="true" />
                  <span className="pro-paywall-plan-name">
                    Yearly
                    {checkout.savingsPercent ? (
                      <span className="pro-paywall-save">Save {checkout.savingsPercent}%</span>
                    ) : null}
                  </span>
                  <span className="pro-paywall-plan-price">{checkout.annualPriceLabel}</span>
                  {checkout.annualPerMonthLabel && (
                    <span className="pro-paywall-plan-sub">Just {checkout.annualPerMonthLabel}</span>
                  )}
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
                  <span className="pro-paywall-plan-check" aria-hidden="true" />
                  <span className="pro-paywall-plan-name">Monthly</span>
                  <span className="pro-paywall-plan-price">{checkout.monthlyPriceLabel}</span>
                  <span className="pro-paywall-plan-sub">Cancel anytime</span>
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
            <LegalDocLink file="privacy.html">Privacy</LegalDocLink>
            <LegalDocLink file="terms.html">Terms</LegalDocLink>
          </div>
        </div>
      </div>
    </div>
  )
}
