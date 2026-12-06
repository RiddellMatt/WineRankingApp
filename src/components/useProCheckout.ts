import { useEffect, useState } from 'react'
import { PRO_CONFIG, type ProPlan } from '../config'
import { activatePro } from '../pro'
import { createProCheckout } from '../lib/checkoutApi'
import {
  isStoreBillingConfigured,
  loadDecantiProSubscriptionPreview,
  purchaseDecantiPro,
  restoreDecantiPro,
} from '../lib/revenueCat'
import { friendlyRevenueCatError } from '../lib/revenueCatErrors'
import { storeName, storePlatform } from '../lib/iapConfig'
import { lastPaywallSource, track } from '../lib/analytics'
import { openExternalUrl } from '../lib/openUrl'
import { nativePlatform } from '../lib/platform'
import { purchasePath } from '../lib/purchasePath'
import { freeTrialLabel, yearlySavingsPercent } from '../lib/proTrial'
import { fetchMyTrial } from '../lib/trialDb'
import { WEB_TRIAL_DAYS } from '../../supabase/functions/_shared/proTrial'

export interface ProCheckoutOptions {
  signedIn: boolean
  cloudConfigured: boolean
  offlineMode: boolean
  pro: boolean
  profileId?: string | null
  /** Asked for when someone taps buy while signed out. */
  onSignIn: () => void
  /** After a store purchase or restore; keeps Pro in the UI while the server catches up. */
  onProUnlocked: (opts?: { fromNativeIap?: boolean }) => void
  /** Success copy, such as a sync note after purchase. */
  onInfo?: (message: string) => void
}

/**
 * Buying, restoring, and pricing Pro. Shared by the paywall sheet and the
 * subscription settings so both follow the same store rules.
 */
export function useProCheckout({
  signedIn,
  cloudConfigured,
  offlineMode,
  pro,
  profileId,
  onSignIn,
  onProUnlocked,
  onInfo,
}: ProCheckoutOptions) {
  const storeIap = isStoreBillingConfigured()
  const path = purchasePath(nativePlatform(), storeIap)
  const canCheckout = signedIn && cloudConfigured && !offlineMode
  const [checkoutPlan, setCheckoutPlan] = useState<ProPlan | null>(null)
  const [restoreBusy, setRestoreBusy] = useState(false)
  const [error, setError] = useState('')
  const [annualStorePrice, setAnnualStorePrice] = useState<string | null>(null)
  const [monthlyStorePrice, setMonthlyStorePrice] = useState<string | null>(null)
  const [savingsPercent, setSavingsPercent] = useState<number | null>(() =>
    yearlySavingsPercent(60, 6.99),
  )
  const [annualTrialLabel, setAnnualTrialLabel] = useState<string | null>(null)
  const [annualTrialDays, setAnnualTrialDays] = useState<number | null>(null)
  const [setupHint, setSetupHint] = useState<string | null>(null)

  // Website checkout: one trial per account, enforced again by the server.
  useEffect(() => {
    if (path !== 'external' || pro || !canCheckout || !profileId || WEB_TRIAL_DAYS <= 0) {
      if (path === 'external') {
        setAnnualTrialLabel(null)
        setAnnualTrialDays(null)
      }
      return
    }
    let cancelled = false
    void fetchMyTrial(profileId).then((trial) => {
      if (cancelled) return
      const eligible = trial === null
      setAnnualTrialLabel(eligible ? freeTrialLabel({ unit: 'DAY', value: WEB_TRIAL_DAYS }) : null)
      setAnnualTrialDays(eligible ? WEB_TRIAL_DAYS : null)
    })
    return () => {
      cancelled = true
    }
  }, [path, pro, canCheckout, profileId])

  useEffect(() => {
    if (!storeIap || pro) {
      setAnnualStorePrice(null)
      setMonthlyStorePrice(null)
      if (storeIap) {
        setAnnualTrialLabel(null)
        setAnnualTrialDays(null)
      }
      setSetupHint(null)
      return
    }
    let cancelled = false
    void loadDecantiProSubscriptionPreview(profileId).then((preview) => {
      if (cancelled) return
      setAnnualStorePrice(preview.annualPriceLabel)
      setMonthlyStorePrice(preview.monthlyPriceLabel)
      setAnnualTrialLabel(preview.annualTrialLabel ?? null)
      setAnnualTrialDays(preview.annualTrialDays ?? null)
      setSetupHint(preview.setupHint)
      const storeSavings = yearlySavingsPercent(preview.annualPrice, preview.monthlyPrice)
      if (preview.annualPrice != null && preview.monthlyPrice != null) {
        setSavingsPercent(storeSavings)
      }
    })
    return () => {
      cancelled = true
    }
  }, [storeIap, pro, profileId])

  const annualPriceLabel = annualStorePrice ?? PRO_CONFIG.annualPriceLabel
  const monthlyPriceLabel = monthlyStorePrice ?? PRO_CONFIG.monthlyPriceLabel

  function formatError(err: unknown): string {
    return storeIap ? friendlyRevenueCatError(err) : String((err as Error).message ?? err)
  }

  async function upgrade(plan: ProPlan): Promise<boolean> {
    setError('')
    if (!canCheckout) {
      onSignIn()
      return false
    }
    if (path === 'unavailable') {
      setError('Purchases are unavailable in this build.')
      return false
    }
    setCheckoutPlan(plan)
    const store = path === 'store' ? (storePlatform() ?? 'store') : 'stripe'
    const source = lastPaywallSource() ?? 'settings'
    const trial = plan === 'annual' && Boolean(annualTrialLabel)
    track({ name: 'checkout_started', props: { plan, store, source, trial } })
    try {
      if (path === 'store') {
        const result = await purchaseDecantiPro(plan)
        if (result.status === 'cancelled') return false
        track({ name: 'purchase_completed', props: { plan, store, source, trial } })
        activatePro()
        onProUnlocked({ fromNativeIap: true })
        onInfo?.(result.syncNote ?? 'Decanti Pro is active on your account.')
        return true
      }
      const url = await createProCheckout(plan)
      await openExternalUrl(url)
      return false
    } catch (err) {
      const message = formatError(err)
      track({ name: 'purchase_failed', props: { plan, store, reason: message.slice(0, 120) } })
      if (message !== setupHint) setError(message)
      return false
    } finally {
      setCheckoutPlan(null)
    }
  }

  async function restore(): Promise<boolean> {
    setError('')
    setRestoreBusy(true)
    try {
      const result = await restoreDecantiPro(profileId)
      if (result.restored) {
        track({ name: 'purchase_restored', props: { store: storePlatform() ?? 'store' } })
        activatePro()
        onProUnlocked({ fromNativeIap: true })
        onInfo?.(result.syncNote ?? 'Purchases restored — Decanti Pro is active.')
        return true
      }
      setError(
        `No active Decanti Pro subscription found for this ${storeName()} account on this Decanti account. ` +
          `If ${storeName()} shows an active subscription, sign in with the same Decanti account you used when you subscribed, then tap Restore again.`,
      )
      return false
    } catch (err) {
      setError(formatError(err))
      return false
    } finally {
      setRestoreBusy(false)
    }
  }

  return {
    path,
    storeIap,
    canCheckout,
    checkoutPlan,
    restoreBusy,
    error,
    setError,
    setupHint,
    annualPriceLabel,
    monthlyPriceLabel,
    annualTrialLabel,
    annualTrialDays,
    savingsPercent,
    upgrade,
    restore,
    formatError,
  }
}
