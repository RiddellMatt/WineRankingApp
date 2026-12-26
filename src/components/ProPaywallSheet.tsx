import { useEffect, useLayoutEffect, useRef, useState } from 'react'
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
import { PlansCue } from './PlansCue'
import { useTabTap } from '../lib/tabTap'
import { useSheetDismiss } from '../lib/useSheetDismiss'
import { UNPINNED } from '../lib/sheetFooterPin'
import { useSheetFooterPin } from '../lib/useSheetFooterPin'

/**
 * True only in `vite build --mode harness` (vite.config.ts): draws the store
 * footer in a browser so it can be checked (docs/RENDER_HARNESS.md). Display
 * only; buying and restoring stay blocked. Release builds strip it, marker included.
 */
declare const __HARNESS__: boolean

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

  useEffect(() => lockAppScroll(), [])

  useEffect(() => {
    if (pro) onClose()
  }, [pro, onClose])

  const busy = checkout.checkoutPlan !== null
  // Closing by hand slides the sheet down; closes that hand off to another
  // screen (sign in, promo code) stay instant.
  const sheet = useSheetDismiss({ onClose, locked: busy })
  useTabTap({ close: onClose, slideClose: () => void sheet.close(true), busy: () => busy || checkout.restoreBusy })
  const trial = plan === 'annual' ? checkout.annualTrialLabel : null
  const trialDays = trial ? checkout.annualTrialDays : null
  const trialEnds = trialDays ? new Date(Date.now() + trialDays * 24 * 60 * 60 * 1000) : null
  // The reminder push is sent only in the native apps.
  const showReminderStep =
    trialDays !== null && trialDays > TRIAL_REMINDER_DAYS_BEFORE && isNativeApp()
  const benefits = trialEnds ? copy.benefits.slice(0, 3) : copy.benefits
  const priceFor = (choice: ProPlan) => (choice === 'annual' ? checkout.annualPriceLabel : checkout.monthlyPriceLabel)
  const priceLabel = priceFor(plan)
  const cancelWhere = checkout.path === 'store' ? ` in ${storeName()}` : ''

  let ctaLabel: string
  if (busy) ctaLabel = checkout.storeIap ? 'Processing…' : 'Starting checkout…'
  else if (guest) ctaLabel = 'Save your account to continue'
  else if (!checkout.canCheckout) ctaLabel = 'Sign in to continue'
  else if (trial) ctaLabel = `Start ${trial}`
  else ctaLabel = plan === 'annual' ? 'Continue with yearly' : 'Continue with monthly'

  function termsFor(choice: ProPlan): string {
    const free = choice === 'annual' ? checkout.annualTrialLabel : null
    return free
      ? `${free[0].toUpperCase()}${free.slice(1)}, then ${priceFor(choice)}. Auto-renews; cancel anytime${cancelWhere} before the trial ends and you won’t be charged.`
      : `${priceFor(choice)}, auto-renews until you cancel${cancelWhere}.`
  }

  const bodyRef = useRef<HTMLDivElement>(null)
  const plansRef = useRef<HTMLDivElement>(null)
  const errorRef = useRef<HTMLParagraphElement>(null)
  const fitFooter = useSheetFooterPin(sheet.sheetRef, bodyRef)

  // The trial steps above the plans come and go with the plan. When the whole
  // sheet scrolls, that would move the cards under the finger, so it scrolls by
  // as much, and the body keeps whatever room the scroll can't make up.
  const plansTop = useRef<number | null>(null)
  function choosePlan(next: ProPlan) {
    if (sheet.sheetRef.current?.classList.contains(UNPINNED)) plansTop.current = plansRef.current?.getBoundingClientRect().top ?? null
    setPlan(next)
  }
  useLayoutEffect(() => {
    const [panel, body, plans, before] = [sheet.sheetRef.current, bodyRef.current, plansRef.current, plansTop.current]
    plansTop.current = null
    if (!body) return
    body.style.removeProperty('--pro-paywall-hold')
    if (!panel || !plans || before == null) return
    panel.scrollTop += plans.getBoundingClientRect().top - before
    const short = before - plans.getBoundingClientRect().top
    if (short > 0) body.style.setProperty('--pro-paywall-hold', `${body.offsetHeight + short}px`)
  }, [plan, sheet.sheetRef])

  // The error sits under the button, which can be off screen when the whole sheet scrolls.
  // Only a new one: `fitFooter` is remade when the connection changes, which
  // must not scroll back to an error already read.
  const errorSeen = useRef<string | null>(null)
  useEffect(() => {
    if (checkout.error === errorSeen.current) return
    errorSeen.current = checkout.error
    if (!checkout.error) return
    fitFooter()
    errorRef.current?.scrollIntoView({ block: 'nearest' })
  }, [checkout.error, fitFooter])

  async function handleContinue() {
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
        {/* Outside the scroll area, so close is there at every scroll position (#416). */}
        <div className="modal-header" {...sheet.dragHandleProps}>
          <span className="pro-badge">PRO</span>
          <CloseButton onClick={() => void sheet.close()} disabled={busy} />
        </div>
        <div ref={bodyRef} className="pro-paywall-body">
          <h2 id="pro-paywall-title" className="pro-paywall-title" data-keep-in-view>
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

          {checkout.path === 'unavailable' && !__HARNESS__ && (
            <p className="account-hint">Purchases are unavailable in this build.</p>
          )}
        </div>

        <PlansCue panelRef={sheet.sheetRef} plansRef={plansRef} />

        {/* Pinned to the bottom so the plans, button and terms are always on screen,
            unless large text leaves no room for the title above (useSheetFooterPin). */}
        <div className="pro-paywall-footer" data-harness={__HARNESS__ ? 'decanti-harness-footer' : undefined}>
          {(checkout.path !== 'unavailable' || __HARNESS__) && (
            <>
              {/* The billed amount stays the largest price on each card (App Store 3.1.2). */}
              <div ref={plansRef} className="pro-paywall-plans" role="radiogroup" aria-label="Choose a plan">
                <button
                  type="button"
                  role="radio"
                  aria-checked={plan === 'annual'}
                  className={`pro-paywall-plan ${plan === 'annual' ? 'selected' : ''}`}
                  onClick={() => choosePlan('annual')}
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
                  onClick={() => choosePlan('monthly')}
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
              {guest && (
                <p className="pro-paywall-guest-note">
                  Pro belongs to your account, so save it first. You keep your cellar.
                </p>
              )}
              {(checkout.canCheckout || guest) && priceLabel && (
                // The other plan's terms hold their room, so choosing never resizes the footer.
                <p className="pro-paywall-terms" data-other={termsFor(plan === 'annual' ? 'monthly' : 'annual')}>
                  <span>{termsFor(plan)}</span>
                </p>
              )}
              {(checkout.path === 'store' || __HARNESS__) && (checkout.canCheckout || guest) && (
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

          {checkout.error && <p ref={errorRef} className="form-error">{checkout.error}</p>}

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
