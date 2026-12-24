import { Capacitor } from '@capacitor/core'
import { setBannerAdDebug } from './bannerAdDebug'
import {
  AdMob,
  BannerAdPluginEvents,
  BannerAdPosition,
  BannerAdSize,
  type AdMobBannerSize,
  type BannerAdOptions,
} from '@capacitor-community/admob'
import type { PluginListenerHandle } from '@capacitor/core'
import { useSyncExternalStore } from 'react'
import {
  adUnitModeLabel,
  bannerAdUnitId,
  googleTestBannerAdUnitId,
  productionTestFallbackEnabled,
  shouldUseTestAdUnits,
} from './adConfig'
import { NEEDS_CONNECTION } from './accountAway'
import {
  onAdConsentChecked,
  readAdConsent,
  refusedStorage,
  showConsentForm,
  updateAdConsent,
  withTimeout,
  type AdConsentState,
} from './adConsent'
import { isNetworkError, showError, showToast } from './feedback'
import { isNativeApp, nativePlatform } from './platform'
import { SCREENSHOT_MODE } from './screenshotMode'
import { bannerMarginAboveDock, isBannerChromeSettled } from './bannerChrome'

let running = false
/** Whether the app last asked for ads to run, even if consent then stopped them. */
let wanted = false
/** How long Google's privacy form gets to open. After that, a tap that reaches the app shows it never did. */
const PRIVACY_FORM_LIMIT_MS = 30_000
/** The privacy options form is loading or open, unless given up. */
let review: { formAsked: boolean; overdue: boolean } | null = null
const reviewListeners = new Set<() => void>()
/** The menu with Ad privacy choices is on screen. */
let choicesRowShown = false
/** Counts starts, so one that was stopped can tell it is out of date, even after another has begun. */
let latestStart = 0
/** The last start to get through consent, tracking and AdMob.initialize. No banner may be asked for before. */
let readyStart = 0
let activeAdUnitId: string | null = null
let productionLoadFailed = false
let listeners: PluginListenerHandle[] = []
let refreshMarginTimer: ReturnType<typeof setTimeout> | null = null
let loadWatchdogTimer: ReturnType<typeof setTimeout> | null = null
/** True after native SizeChanged reports height > 0 (safe to remove+re-show for margin). */
let nativeBannerSized = false
/** Margin last passed to showBanner. Same margin must not remove and reload the ad. */
let presentedMargin: number | null = null
let lastPresentedSize: BannerAdSize | null = null
let presentQueue: Promise<void> = Promise.resolve()
let chromeWait: Promise<void> | null = null
let chromeGeneration = 0
/** Reserve space while loading; adaptive banners are often taller than 50pt. */
const PENDING_SLOT_PX = 60
const PROVISIONAL_BANNER_HEIGHT_PX = 60

/** Check after every wait: an out-of-date start must ask for nothing and leave the state above alone. */
function isCurrentStart(start: number): boolean {
  return running && start === latestStart
}

/** Google errors that mean prod will not fill soon — avoid reserved empty gutter. */
function isAdAccountOrSetupBlock(message: string): boolean {
  return /account not approved|publisher data not found|not approved yet|ad unit.*not found/i.test(
    message,
  )
}

function syncBannerContentPad(heightPx: number): void {
  const root = document.documentElement
  if (heightPx <= 0) {
    root.style.removeProperty('--banner-content-pad')
    root.style.removeProperty('--banner-native-margin')
    return
  }
  const margin = bannerBottomMarginPx()
  const pad = Math.ceil(heightPx + margin + 20)
  root.style.setProperty('--banner-native-margin', `${margin}px`)
  root.style.setProperty('--banner-content-pad', `${pad}px`)
}

function setBannerInset(heightPx: number): void {
  const root = document.documentElement
  if (heightPx > 0) {
    root.style.setProperty('--banner-ad-height', `${heightPx}px`)
    syncBannerContentPad(heightPx)
    root.classList.add('show-banner-ad')
    root.classList.remove('ad-banner-pending')
  } else {
    root.style.removeProperty('--banner-ad-height')
    root.style.removeProperty('--banner-content-pad')
    root.style.removeProperty('--banner-native-margin')
    root.classList.remove('show-banner-ad')
    root.classList.remove('ad-banner-pending')
  }
}

function setPendingAdSlot(): void {
  const root = document.documentElement
  root.classList.add('show-banner-ad', 'ad-banner-pending')
  root.style.setProperty('--banner-ad-height', `${PENDING_SLOT_PX}px`)
  syncBannerContentPad(PENDING_SLOT_PX)
}

function cssPx(value: string): number {
  const n = parseFloat(value)
  return Number.isFinite(n) ? n : 0
}

/** Distance from the top of the HTML menu to the bottom of the layout viewport. */
function measureDockFromBottomPx(): number {
  const dock = document.querySelector('.tabs.tabs-dock')
  if (!(dock instanceof HTMLElement)) return 0
  const rect = dock.getBoundingClientRect()
  if (rect.height < 1) return 0
  let top = rect.top
  const fab = dock.querySelector('.tab-fab-bubble')
  if (fab instanceof HTMLElement) {
    const fabRect = fab.getBoundingClientRect()
    if (fabRect.height > 0) top = Math.min(top, fabRect.top)
  }
  const fromBottom = Math.max(0, window.innerHeight - top)
  // A dock still in document flow, not anchored, would shove the banner off screen.
  if (fromBottom < 48 || fromBottom > 200) return 0
  return fromBottom
}

/** Lift banner above Decanti bottom chrome (native UITabBar or HTML dock). */
function bannerBottomMarginPx(): number {
  const root = document.documentElement
  if (!root.classList.contains('native-app')) return 0
  const nativeTabBar = root.classList.contains('native-ios-tab-bar')
  // --safe-bottom keeps the env() text. iOS still reads it so the 49pt lift stays put.
  const declaredSafeBottom = nativeTabBar
    ? cssPx(getComputedStyle(root).getPropertyValue('--safe-bottom'))
    : 0
  return bannerMarginAboveDock({
    nativeTabBar,
    dockFromBottomPx: nativeTabBar ? 0 : measureDockFromBottomPx(),
    safeBottomPx: declaredSafeBottom,
  })
}

function bannerOptions(adId: string): BannerAdOptions {
  return {
    adId,
    adSize: BannerAdSize.ADAPTIVE_BANNER,
    position: BannerAdPosition.BOTTOM_CENTER,
    margin: bannerBottomMarginPx(),
    isTesting: false,
    // Google's SDK applies the choices it stored; this is no way round a missing consent.
    npa: false,
  }
}

/**
 * The consent that allows ads, or null for none. After a failed update or form
 * the SDK's last answer decides, as Google asks (#558).
 */
async function ensureConsent(start: number): Promise<AdConsentState | null> {
  setBannerAdDebug('consent', 'requesting')
  const updated = await updateAdConsent()
  if (!isCurrentStart(start)) return null
  let consent = await readAdConsent()
  if (!isCurrentStart(start)) return null
  // Screenshot builds tap nothing, so the form would cover every picture.
  if (updated && !SCREENSHOT_MODE && consent?.status === 'REQUIRED' && consent.isConsentFormAvailable) {
    setBannerAdDebug('consent', 'form')
    await showConsentForm()
    if (!isCurrentStart(start)) return null
    consent = await readAdConsent()
  }
  return consent?.canRequestAds ? consent : null
}

/**
 * iOS 14+: ask for App Tracking Transparency after the Google consent step,
 * unless that was refused. Without it AdMob can't use the device's ad id, so
 * iPhone banners stay non-personalized. iOS shows the system prompt once; later
 * calls are no-ops. Never blocks ads: a denial just means limited ads.
 */
async function ensureTrackingAuthorization(start: number, consent: AdConsentState): Promise<void> {
  // Screenshot builds tap nothing, so the prompt would cover every picture.
  if (nativePlatform() !== 'ios' || SCREENSHOT_MODE) return
  if (refusedStorage(consent)) {
    setBannerAdDebug('att', 'not asked: consent refused')
    return
  }
  try {
    const { status } = await withTimeout(AdMob.trackingAuthorizationStatus(), 5_000, 'ATT status')
    if (!isCurrentStart(start)) return
    setBannerAdDebug('att', status)
    if (status !== 'notDetermined') return
    await withTimeout(AdMob.requestTrackingAuthorization(), 120_000, 'ATT prompt')
    if (!isCurrentStart(start)) return
    const after = await AdMob.trackingAuthorizationStatus()
    if (!isCurrentStart(start)) return
    setBannerAdDebug('att', after.status)
  } catch (err) {
    if (!isCurrentStart(start)) return
    console.warn('AdMob banner: tracking authorization check failed (continuing)', err)
  }
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms))
}

/** Read the live bottom inset. Custom properties keep the `env()` text, so measure a probe. */
function measureSafeAreaBottomPx(): number {
  const probe = document.createElement('div')
  probe.style.cssText =
    'position:fixed;left:0;bottom:0;width:0;height:env(safe-area-inset-bottom,0px);pointer-events:none;visibility:hidden;'
  document.documentElement.appendChild(probe)
  const height = probe.getBoundingClientRect().height
  probe.remove()
  return height
}

function invalidateBannerChrome(): void {
  chromeGeneration += 1
  chromeWait = null
}

/**
 * On the first iOS paint the tab bar has not grown the safe area yet.
 * Showing then makes the banner sit in the old bottom slot until a later
 * reload moves it. Wait until that inset has settled before the first show.
 */
function waitForSettledBannerChrome(): Promise<void> {
  if (nativePlatform() === 'android') {
    return (async () => {
      const started = Date.now()
      while (Date.now() - started < 2500) {
        if (measureDockFromBottomPx() > 0) return
        await delay(50)
      }
    })()
  }
  if (nativePlatform() !== 'ios') {
    return new Promise((resolve) => requestAnimationFrame(() => resolve()))
  }
  const generation = chromeGeneration
  if (!chromeWait) {
    chromeWait = (async () => {
      const started = Date.now()
      let baseline: number | null = null
      let lastInset = Number.NaN
      let stableTicks = 0
      setBannerAdDebug('position', 'waiting for tab bar')
      while (chromeGeneration === generation) {
        const elapsedMs = Date.now() - started
        const nativeTabBar = document.documentElement.classList.contains('native-ios-tab-bar')
        const insetPx = measureSafeAreaBottomPx()
        if (baseline === null) baseline = insetPx
        stableTicks = insetPx === lastInset ? stableTicks + 1 : 0
        lastInset = insetPx
        if (
          isBannerChromeSettled({
            platform: 'ios',
            nativeTabBar,
            insetPx,
            baselineInsetPx: baseline,
            stableTicks,
            elapsedMs,
          })
        ) {
          setBannerAdDebug('position', `settled ${Math.round(insetPx)}px`)
          return
        }
        await delay(50)
      }
    })()
  }
  return chromeWait
}

function enqueueBannerPresent(task: () => Promise<void>): Promise<void> {
  const run = presentQueue.then(task, task)
  presentQueue = run.then(
    () => undefined,
    () => undefined,
  )
  return run
}

function armNativeLoadWatchdog(start: number, adId: string, ms = 8_000): void {
  if (loadWatchdogTimer) clearTimeout(loadWatchdogTimer)
  loadWatchdogTimer = setTimeout(() => {
    loadWatchdogTimer = null
    if (!isCurrentStart(start) || nativeBannerSized) return
    const margin = bannerBottomMarginPx()
    setBannerAdDebug('timeout', `retry BANNER m=${margin}`)
    presentedMargin = null
    lastPresentedSize = null
    void enqueueBannerPresent(() => presentBanner(start, adId, BannerAdSize.BANNER))
  }, ms)
}

async function presentBanner(
  start: number,
  adId: string,
  size = BannerAdSize.ADAPTIVE_BANNER,
): Promise<void> {
  if (!isCurrentStart(start)) return
  await waitForSettledBannerChrome()
  if (!isCurrentStart(start)) return
  const margin = bannerBottomMarginPx()
  if (presentedMargin === margin && activeAdUnitId === adId && lastPresentedSize === size) return
  // The only place that asks for an ad, so every retry and move is checked too.
  const consent = await readAdConsent()
  if (!isCurrentStart(start)) return
  if (!consent?.canRequestAds || review) {
    setBannerInset(0)
    return
  }
  activeAdUnitId = adId
  lastPresentedSize = size
  nativeBannerSized = false
  setPendingAdSlot()
  setBannerAdDebug('show', `${size} m=${margin}`)
  await AdMob.showBanner({ ...bannerOptions(adId), adSize: size })
  if (!isCurrentStart(start)) return
  presentedMargin = margin
  armNativeLoadWatchdog(start, adId)
}

async function tryTestBannerAfterProductionNoFill(start: number): Promise<void> {
  if (shouldUseTestAdUnits() || productionLoadFailed || !productionTestFallbackEnabled()) return
  const testId = googleTestBannerAdUnitId()
  if (!testId || !isCurrentStart(start)) return
  productionLoadFailed = true
  console.warn(
    'AdMob banner: production unit did not load — showing Google test banner so you can verify the pipeline.',
  )
  try {
    await AdMob.removeBanner()
    if (!isCurrentStart(start)) return
    presentedMargin = null
    lastPresentedSize = null
    await enqueueBannerPresent(() => presentBanner(start, testId))
  } catch (err) {
    console.warn('AdMob banner: test fallback failed', err)
  }
}

async function attachListeners(start: number): Promise<void> {
  const attached = await Promise.all([
    AdMob.addListener(BannerAdPluginEvents.SizeChanged, (size: AdMobBannerSize) => {
      if (!isCurrentStart(start)) return
      setBannerInset(size.height)
      if (size.height > 0) {
        nativeBannerSized = true
        if (loadWatchdogTimer) {
          clearTimeout(loadWatchdogTimer)
          loadWatchdogTimer = null
        }
        setBannerAdDebug('loaded', `${Math.round(size.height)}px`)
      }
    }),
    AdMob.addListener(BannerAdPluginEvents.Loaded, () => {
      if (!isCurrentStart(start)) return
      setBannerAdDebug('loaded', 'native creative')
      if (!nativeBannerSized) {
        setBannerInset(PROVISIONAL_BANNER_HEIGHT_PX)
      }
    }),
    AdMob.addListener(BannerAdPluginEvents.FailedToLoad, (err) => {
      if (!isCurrentStart(start)) return
      const message =
        typeof err === 'object' && err && 'message' in err
          ? String((err as { message?: string }).message)
          : String(err)
      console.warn('AdMob banner failed to load', err)
      nativeBannerSized = false
      const short = message.replace(/\s*<https?:\/\/[^>]+>/g, '').slice(0, 72)
      setBannerAdDebug('failed', `${short} (${adUnitModeLabel()})`)
      if (shouldUseTestAdUnits()) {
        setPendingAdSlot()
      } else if (isAdAccountOrSetupBlock(message)) {
        setBannerInset(0)
      } else {
        setPendingAdSlot()
      }
      void tryTestBannerAfterProductionNoFill(start)
    }),
  ])
  if (isCurrentStart(start)) listeners = attached
  else await Promise.all(attached.map((h) => h.remove()))
}

async function detachListeners(): Promise<void> {
  // Let go of them before waiting: a new start may attach its own meanwhile.
  const attached = listeners
  listeners = []
  await Promise.all(attached.map((h) => h.remove()))
}

/** Show adaptive bottom banner for signed-in free users on native builds. */
export async function startBannerAds(): Promise<void> {
  if (!isNativeApp() || nativePlatform() === 'web') {
    setBannerAdDebug('skipped', 'not native')
    return
  }
  wanted = true
  if (running) return

  const adId = bannerAdUnitId()
  if (!adId) {
    setBannerAdDebug('skipped', 'no ad unit id')
    console.warn('AdMob banner: no ad unit id (set VITE_ADMOB_* or use test mode)')
    return
  }

  if (!Capacitor.isPluginAvailable('AdMob')) {
    setBannerAdDebug('error', 'AdMob plugin missing in binary')
    console.warn('AdMob banner: Capacitor plugin not available')
    return
  }

  running = true
  const start = ++latestStart
  productionLoadFailed = false
  nativeBannerSized = false
  presentedMargin = null
  lastPresentedSize = null
  activeAdUnitId = adId
  setBannerAdDebug('starting', `unit …${adId.slice(-10)}`)
  console.info('AdMob banner: starting', {
    adUnitTail: adId.slice(-12),
    testMode: shouldUseTestAdUnits(),
  })

  try {
    await attachListeners(start)
    if (!isCurrentStart(start)) return

    const consent = await ensureConsent(start)
    if (!isCurrentStart(start)) return
    if (!consent) {
      setBannerAdDebug('blocked', 'consent')
      running = false
      activeAdUnitId = null
      await detachListeners()
      return
    }

    await ensureTrackingAuthorization(start, consent)
    if (!isCurrentStart(start)) return

    setBannerAdDebug('init', 'sdk')
    await withTimeout(
      AdMob.initialize({
        initializeForTesting: shouldUseTestAdUnits(),
      }),
      15_000,
      'AdMob.initialize',
    )
    if (!isCurrentStart(start)) return
    readyStart = start

    try {
      await enqueueBannerPresent(() => presentBanner(start, adId))
    } catch (firstErr) {
      if (!isCurrentStart(start)) return
      if (shouldUseTestAdUnits() && nativePlatform() === 'ios') {
        console.warn('AdMob adaptive banner failed, retrying BANNER at the settled margin', firstErr)
        setBannerAdDebug('retry', 'BANNER settled margin')
        presentedMargin = null
        lastPresentedSize = null
        await AdMob.removeBanner()
        await enqueueBannerPresent(() => presentBanner(start, adId, BannerAdSize.BANNER))
      } else {
        throw firstErr
      }
    }
    if (!isCurrentStart(start)) return
    setBannerAdDebug('requested', 'awaiting native load')
  } catch (err) {
    if (!isCurrentStart(start)) return
    const message = err instanceof Error ? err.message : String(err)
    setBannerAdDebug('error', message.slice(0, 72))
    console.warn('AdMob banner failed to start', err)
    running = false
    activeAdUnitId = null
    if (shouldUseTestAdUnits()) setPendingAdSlot()
    else setBannerInset(0)
    await detachListeners()
  }
}

export async function stopBannerAds(): Promise<void> {
  if (!isNativeApp()) return
  wanted = false
  await takeBannerDown()
}

// The answer can come with a banner already up on the last session's: after the
// time limit, or from the check that the row in More repeats (#558).
onAdConsentChecked((consent) => {
  // Before that, the start reads the consent for itself.
  if (!running || readyStart !== latestStart || consent?.canRequestAds) return
  void takeBannerDown()
  setBannerAdDebug('blocked', 'consent')
})

/** Removes the banner and ends the start behind it, so nothing more is asked for. */
async function takeBannerDown(): Promise<void> {
  running = false
  invalidateBannerChrome()
  if (refreshMarginTimer) {
    clearTimeout(refreshMarginTimer)
    refreshMarginTimer = null
  }
  if (loadWatchdogTimer) {
    clearTimeout(loadWatchdogTimer)
    loadWatchdogTimer = null
  }
  setBannerAdDebug('stopped')
  setBannerInset(0)
  activeAdUnitId = null
  productionLoadFailed = false
  nativeBannerSized = false
  presentedMargin = null
  lastPresentedSize = null
  // Last, with nothing written after the wait: a new start may already be under way by then.
  await Promise.allSettled([AdMob.removeBanner(), detachListeners()])
}

/**
 * Re-show the banner only when the bottom margin changed.
 * A same-margin reload is what flashed the old position on cold start.
 * Does nothing until the current start is ready: asking then would go out before consent,
 * and an iPhone never answers it. The first banner measures its own position.
 */
export async function refreshBannerMargin(force = false): Promise<void> {
  if (!running || readyStart !== latestStart) return
  if (!force && !nativeBannerSized && presentedMargin === null) return
  const start = latestStart
  const adId = activeAdUnitId ?? bannerAdUnitId()
  if (!adId) return

  if (refreshMarginTimer) clearTimeout(refreshMarginTimer)
  refreshMarginTimer = setTimeout(() => {
    refreshMarginTimer = null
    void enqueueBannerPresent(async () => {
      if (!isCurrentStart(start)) return
      await waitForSettledBannerChrome()
      if (!isCurrentStart(start)) return
      const margin = bannerBottomMarginPx()
      if (presentedMargin === margin) return
      if (!force && !nativeBannerSized) return
      try {
        await AdMob.removeBanner()
        if (!isCurrentStart(start)) return
        presentedMargin = null
        lastPresentedSize = null
        await presentBanner(start, adId)
      } catch {
        // ignore
      }
    })
  }, 350)
}

function setReview(next: typeof review): void {
  review = next
  for (const listener of reviewListeners) listener()
}

/** Ends a review that opened nothing. An error is said only where the row is. */
function abandonReview(err?: unknown): void {
  setReview(null)
  if (err !== undefined && choicesRowShown) {
    if (isNetworkError(err)) showToast(NEEDS_CONNECTION)
    else showError("Couldn't open privacy choices. Try again.", err)
  }
  // Brings back a banner that was held back meanwhile. One still in place stays as it is.
  void refreshBannerMargin(true)
}

/**
 * Google's form covers the app while it is open, however long someone reads it,
 * and nothing says when it opens. So time alone can't tell that it failed, but a
 * tap that reaches the app after the limit does.
 */
function watchForNoForm(mine: NonNullable<typeof review>): () => void {
  // After the tap itself, which may have left More.
  const onTap = () => void window.setTimeout(() => {
    if (review === mine) abandonReview(new Error('The privacy form never opened'))
  }, 0)
  const timer = window.setTimeout(() => {
    mine.overdue = true
    window.addEventListener('click', onTap)
  }, PRIVACY_FORM_LIMIT_MS)
  return () => {
    window.clearTimeout(timer)
    window.removeEventListener('click', onTap)
  }
}

/**
 * More > Ad privacy choices: Google's form to review or withdraw consent. Then
 * the banner, where there is one, starts again so the new choice applies at once.
 */
export async function reviewAdPrivacyChoices(): Promise<void> {
  if (review) return
  const mine = { formAsked: false, overdue: false }
  setReview(mine)
  /** Not called off or given up. */
  const current = () => review === mine
  let stopWatching = () => {}
  try {
    // The form needs an update this session. Offline that can only fail, slowly.
    if (navigator.onLine !== false) await updateAdConsent()
    // They left More meanwhile.
    if (!current()) return
    mine.formAsked = true
    const closed = AdMob.showPrivacyOptionsForm()
    stopWatching = watchForNoForm(mine)
    await closed
  } catch (err) {
    if (current()) abandonReview(err)
    return
  } finally {
    stopWatching()
  }
  // Also when it was given up and then answered after all: the choice counts.
  if (current()) setReview(null)
  await readAdConsent()
  if (!wanted) return
  void stopBannerAds()
  await startBannerAds()
}

/**
 * The menu with the row is on screen, until the returned function is called.
 * Leaving calls the form off, unless Google was already asked for it: nothing
 * can take that back, but then no message shows over another screen.
 */
export function showAdPrivacyRow(): () => void {
  choicesRowShown = true
  return () => {
    choicesRowShown = false
    if (review && (!review.formAsked || review.overdue)) abandonReview()
  }
}

const subscribeToReview = (listener: () => void) => {
  reviewListeners.add(listener)
  return () => void reviewListeners.delete(listener)
}

export const adPrivacyChoicesOpening = () => review !== null

/** Whether Google's privacy form is on its way, or open. */
export function useAdPrivacyChoicesOpening(): boolean {
  return useSyncExternalStore(subscribeToReview, adPrivacyChoicesOpening)
}
