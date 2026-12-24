import type { AdmobConsentDebugGeography, AdmobConsentRequestOptions } from '@capacitor-community/admob'
import { Capacitor } from '@capacitor/core'

/** Google sample banner units — safe for development; replace via env for production. */
/** Must match https://developers.google.com/admob/ios/test-ads (publisher 3940256099942544). */
const TEST_BANNER_IOS = 'ca-app-pub-3940256099942544/2934735716'
const TEST_BANNER_ANDROID = 'ca-app-pub-3940256099942544/6300978111'

/** Decanti production banner units (AdMob console). */
const PRODUCTION_BANNER_IOS = 'ca-app-pub-5228268438882570/1899228305'
const PRODUCTION_BANNER_ANDROID = 'ca-app-pub-5228268438882570/1149253411'

function envString(key: string): string {
  const value = import.meta.env[key]
  return typeof value === 'string' ? value.trim() : ''
}

function envFlag(key: string): boolean {
  const value = import.meta.env[key]
  return value === 'true' || value === '1'
}

/** Default true until you set VITE_ADMOB_TEST_MODE=false for production units. */
const useTestAds = import.meta.env.VITE_ADMOB_TEST_MODE !== 'false'

/** When true, banners show for Pro (for QA). Production should leave this unset. */
export function adsShowForPro(): boolean {
  return envFlag('VITE_ADMOB_SHOW_FOR_PRO')
}

/** When production fill fails, show Google test banner (QA only). Off by default for real revenue builds. */
export function productionTestFallbackEnabled(): boolean {
  return envFlag('VITE_ADMOB_PRODUCTION_TEST_FALLBACK')
}

/** TestFlight QA chip only — off in App Store release builds. */
export function adsDebugProbeEnabled(): boolean {
  return envFlag('VITE_ADMOB_DEBUG_PROBE')
}

export function shouldUseTestAdUnits(): boolean {
  return useTestAds
}

/** The plugin's AdmobConsentDebugGeography: EEA, a regulated US state, and anywhere else. */
const CONSENT_GEOGRAPHIES: Record<string, AdmobConsentDebugGeography> = { eea: 1, us: 3, other: 4 }

/**
 * QA only: pretend to be somewhere Google's consent form applies, on the listed
 * test devices. Builds with real ad units, which is every release, ignore both.
 */
export function consentDebugOptions(): AdmobConsentRequestOptions {
  if (!useTestAds) return {}
  const debugGeography = CONSENT_GEOGRAPHIES[envString('VITE_ADMOB_CONSENT_GEOGRAPHY').toLowerCase()]
  if (debugGeography === undefined) return {}
  const testDeviceIdentifiers = envString('VITE_ADMOB_CONSENT_TEST_DEVICES')
    .split(',')
    .map((id) => id.trim())
    .filter(Boolean)
  return { debugGeography, testDeviceIdentifiers }
}

/** Shown on the TestFlight ad probe so testers know which unit class failed. */
export function adUnitModeLabel(): 'test' | 'prod' {
  return useTestAds ? 'test' : 'prod'
}

/** Baked `VITE_ADMOB_TEST_MODE` from CI (undefined = default test). */
export function bundledAdMobTestModeEnv(): string {
  const raw = import.meta.env.VITE_ADMOB_TEST_MODE
  if (raw === undefined || raw === '') return 'default→test'
  if (raw === 'false') return 'off'
  return String(raw)
}

/** Google demo units — use when production has no fill during AdMob app setup. */
export function googleTestBannerAdUnitId(): string | null {
  const platform = Capacitor.getPlatform()
  if (platform === 'ios') return TEST_BANNER_IOS
  if (platform === 'android') return TEST_BANNER_ANDROID
  return null
}

export function bannerAdUnitId(): string | null {
  const platform = Capacitor.getPlatform()
  if (platform !== 'ios' && platform !== 'android') return null

  if (useTestAds) {
    return googleTestBannerAdUnitId()
  }

  const fromEnv =
    platform === 'ios' ? envString('VITE_ADMOB_BANNER_IOS') : envString('VITE_ADMOB_BANNER_ANDROID')
  if (fromEnv) return fromEnv
  return platform === 'ios' ? PRODUCTION_BANNER_IOS : PRODUCTION_BANNER_ANDROID
}

/** Whether ads may run for this subscriber state. */
export function adsEnabledForUser(isPro: boolean): boolean {
  if (!isPro) return true
  return adsShowForPro()
}

/**
 * Ads eligibility using the server profile. Until it answers (loading, or no
 * signal), the plan saved for this account decides, so a member sees no ads
 * and a free account's banners can start.
 */
export function adsEnabledForAccount(options: {
  signedIn: boolean
  profileLoaded: boolean
  /** Undefined: no profile to ask. */
  profileIsPro: boolean | undefined
  localPro: boolean
}): boolean {
  // TestFlight / QA: always attempt ads when using Google test units (ignores stale Pro).
  if (shouldUseTestAdUnits()) return true
  if (adsShowForPro()) return true
  if (options.signedIn && options.profileLoaded && options.profileIsPro !== undefined) {
    return !options.profileIsPro
  }
  return adsEnabledForUser(options.localPro)
}
