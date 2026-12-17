import { useEffect, useRef, useState } from 'react'
import { useAuth } from '../context/AuthContext'
import { hasNativeAppleSignIn } from '../lib/appleSignIn'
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
import { CloseButton } from './CloseButton'
import { useSheetDismiss } from '../lib/useSheetDismiss'

interface Props {
  source: PaywallSource
  /** Wines in the cellar, for copy that counts what's left. */
  winesUsed?: number
  signedIn: boolean
  cloudConfigured: boolean
  offlineMode: boolean
  pro: boolean
  profileId?: string | null
  onSignIn: () => void
  /** A guest account: buying and restoring wait until the account is saved. */
  guest?: boolean
  onSaveAccount?: () => void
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
  winesUsed,
  signedIn,
  cloudConfigured,
  offlineMode,
  pro,
  profileId,
  onSignIn,
  guest = false,
  onSaveAccount,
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
  const copy = paywallCopy(source, { winesUsed })
  const { saveGuestWithOAuth } = useAuth()
  // A guest on iPhone saves the account with Apple right here, then goes
  // straight on to the purchase they chose, without leaving the sheet.
  const appleSave = guest && hasNativeAppleSignIn()
  const [savingWithApple, setSavingWithApple] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  const continueAfterSaveRef = useRef(false)

  useEffect(() => lockAppScroll(), [])

  useEffect(() => {
    if (pro) onClose()
  }, [pro, onClose])

  const busy = checkout.checkoutPlan !== null || savingWithApple
  // Closing by hand slides the sheet down; closes that hand off to another
  // screen (sign in, promo code) stay instant.
  const sheet = useSheetDismiss({ onClose, locked: busy })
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
  if (savingWithApple) ctaLabel = 'Saving your account…'
  else if (busy) ctaLabel = checkout.storeIap ? 'Processing…' : 'Starting checkout…'
  else if (appleSave) ctaLabel = 'Continue with Apple'
  else if (guest) ctaLabel = 'Save your account to continue'
  else if (!checkout.canCheckout) ctaLabel = 'Sign in to continue'
  else if (trial) ctaLabel = `Start ${trial}`
  else ctaLabel = plan === 'annual' ? 'Continue with yearly' : 'Continue with monthly'

  const terms = trial
    ? `${trial[0].toUpperCase()}${trial.slice(1)}, then ${priceLabel}. Auto-renews; cancel anytime${cancelWhere} before the trial ends and you won’t be charged.`
    : `${priceLabel}, auto-renews until you cancel${cancelWhere}.`

  // Once the Apple save turns the guest into a saved account, carry on to checkout.
  useEffect(() => {
    if (guest || !continueAfterSaveRef.current || !checkout.canCheckout) return
    continueAfterSaveRef.current = false
    void checkout.upgrade(plan).then((done) => {
      if (done) onClose()
    })
    // Runs when the account stops being a guest; plan and checkout are read then.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [guest, checkout.canCheckout])

  async function saveWithApple() {
    setSaveError(null)
    setSavingWithApple(true)
    continueAfterSaveRef.current = true
    const err = await saveGuestWithOAuth('apple')
    setSavingWithApple(false)
    if (err) {
      continueAfterSaveRef.current = false
      setSaveError(err)
    }
  }

  async function handleContinue() {
    if (appleSave) {
      await saveWithApple()
      return
    }
    if (guest && onSaveAccount) {
      // The paywall stays open underneath, ready once the account is saved.
      onSaveAccount()
      return
    }
    if (!checkout.canCheckout) {
      onClose()
      onSignIn()
      return
    }
    const done = await checkout.upgrade(plan)
    if (done) onClose()
  }

  async function handleRestore() {
    if (guest && onSaveAccount) {
      onSaveAccount()
      return
    }
    const done = await checkout.restore()
    if (done) onClose()
  }

  return (
    <div
      className={`modal-backdrop pro-paywall-backdrop${sheet.closingClass}`}
      role="presentation"
      onClick={(event) => event.target === event.currentTarget && !busy && void sheet.close()}
    >
      <div
        ref={sheet.sheetRef}
        className="modal pro-paywall"
        role="dialog"
        aria-modal="true"
        aria-labelledby="pro-paywall-title"
      >
        <span className="sheet-grabber" aria-hidden="true" {...sheet.dragHandleProps} />
        <div className="pro-paywall-body">
          <div className="modal-header" {...sheet.dragHandleProps}>
            <span className="pro-badge">PRO</span>
            <CloseButton onClick={() => void sheet.close()} disabled={busy} />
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
                className={`btn primary pro-paywall-cta${appleSave && !busy ? ' oauth apple' : ''}`}
                onClick={() => void handleContinue()}
                disabled={busy}
              >
                {ctaLabel}
              </button>
              {guest && (
                <p className="pro-paywall-guest-note">
                  {appleSave
                    ? 'Pro belongs to your account. Apple saves it in one step, then you choose to buy. You keep your cellar.'
                    : 'Pro belongs to your account, so save it first. You keep your cellar.'}
                  {appleSave && onSaveAccount && (
                    <>
                      {' '}
                      <button type="button" className="link-btn" disabled={busy} onClick={onSaveAccount}>
                        Use email or Google
                      </button>
                    </>
                  )}
                </p>
              )}
              {saveError && <p className="form-error">{saveError}</p>}
              {(checkout.canCheckout || guest) && priceLabel && <p className="pro-paywall-terms">{terms}</p>}
              {checkout.path === 'store' && (checkout.canCheckout || guest) && (
                <button
                  type="button"
                  className="pro-paywall-restore"
                  disabled={checkout.restoreBusy || busy}
                  onClick={() => void handleRestore()}
                >
                  {checkout.restoreBusy ? 'Restoring…' : 'Restore purchases'}
                </button>
              )}
            </>
          )}

          {checkout.error && <p className="form-error">{checkout.error}</p>}

          <div className="pro-paywall-links">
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
