/**
 * Product analytics (PostHog). Off unless VITE_POSTHOG_KEY is set, and the
 * SDK is loaded lazily so it never slows the first paint.
 *
 * Privacy: no autocapture, no session recording, no email or wine text.
 * Crashes are reported with their error message and stack trace.
 * People are identified by their Supabase user id only. A person can opt out
 * in Settings; that stops every event on this device.
 * Test accounts (testdecanti addresses) are tagged `$internal_or_test_user`
 * on the device; the email itself is never sent (#397).
 * Where the install came from (ad campaign or link) is a person property (#538).
 */
import type { PostHog } from 'posthog-js'
import type { EmailCodeFlow } from './emailCode'
import { installSource } from './installSource'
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
  | { name: 'update_required_shown'; props?: Record<string, never> }
  | { name: 'update_store_tapped'; props?: Record<string, never> }
  | { name: 'signed_up'; props: { method: string; referred: boolean } }
  | { name: 'signed_in'; props: { method: string } }
  | { name: 'guest_saved'; props: { method: string } }
  | { name: 'password_reset_requested'; props?: Record<string, never> }
  | { name: 'password_reset_code_verified'; props?: Record<string, never> }
  | { name: 'password_reset_completed'; props?: Record<string, never> }
  | { name: 'email_code_sent'; props: { flow: EmailCodeFlow } }
  | { name: 'email_code_verified'; props: { flow: EmailCodeFlow } }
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
  | {
      name: 'scan_returned'
      props: {
        kind: 'menu' | 'shelf' | 'label'
        reason: string
        result: 'returned' | 'already' | 'none' | 'cap' | 'failed'
        late: boolean
      }
    }
  | {
      name: 'ai_scan_consent'
      props: { choice: 'allow' | 'decline'; from: 'sheet' | 'settings'; kind?: 'menu' | 'shelf' | 'label' }
    }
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
  | { name: 'history_import_opened'; props: { source: 'settings' | 'empty_cellar' | 'shared_file' } }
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
/** Written by builds before #396; read only, so an upgrade does not count the account twice. */
const LEGACY_SIGNED_UP_KEY = 'decanti.analyticsSignedUp'
const LAST_USER_KEY = 'decanti.analyticsLastUser'
/** The account whose sign-up claim this device has settled (won or lost). */
const CLAIMED_KEY = 'decanti.analyticsClaimedUser'

type QueuedCall = (client: PostHog) => void

let client: PostHog | null = null
let loading: Promise<PostHog | null> | null = null
const queue: QueuedCall[] = []
/** The account identified now; cleared on sign-out. A claim that resolves for anyone else is dropped. */
let activeUserId: string | null = null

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

/** Sent with every event: platform, dev or release, version and build. */
let buildLabels: Record<string, string> = {}

/**
 * PostHog's reset() also clears the labels set with register(), so they are set
 * again. Without them, an account created after a sign-out had no `app_env` and
 * did not count as a release sign-up until the app was restarted (#393).
 */
export function resetKeepingLabels(
  ph: Pick<PostHog, 'reset' | 'register'>,
  labels: Record<string, string>,
): void {
  ph.reset()
  ph.register(labels)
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
      buildLabels = {
        platform: nativePlatform(),
        // Dev builds and the preview server; filtered out of launch numbers.
        app_env: import.meta.env.DEV ? 'dev' : 'release',
        ...(await appVersion()),
      }
      posthog.register(buildLabels)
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
  // Early, so the answer is usually in before anyone signs up.
  void installSource.ready()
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

/** Server answer to "may this device send `signed_up` for the account?" */
export type SignupClaim = 'won' | 'lost' | 'error'

/**
 * Tie events to the signed-in account and record `signed_up` or `signed_in`.
 * `claimSignup` asks the server (`claim_signup_event`) whether this session
 * sends the account's one `signed_up`; it resolves true for exactly one
 * caller per account, false once claimed, and null or a rejection when it
 * could not be decided (offline, no profile row yet).
 */
export function identifyUser(
  userId: string,
  info: {
    method?: string
    pro?: boolean
    referred?: boolean
    /** Read on the device to spot test accounts; never sent. */
    email?: string | null
    claimSignup?: () => Promise<boolean | null>
  } = {},
): void {
  activeUserId = userId
  // Worked out here so the closure below never holds the email.
  const props = identifyProperties({ pro: info.pro, email: info.email })
  withClient((ph) => {
    // Queued before the claim below, so a test person carries the tag when
    // `signed_up` is captured (the project uses person-on-events).
    ph.identify(userId, props)
  })
  // Nothing could be sent without PostHog, so leave the claim for a build that can.
  if (!isAnalyticsConfigured() || !info.claimSignup) return
  if (readKey(CLAIMED_KEY) === userId) {
    // This device already settled the claim for this account: a session restore.
    void recordInstallSource(userId)
    return
  }
  void recordAccountEvent({
    userId,
    method: info.method || 'email',
    referred: Boolean(info.referred),
    claimSignup: info.claimSignup,
    send: (event) => {
      if (event.name === 'signed_up') noteFirstInstall(userId)
      track(event)
    },
    isCurrent: () => activeUserId === userId,
  }).then(() => {
    // An undecided claim may still be won here or on another phone: say nothing yet.
    if (readKey(CLAIMED_KEY) === userId) return recordInstallSource(userId)
  })
}

/**
 * Just before `signed_up`, with whatever is known by now, so the event never
 * goes out without an `install_source` and never waits for one.
 */
function noteFirstInstall(userId: string): void {
  if (!enabled()) return
  installSource.markFirstInstall(userId)
  sendInstallSource(userId)
}

/**
 * Puts the store's answer on the person once there is one. PostHog copies person
 * properties onto each event as it arrives, so later events carry it, including
 * `purchase_completed` and the server's `trial_started`.
 */
async function recordInstallSource(userId: string): Promise<void> {
  if (!enabled()) return
  await installSource.ready()
  if (activeUserId === userId) sendInstallSource(userId)
}

/** posthog-js drops an update that repeats the last one. */
function sendInstallSource(userId: string): void {
  const update = installSource.personUpdate(userId)
  if (!update) return
  withClient((ph) =>
    'set' in update ? ph.setPersonProperties(update.set) : ph.setPersonProperties(undefined, update.setOnce),
  )
}

/**
 * Decanti's own test accounts: testdecanti@gmail.com and every
 * testdecanti+<suffix>@gmail.com, any letter case (#397, approved by Matt
 * 2026-12-21), and testdecanti.<number>@gmail.com (Matt, 2026-12-24). PostHog's "Internal / Test users" cohort, and so the launch
 * dashboard's test-account filter, keys on the property this sets.
 */
const TEST_ACCOUNT_EMAIL = /^testdecanti(\+[^@]*|\.\d+)?@gmail\.com$/i

export function isTestAccountEmail(email: string | null | undefined): boolean {
  return typeof email === 'string' && TEST_ACCOUNT_EMAIL.test(email.trim())
}

/**
 * Person properties for the identify call. Only `pro` (when known) and, for
 * test accounts only, `$internal_or_test_user: true`. Never the email.
 */
export function identifyProperties(input: {
  pro?: boolean
  email?: string | null
}): Record<string, boolean> | undefined {
  const props: Record<string, boolean> = {}
  if (input.pro !== undefined) props.pro = input.pro
  if (isTestAccountEmail(input.email)) props.$internal_or_test_user = true
  return Object.keys(props).length ? props : undefined
}

/**
 * Asks the server for the account's sign-up claim, then records the event and
 * remembers the account on this device. Exported for tests; the app goes
 * through identifyUser.
 */
export async function recordAccountEvent(input: {
  userId: string
  method: string
  referred: boolean
  claimSignup: () => Promise<boolean | null>
  send: (event: AnalyticsEvent) => void
  /**
   * False when the person signed out or switched while the claim was in
   * flight. The claim is already spent server-side, but the event and the
   * device keys must not land on whoever is identified now.
   */
  isCurrent?: () => boolean
}): Promise<'signed_up' | 'signed_in' | null> {
  const { userId, method, referred } = input
  const claim = await settleClaim(userId, input.claimSignup)
  if (input.isCurrent && !input.isCurrent()) return null
  const { event, remember } = accountEvent({
    userId,
    claim,
    lastUser: readKey(LAST_USER_KEY),
    legacySignedUpUser: readKey(LEGACY_SIGNED_UP_KEY),
  })
  if (remember) {
    // A second request that shared this claim finds the device already settled.
    if (readKey(CLAIMED_KEY) === userId) return null
    writeKey(LAST_USER_KEY, userId)
    writeKey(CLAIMED_KEY, userId)
  }
  if (event === 'signed_up') input.send({ name: 'signed_up', props: { method, referred } })
  else if (event === 'signed_in') input.send({ name: 'signed_in', props: { method } })
  return event
}

/** One claim request per account at a time; the session can change twice in a row. */
const pendingClaims = new Map<string, Promise<SignupClaim>>()

function settleClaim(userId: string, claimSignup: () => Promise<boolean | null>): Promise<SignupClaim> {
  const pending = pendingClaims.get(userId)
  if (pending) return pending
  const request = claimSignup()
    .then((result): SignupClaim => (result === true ? 'won' : result === false ? 'lost' : 'error'))
    .catch((): SignupClaim => 'error')
    .finally(() => pendingClaims.delete(userId))
  pendingClaims.set(userId, request)
  return request
}

/**
 * Which account event a session start records, from the server's claim.
 * The phone's clock and the account's age are deliberately not inputs (#396):
 * the server decides newness. `signed_up` with `app_env = release` is the
 * 500-user target, so keep this in step with scripts/analytics-events.test.ts.
 *
 * - won: `signed_up`, unless this device already sent it for the account
 *   under the old 10-minute rule (the legacy flag), then nothing.
 * - lost: `signed_in` when the account is new to this device, else nothing.
 * - error: nothing, and the device is not marked, so the next session asks again.
 */
export function accountEvent(input: {
  userId: string
  claim: SignupClaim
  /** The account this device last identified. */
  lastUser: string | null
  /** The account an older build last recorded `signed_up` for on this device. */
  legacySignedUpUser: string | null
}): { event: 'signed_up' | 'signed_in' | null; remember: boolean } {
  if (input.claim === 'error') return { event: null, remember: false }
  if (input.claim === 'won') {
    return { event: input.legacySignedUpUser === input.userId ? null : 'signed_up', remember: true }
  }
  return { event: input.lastUser === input.userId ? null : 'signed_in', remember: true }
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

function removeKey(key: string): void {
  try {
    localStorage.removeItem(key)
  } catch {
    // Ignore.
  }
}

export function setUserProperties(props: Record<string, string | number | boolean>): void {
  withClient((ph) => ph.setPersonProperties(props))
}

/** What this phone noted about one account, once it is deleted. Another account's notes stay (#768). */
export function forgetAnalyticsAccount(userId: string): void {
  installSource.forgetAccount(userId)
  for (const key of [LAST_USER_KEY, CLAIMED_KEY, LEGACY_SIGNED_UP_KEY]) {
    if (readKey(key) === userId) removeKey(key)
  }
}

/** `accountDeleted`: `forgetAnalyticsAccount` has dropped its notes, and any left are another account's. */
export function resetAnalyticsUser(accountDeleted = false): void {
  activeUserId = null
  if (!accountDeleted) {
    installSource.forgetAccounts()
    removeKey(LAST_USER_KEY)
    removeKey(CLAIMED_KEY)
  }
  withClient((ph) => resetKeepingLabels(ph, buildLabels))
}
