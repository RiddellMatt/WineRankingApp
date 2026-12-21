/**
 * Product analytics (PostHog). Off unless VITE_POSTHOG_KEY is set, and the
 * SDK is loaded lazily so it never slows the first paint.
 *
 * Privacy: no autocapture, no session recording, no email or wine text.
 * Crashes are reported with their error message and stack trace.
 * People are identified by their Supabase user id only. A person can opt out
 * in Settings; that stops every event on this device.
 */
import type { PostHog } from 'posthog-js'
import { isNativeApp, nativePlatform } from './platform'

export type PaywallSource =
  | 'cellar_full'
  | 'cellar_limit_banner'
  | 'cellar_counter'
  | 'wishlist_full'
  | 'wishlist_limit_banner'
  | 'wishlist_from_menu'
  | 'menu_scan'
  | 'insights'
  | 'export'
  | 'import'
  | 'history_import'
  | 'label_scan'
  | 'shelf_scan'
  | 'tasting_tags'
  | 'predicted_score'
  | 'checkout_return'
  | 'settings'
  | 'other'

/** How a wine got into the cellar or wishlist. */
export type WineAddMethod =
  | 'manual'
  | 'label_scan'
  | 'from_wishlist'
  | 'menu'
  | 'friend'

export type AnalyticsEvent =
  | { name: 'app_opened'; props?: Record<string, never> }
  | { name: 'signed_up'; props: { method: string; referred: boolean } }
  | { name: 'signed_in'; props: { method: string } }
  | { name: 'guest_saved'; props: { method: string } }
  | { name: 'password_reset_requested'; props?: Record<string, never> }
  | { name: 'password_reset_code_verified'; props?: Record<string, never> }
  | { name: 'password_reset_completed'; props?: Record<string, never> }
  | { name: 'confirmation_email_resent'; props?: Record<string, never> }
  | {
      name: 'wine_added'
      props: {
        status: 'tried' | 'wishlist'
        tried_count: number
        rated: boolean
        pro: boolean
        method: WineAddMethod
      }
    }
  | { name: 'free_limit_reached'; props: { kind: 'cellar' | 'wishlist' } }
  | { name: 'pour_logged'; props: { times: number; source: 'details' } }
  | { name: 'how_was_it_opened'; props: Record<string, never> }
  | { name: 'paywall_viewed'; props: { source: PaywallSource } }
  | {
      name: 'checkout_started'
      props: { plan: string; store: string; source?: PaywallSource; trial?: boolean }
    }
  | {
      name: 'purchase_completed'
      props: { plan?: string; store: string; source?: PaywallSource; trial?: boolean }
    }
  | { name: 'purchase_failed'; props: { plan: string; store: string; reason: string } }
  | { name: 'purchase_restored'; props: { store: string } }
  | { name: 'promo_redeemed'; props?: Record<string, never> }
  | {
      name: 'menu_scan_completed'
      props: { pro: boolean; wines_found: number; free_remaining: number | null }
    }
  | { name: 'menu_scan_failed'; props: { reason: string } }
  | {
      name: 'shelf_scan_completed'
      props: { pro: boolean; wines_found: number; more_photos: boolean; free_remaining: number | null }
    }
  | { name: 'shelf_scan_failed'; props: { reason: string } }
  | { name: 'label_scan_completed'; props: { pro: boolean } }
  | { name: 'scan_fallback_basic'; props: { kind: 'menu' | 'label' } }
  | { name: 'wine_shared'; props: { context: string } }
  | { name: 'invite_shared'; props?: Record<string, never> }
  | { name: 'friend_request_sent'; props?: Record<string, never> }
  | { name: 'friend_added'; props: { friends: number } }
  | { name: 'push_opened'; props: { kind: string } }
  | { name: 'review_prompt_shown'; props: { rated_count: number } }
  | { name: 'taste_quiz_started'; props: { retake: boolean } }
  | { name: 'taste_quiz_step'; props: { step: string } }
  | { name: 'taste_quiz_skipped'; props: { step: string } }
  | { name: 'taste_quiz_completed'; props: { retake: boolean; grapes_rated: number } }
  | { name: 'taste_quiz_shared'; props?: Record<string, never> }
  | { name: 'user_intent_set'; props: { intent: string; retake: boolean; position: number } }
  | {
      name: 'ranking_preference_set'
      props: { preference: string; source: 'quiz' | 'prompt' | 'settings' }
    }
  | { name: 'ranking_preference_prompt_shown'; props: { rated_count: number; reasked: boolean } }
  | { name: 'ranking_preference_prompt_dismissed'; props: { rated_count: number } }
  | { name: 'year_recap_opened'; props: { source: 'profile' | 'cellar_banner'; year: number } }
  | { name: 'year_recap_shared'; props: { format: 'story' | 'post' } }
  | { name: 'history_import_opened'; props: { source: 'settings' | 'empty_cellar' } }
  | { name: 'history_import_failed'; props: { reason: string } }
  | {
      name: 'history_import_previewed'
      props: { source: string; wines: number; unrated: number; duplicates: number }
    }
  | { name: 'top_list_shared'; props: { count: number; linked: boolean } }
  | { name: 'loved_wines_opened'; props: Record<string, never> }
  | { name: 'loved_wines_added'; props: { count: number; signed_in: boolean } }
  | { name: 'history_import_completed'; props: { source: string; imported: number; held_back: number; pro: boolean } }

const OPT_OUT_KEY = 'decanti.analyticsOptOut'
const SIGNED_UP_KEY = 'decanti.analyticsSignedUp'
const LAST_USER_KEY = 'decanti.analyticsLastUser'

type QueuedCall = (client: PostHog) => void

let client: PostHog | null = null
let loading: Promise<PostHog | null> | null = null
const queue: QueuedCall[] = []

function apiKey(): string | undefined {
  const key = (import.meta.env.VITE_POSTHOG_KEY as string | undefined)?.trim()
  return key || undefined
}

function apiHost(): string {
  return (
    (import.meta.env.VITE_POSTHOG_HOST as string | undefined)?.trim() || 'https://us.i.posthog.com'
  )
}

export function isAnalyticsConfigured(): boolean {
  return Boolean(apiKey())
}

export function isAnalyticsOptedOut(): boolean {
  try {
    return localStorage.getItem(OPT_OUT_KEY) === '1'
  } catch {
    return false
  }
}

export function setAnalyticsOptOut(optOut: boolean): void {
  try {
    if (optOut) localStorage.setItem(OPT_OUT_KEY, '1')
    else localStorage.removeItem(OPT_OUT_KEY)
  } catch {
    // Storage blocked; the in-memory client still follows the choice below.
  }
  if (optOut) {
    queue.length = 0
    client?.opt_out_capturing()
  } else {
    client?.opt_in_capturing()
    void ensureLoaded()
  }
}

/** Report an error caught by the app (for example a render crash). */
export function captureError(error: unknown, context?: Record<string, string | number | boolean>): void {
  withClient((ph) => {
    ph.captureException(error, { platform: nativePlatform(), ...context })
  })
}

function enabled(): boolean {
  return isAnalyticsConfigured() && !isAnalyticsOptedOut()
}

async function ensureLoaded(): Promise<PostHog | null> {
  if (client) return client
  if (!enabled()) return null
  if (loading) return loading
  loading = (async () => {
    try {
      const { default: posthog } = await import('posthog-js')
      posthog.init(apiKey()!, {
        api_host: apiHost(),
        autocapture: false,
        capture_pageview: false,
        capture_pageleave: false,
        disable_session_recording: true,
        person_profiles: 'identified_only',
        persistence: 'localStorage',
        // Uncaught errors and promise rejections go to PostHog error tracking,
        // so crashes in the field show up before reviews do.
        capture_exceptions: true,
      })
      posthog.register({
        platform: nativePlatform(),
        // Dev builds and the preview server; filtered out of launch numbers.
        app_env: import.meta.env.DEV ? 'dev' : 'release',
        ...(await appVersion()),
      })
      client = posthog
      for (const call of queue.splice(0)) call(posthog)
      return posthog
    } catch (err) {
      console.warn('Analytics failed to load:', err)
      loading = null
      return null
    }
  })()
  return loading
}

/** Version and build from the store build, so releases can be compared. */
async function appVersion(): Promise<{ app_version: string; app_build: string }> {
  if (!isNativeApp()) return { app_version: 'web', app_build: 'web' }
  try {
    const { App } = await import('@capacitor/app')
    const info = await App.getInfo()
    return { app_version: info.version, app_build: info.build }
  } catch {
    return { app_version: 'unknown', app_build: 'unknown' }
  }
}

function withClient(call: QueuedCall): void {
  if (!enabled()) return
  if (client) {
    call(client)
    return
  }
  queue.push(call)
  void ensureLoaded()
}

/** Start analytics and record an app open. Safe to call when unconfigured. */
export function initAnalytics(): void {
  if (!enabled()) return
  track({ name: 'app_opened' })
}

let currentPaywallSource: PaywallSource | undefined

/** Remembers what opened Pro so a later purchase can credit it. */
export function notePaywallSource(source: PaywallSource): void {
  currentPaywallSource = source
}

export function lastPaywallSource(): PaywallSource | undefined {
  return currentPaywallSource
}

export function track(event: AnalyticsEvent): void {
  withClient((ph) => ph.capture(event.name, event.props ?? {}))
}

/**
 * Tie events to the signed-in account. `createdAt` lets us record a sign-up
 * once, including Google and Apple sign-ups that never pass through a form.
 * A returning account that is new to this device records `signed_in` instead.
 */
export function identifyUser(
  userId: string,
  info: { createdAt?: string; method?: string; pro?: boolean; referred?: boolean } = {},
): void {
  withClient((ph) => {
    ph.identify(userId, info.pro === undefined ? undefined : { pro: info.pro })
  })
  const method = info.method || 'email'
  const kind = accountEventKind({
    userId,
    createdAt: info.createdAt,
    now: Date.now(),
    signedUpUser: readKey(SIGNED_UP_KEY),
    lastUser: readKey(LAST_USER_KEY),
  })
  writeKey(LAST_USER_KEY, userId)
  if (kind === 'signed_up') {
    track({ name: 'signed_up', props: { method, referred: Boolean(info.referred) } })
    writeKey(SIGNED_UP_KEY, userId)
  } else if (kind === 'signed_in') {
    track({ name: 'signed_in', props: { method } })
  }
}

/** An account counts as new for this long after it is created. */
export const SIGNED_UP_WINDOW_MS = 10 * 60 * 1000

/**
 * Which account event a session start records: `signed_up` once for an
 * account created in the last 10 minutes, `signed_in` when a returning account
 * is new to this device, and nothing for a session restore on app start.
 * `signed_up` with `app_env = release` is the 500-user target, so keep this
 * in step with scripts/analytics-events.test.ts.
 */
export function accountEventKind(input: {
  userId: string
  createdAt?: string
  now: number
  /** The account this device last recorded `signed_up` for. */
  signedUpUser: string | null
  /** The account this device last identified. */
  lastUser: string | null
}): 'signed_up' | 'signed_in' | null {
  const created = input.createdAt ? Date.parse(input.createdAt) : NaN
  const isNew = Number.isFinite(created) && input.now - created < SIGNED_UP_WINDOW_MS
  if (isNew) return input.signedUpUser === input.userId ? null : 'signed_up'
  return input.lastUser === input.userId ? null : 'signed_in'
}

function readKey(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

function writeKey(key: string, value: string): void {
  try {
    localStorage.setItem(key, value)
  } catch {
    // Ignore; worst case an event is counted twice or skipped.
  }
}

export function setUserProperties(props: Record<string, string | number | boolean>): void {
  withClient((ph) => ph.setPersonProperties(props))
}

export function resetAnalyticsUser(): void {
  try {
    localStorage.removeItem(LAST_USER_KEY)
  } catch {
    // Ignore.
  }
  withClient((ph) => ph.reset())
}
