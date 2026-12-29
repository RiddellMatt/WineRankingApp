import { INTRO_ELIGIBILITY_STATUS, LOG_LEVEL, Purchases } from '@revenuecat/purchases-capacitor'
import type {
  CustomerInfo,
  PurchasesPackage,
  PurchasesStoreProduct,
} from '@revenuecat/purchases-capacitor'
import { captureError, isAnalyticsOptedOut } from './analytics'
import { syncRevenueCatEntitlement } from './iapApi'
import type { ProPlan } from '../config'
import {
  isStoreBillingConfigured,
  proAnnualProductId,
  proMonthlyProductId,
  revenueCatApiKey,
  revenueCatEntitlementId,
  storeName,
  storePlatform,
  storeSubscriptionsUrl,
} from './iapConfig'
import { openExternalUrl } from './openUrl'
import { notePaymentPending } from './pendingPurchase'
import { friendlyRevenueCatError } from './revenueCatErrors'
import { freeTrialLabel, trialPeriodDays } from './proTrial'

let configured = false
let configurePromise: Promise<void> | null = null

function isUserCancelled(error: unknown): boolean {
  const e = error as { code?: string | number; userCancelled?: boolean }
  if (e.userCancelled) return true
  const code = String(e.code ?? '')
  return code === '1' || code === 'PURCHASE_CANCELLED_ERROR'
}

async function ensureConfigured(): Promise<void> {
  if (!isStoreBillingConfigured()) {
    throw new Error('In-app purchases are not configured on this build.')
  }
  if (configured) return
  if (configurePromise) return configurePromise

  configurePromise = (async () => {
    const apiKey = revenueCatApiKey()!
    await Purchases.setLogLevel({ level: import.meta.env.DEV ? LOG_LEVEL.DEBUG : LOG_LEVEL.INFO })
    await Purchases.configure({ apiKey })
    configured = true
    shareAppleAdToken()
  })()

  try {
    await configurePromise
  } catch (err) {
    configurePromise = null
    throw err
  }
}

/**
 * Lets RevenueCat ask Apple which search ad led to this install, for its revenue
 * charts (#538). Needs no tracking prompt: without one Apple leaves out only the
 * time of the tap. Nothing waits for it, least of all a purchase.
 */
function shareAppleAdToken(): void {
  if (storePlatform() !== 'ios' || isAnalyticsOptedOut()) return
  void Purchases.enableAdServicesAttributionTokenCollection().catch((err) => {
    console.warn('Apple ad attribution is off for this run:', err)
  })
}

/** Who the store should have signed in, and how often that changed. */
let storeUser: string | null = null
let storeUserChanges = 0

function noteStoreUser(userId: string | null): void {
  if (userId === storeUser) return
  storeUser = userId
  storeUserChanges++
}

async function logInToStore(userId: string): Promise<void> {
  noteStoreUser(userId)
  await Purchases.logIn({ appUserID: userId })
}

const ENTITLEMENT_ALIASES: Record<string, string[]> = {
  pro: ['decanti_pro'],
  decanti_pro: ['pro'],
}

function entitlementActive(info: CustomerInfo): boolean {
  const id = revenueCatEntitlementId()
  const active = info.entitlements.active
  if (active[id]?.isActive) return true
  for (const alias of ENTITLEMENT_ALIASES[id] ?? []) {
    if (active[alias]?.isActive) return true
  }
  return false
}

/**
 * Whether the record came from RevenueCat's server. With nothing cached and the server
 * answering 5xx, the native SDKs succeed with a record built on the phone from its Apple
 * ID or Play account, for whoever is signed in (`VERIFIED_ON_DEVICE`). `FAILED` is an
 * answer whose signature didn't check out. A normal one is `VERIFIED`, the SDKs' default
 * here, or `NOT_REQUESTED`.
 */
function fromStoreServer(info: CustomerInfo): boolean {
  const verification: string | undefined = info.entitlements.verification
  return verification !== 'VERIFIED_ON_DEVICE' && verification !== 'FAILED'
}

async function pickPlanPackage(plan: ProPlan): Promise<PurchasesPackage> {
  const offerings = await Purchases.getOfferings()
  const current = offerings.current
  if (!current) {
    throw new Error('No subscription offering is available yet. Try again later.')
  }
  const match =
    plan === 'annual'
      ? (current.annual ??
        current.availablePackages.find((p: PurchasesPackage) => p.packageType === 'ANNUAL'))
      : (current.monthly ??
        current.availablePackages.find((p: PurchasesPackage) => p.packageType === 'MONTHLY'))
  if (!match) {
    throw new Error(
      plan === 'annual'
        ? 'No yearly subscription package found. Check RevenueCat offerings.'
        : 'No monthly subscription package found. Check RevenueCat offerings.',
    )
  }
  return match
}

async function fetchStoreProductById(productId: string): Promise<PurchasesStoreProduct | null> {
  const { products } = await Purchases.getProducts({ productIdentifiers: [productId] })
  return products[0] ?? null
}

function priceLabelFromStoreProduct(
  product: PurchasesStoreProduct,
  period: 'year' | 'month',
): string | null {
  const price = product.priceString?.trim()
  if (!price) return null
  if (/year|month/i.test(price)) return price
  return period === 'year' ? `${price}/year` : `${price}/month`
}

export type DecantiProSubscriptionPreview = {
  annualPriceLabel: string | null
  monthlyPriceLabel: string | null
  /** Yearly price per month in the store's currency, e.g. "$5.00/month". */
  annualPerMonthLabel?: string | null
  /** Numeric store prices, for the yearly savings badge. */
  annualPrice?: number | null
  monthlyPrice?: number | null
  /** e.g. "14-day free trial" when this account can still start one on yearly. */
  annualTrialLabel?: string | null
  /** Trial length in days, when the store states it in days or weeks. */
  annualTrialDays?: number | null
  /** Yearly price, used by older callers. */
  priceLabel: string | null
  setupHint: string | null
}

/** Store price + setup hint when RevenueCat offerings are misconfigured. */
export async function loadDecantiProSubscriptionPreview(
  supabaseUserId?: string | null,
): Promise<DecantiProSubscriptionPreview> {
  if (!isStoreBillingConfigured()) {
    return { annualPriceLabel: null, monthlyPriceLabel: null, priceLabel: null, setupHint: null }
  }
  try {
    await ensureConfigured()
    if (supabaseUserId) {
      await logInToStore(supabaseUserId)
    }

    const annualPriceLabel = await priceForPlan('annual')
    const monthlyPriceLabel = await priceForPlan('monthly')
    if (annualPriceLabel || monthlyPriceLabel) {
      const annualProduct = await planProduct('annual')
      const monthlyProduct = await planProduct('monthly')
      return {
        annualPriceLabel,
        monthlyPriceLabel,
        annualPerMonthLabel: annualProduct?.pricePerMonthString
          ? `${annualProduct.pricePerMonthString}/month`
          : null,
        annualPrice: annualProduct?.price ?? null,
        monthlyPrice: monthlyProduct?.price ?? null,
        ...(annualProduct ? await trialFor(annualProduct) : {}),
        priceLabel: annualPriceLabel ?? monthlyPriceLabel,
        setupHint: null,
      }
    }

    return {
      annualPriceLabel: null,
      monthlyPriceLabel: null,
      priceLabel: null,
      setupHint: `Could not load ${proAnnualProductId()} or ${proMonthlyProductId()} from ${storeName()}. In RevenueCat, attach both the yearly and monthly ${storeName()} products to the current offering.`,
    }
  } catch (err) {
    return {
      annualPriceLabel: null,
      monthlyPriceLabel: null,
      priceLabel: null,
      setupHint: friendlyRevenueCatError(err),
    }
  }
}

async function planProduct(plan: ProPlan): Promise<PurchasesStoreProduct | null> {
  try {
    return (await pickPlanPackage(plan)).product
  } catch {
    const productId = plan === 'annual' ? proAnnualProductId() : proMonthlyProductId()
    return fetchStoreProductById(productId).catch(() => null)
  }
}

/**
 * Free trial this account can start, or null. Google Play only returns offers
 * the account is eligible for. On iOS, Apple decides, so we ask; an unknown
 * answer shows no trial rather than promise one that may not apply.
 */
async function trialFor(
  product: PurchasesStoreProduct,
): Promise<{ annualTrialLabel: string | null; annualTrialDays: number | null }> {
  const none = { annualTrialLabel: null, annualTrialDays: null }
  try {
    if (storePlatform() === 'android') {
      const phase = product.defaultOption?.freePhase
      if (!phase) return none
      return {
        annualTrialLabel: freeTrialLabel(phase.billingPeriod),
        annualTrialDays: trialPeriodDays(phase.billingPeriod),
      }
    }
    const intro = product.introPrice
    if (!intro || intro.price !== 0) return none
    const eligibility = await Purchases.checkTrialOrIntroductoryPriceEligibility({
      productIdentifiers: [product.identifier],
    })
    if (
      eligibility[product.identifier]?.status !==
      INTRO_ELIGIBILITY_STATUS.INTRO_ELIGIBILITY_STATUS_ELIGIBLE
    ) {
      return none
    }
    const period = { unit: intro.periodUnit, value: intro.periodNumberOfUnits }
    return { annualTrialLabel: freeTrialLabel(period), annualTrialDays: trialPeriodDays(period) }
  } catch {
    return none
  }
}

async function priceForPlan(plan: ProPlan): Promise<string | null> {
  const period = plan === 'annual' ? 'year' : 'month'
  try {
    const pkg = await pickPlanPackage(plan)
    const fromOffering = priceLabelFromStoreProduct(pkg.product, period)
    if (fromOffering) return fromOffering
  } catch {
    // Offerings misconfigured — fall back to the store product id.
  }
  const productId = plan === 'annual' ? proAnnualProductId() : proMonthlyProductId()
  const storeProduct = await fetchStoreProductById(productId)
  return storeProduct ? priceLabelFromStoreProduct(storeProduct, period) : null
}

/** @deprecated Prefer loadDecantiProSubscriptionPreview */
export async function fetchDecantiProPriceLabel(): Promise<string | null> {
  const preview = await loadDecantiProSubscriptionPreview()
  return preview.priceLabel
}

/** Call after Supabase sign-in so purchases attach to the same user id as webhooks. */
export async function syncRevenueCatUser(userId: string | null): Promise<void> {
  if (!isStoreBillingConfigured()) return
  noteStoreUser(userId)
  await ensureConfigured()
  // At launch this runs for nobody, then for the saved account: a sign-out that
  // comes late must not undo the sign-in after it.
  if (storeUser !== userId) return
  if (userId) {
    await Purchases.logIn({ appUserID: userId })
  } else if (!(await Purchases.isAnonymous()).isAnonymous && storeUser === null) {
    await Purchases.logOut()
  }
}

/** A member isn't shown Restore purchases, so this points to where they can link it (#603). */
const NOT_LINKED = "We couldn't link it to your account yet. See More > Subscription."

/** Whether the server has the subscription the store just confirmed. "Not Pro" counts as no, like an error (#603). */
async function linkedOnServer(after: 'purchase' | 'restore'): Promise<boolean> {
  try {
    if ((await syncRevenueCatEntitlement()).isPro) return true
    console.warn(`The server doesn't have the subscription after a ${after}`)
  } catch (err) {
    // Usually REVENUECAT_PROJECT_ID is missing or sync-revenuecat-entitlement isn't deployed.
    console.warn(`Pro entitlement sync failed after ${after}`, err)
  }
  return false
}

export type PurchaseDecantiProResult =
  /** `syncNote`: the server doesn't have it yet, and what to say about that. */
  | { status: 'purchased'; syncNote?: string }
  | { status: 'cancelled' }

export async function purchaseDecantiPro(
  plan: ProPlan = 'annual',
): Promise<PurchaseDecantiProResult> {
  await ensureConfigured()
  const productId = plan === 'annual' ? proAnnualProductId() : proMonthlyProductId()

  try {
    let customerInfo: CustomerInfo
    try {
      const pkg = await pickPlanPackage(plan)
      ;({ customerInfo } = await Purchases.purchasePackage({ aPackage: pkg }))
    } catch (packageErr) {
      if (isUserCancelled(packageErr)) throw packageErr
      notePaymentPending(packageErr)
      const storeProduct = await fetchStoreProductById(productId)
      if (!storeProduct) throw packageErr
      ;({ customerInfo } = await Purchases.purchaseStoreProduct({ product: storeProduct }))
    }

    if (!entitlementActive(customerInfo)) {
      throw new Error('Purchase completed but Pro is not active yet. Try Restore purchases.')
    }

    if (await linkedOnServer('purchase')) return { status: 'purchased' }
    return { status: 'purchased', syncNote: `Decanti Pro is active on this phone. ${NOT_LINKED}` }
  } catch (err) {
    if (isUserCancelled(err)) return { status: 'cancelled' }
    notePaymentPending(err)
    throw new Error(friendlyRevenueCatError(err))
  }
}

export type RestoreDecantiProResult = {
  restored: boolean
  /** Pro is active in RevenueCat but the server doesn't have it yet. */
  syncNote?: string
}

/**
 * What the store says at launch about an account our server calls free (#525).
 * - `confirmed`: subscribed, and the server has it now.
 * - `unconfirmed`: subscribed, but linking it failed or the server still says no.
 * - `inactive`: no live subscription (never, expired or refunded).
 * - `unknown`: the store couldn't be asked, answered for someone else, or the answer
 *   didn't come from RevenueCat's server.
 */
export type StoreProAnswer = 'confirmed' | 'unconfirmed' | 'inactive' | 'unknown'

let mismatchReported = false

/** Once per app run, so we can count how often the store and the server disagree. Says nothing about the person. */
function reportMismatch(reason: 'sync_failed' | 'server_says_free'): void {
  if (mismatchReported) return
  mismatchReported = true
  captureError(new Error('The store has an active subscription the server has not confirmed'), {
    source: 'store_check',
    reason,
  })
}

/**
 * Asks the store afresh whether this account is subscribed, and if so links it on
 * the server. Runs at launch without a tap, and again for a member the server has
 * missed (#603), so it must never restore or buy: those can move a subscription from
 * another account to this one.
 */
export async function askStoreForPro(supabaseUserId: string): Promise<StoreProAnswer> {
  if (!isStoreBillingConfigured()) return 'unknown'
  noteStoreUser(supabaseUserId)
  const changes = storeUserChanges
  try {
    await ensureConfigured()
    if (changes !== storeUserChanges) return 'unknown'
    await Purchases.logIn({ appUserID: supabaseUserId })
    // A cached record can outlive the subscription, so it goes. A request that then fails
    // is an error, or an answer the phone built itself (`fromStoreServer`).
    await Purchases.invalidateCustomerInfoCache()
    const { customerInfo } = await Purchases.getCustomerInfo()
    const { appUserID } = await Purchases.getAppUserID()
    if (appUserID !== supabaseUserId || changes !== storeUserChanges) return 'unknown'
    // An outage never grants Pro, and never takes away Pro bought earlier in the run.
    if (!fromStoreServer(customerInfo)) return 'unknown'
    if (!entitlementActive(customerInfo)) return 'inactive'
  } catch {
    return 'unknown'
  }
  let isPro = false
  let failed = false
  try {
    isPro = Boolean((await syncRevenueCatEntitlement()).isPro)
  } catch {
    failed = true
  }
  // Someone else signed in meanwhile: the sync may have been sent as them.
  if (changes !== storeUserChanges) return 'unknown'
  if (isPro) return 'confirmed'
  reportMismatch(failed ? 'sync_failed' : 'server_says_free')
  return 'unconfirmed'
}

export async function restoreDecantiPro(
  supabaseUserId?: string | null,
): Promise<RestoreDecantiProResult> {
  await ensureConfigured()
  if (supabaseUserId) {
    await logInToStore(supabaseUserId)
  }
  const { customerInfo } = await Purchases.restorePurchases()
  if (!entitlementActive(customerInfo)) {
    return { restored: false }
  }
  if (await linkedOnServer('restore')) return { restored: true }
  return { restored: true, syncNote: `Pro is restored on this phone. ${NOT_LINKED}` }
}

/** Opens the store's subscription page (App Store or Google Play). */
export async function openStoreSubscriptionManagement(): Promise<void> {
  const store = storePlatform()
  if (!store) return
  let url = storeSubscriptionsUrl(store)
  try {
    await ensureConfigured()
    const { customerInfo } = await Purchases.getCustomerInfo()
    if (customerInfo.managementURL) url = customerInfo.managementURL
  } catch {
    // Fall back to the store's general subscriptions page.
  }
  await openExternalUrl(url)
}

export { isStoreBillingConfigured }
