/**
 * Where this install came from (#538): Apple's search ads on iOS, the Play
 * Install Referrer on Android. Read once per install, kept on the phone, and
 * sent to PostHog as person properties by analytics.ts.
 *
 * No tracking prompt: Apple's AdServices token and the Play referrer say which
 * ad or link led here, not who the person is, and neither uses the advertising
 * identifier. The native half is `DecantiInstallSource` in
 * DecantiBridgeViewController.swift and DecantiInstallSourcePlugin.java.
 */
import { Capacitor, CapacitorHttp, registerPlugin } from '@capacitor/core'
import { nativePlatform } from './platform'

export type InstallSource =
  | 'apple_search_ads'
  /** Apple's made-up answer on a phone in Developer Mode. Proves the wiring, not an ad. */
  | 'apple_ads_test'
  | 'google_ads'
  | 'campaign_link'
  | 'organic_or_unknown'

export type InstallProperties = {
  install_source: InstallSource
  /** Apple: the campaign's number. Android: `utm_campaign`, the name in docs/ANALYTICS.md. */
  install_campaign?: string
  install_ad_group?: string
  install_keyword?: string
}

export const UNKNOWN_INSTALL: InstallProperties = { install_source: 'organic_or_unknown' }

const APPLE_ATTRIBUTION_URL = 'https://api-adservices.apple.com/api/v1/'
/** Apple's advice for a 404 on a new token: three tries, five seconds apart. */
const APPLE_TRIES = 3
const APPLE_RETRY_MS = 5_000
const REQUEST_TIMEOUT_MS = 4_000
/** Launches that may ask before "unknown" becomes the final answer. */
export const MAX_LAUNCHES = 10
/** The campaign Apple's test answer always names. */
const APPLE_TEST_CAMPAIGN = 1234567890

const STORAGE_KEY = 'decanti.installSource.v1'

/** Apple's attribution record as person properties; null when it isn't one. */
export function fromAppleRecord(body: unknown): InstallProperties | null {
  let record = body
  if (typeof record === 'string') {
    try {
      record = JSON.parse(record)
    } catch {
      return null
    }
  }
  if (!record || typeof record !== 'object') return null
  const { attribution, campaignId, adGroupId, keywordId } = record as Record<string, unknown>
  if (attribution === false) return UNKNOWN_INSTALL
  if (attribution !== true) return null
  return withDetails(
    campaignId === APPLE_TEST_CAMPAIGN ? 'apple_ads_test' : 'apple_search_ads',
    appleId(campaignId),
    appleId(adGroupId),
    // Missing when Search Match, not a keyword, chose the ad.
    appleId(keywordId),
  )
}

function appleId(value: unknown): string | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? String(value) : undefined
}

/** Google Ads adds one of these click ids; the id itself is never kept. */
const GOOGLE_CLICK_IDS = ['gclid', 'gbraid', 'wbraid', 'gad_source']

/** The Play Store's referrer (`utm_source=…&utm_campaign=…`) as person properties. */
export function fromPlayReferrer(referrer: string): InstallProperties {
  const params = new URLSearchParams(decodedReferrer(referrer))
  const campaign = linkValue(params.get('utm_campaign'))
  const adGroup = linkValue(params.get('utm_content'))
  const keyword = linkValue(params.get('utm_term'))
  if (GOOGLE_CLICK_IDS.some((name) => params.has(name))) {
    return withDetails('google_ads', campaign, adGroup, keyword)
  }
  // Play's word for an install no link led to, whatever source it names.
  if (params.get('utm_medium')?.trim().toLowerCase() === 'organic') return UNKNOWN_INSTALL
  const from = params.get('utm_source')
  const named = campaign ?? (from === 'google-play' ? undefined : linkValue(from))
  return named ? withDetails('campaign_link', named, adGroup, keyword) : UNKNOWN_INSTALL
}

/** A referrer still encoded as a whole (`utm_source%3Dqr`), as it is written in the link. */
function decodedReferrer(referrer: string): string {
  if (referrer.includes('=')) return referrer
  try {
    return decodeURIComponent(referrer)
  } catch {
    return referrer
  }
}

/**
 * Anyone can write a Play link, so a value is kept only when it looks like a
 * campaign name: no addresses, no "(not set)", nothing long.
 */
function linkValue(value: string | null): string | undefined {
  const text = value?.trim() ?? ''
  return /^[A-Za-z0-9][\w .-]{0,39}$/.test(text) ? text : undefined
}

function withDetails(
  source: InstallSource,
  campaign?: string,
  adGroup?: string,
  keyword?: string,
): InstallProperties {
  return {
    install_source: source,
    ...(campaign ? { install_campaign: campaign } : {}),
    ...(adGroup ? { install_ad_group: adGroup } : {}),
    ...(keyword ? { install_keyword: keyword } : {}),
  }
}

type HttpAnswer = { status: number; data: unknown }

/** Null when Apple gave no answer; the next launch asks again. */
export async function lookUpApple(
  attributionToken: () => Promise<string>,
  post: (token: string) => Promise<HttpAnswer>,
  wait: (ms: number) => Promise<void>,
): Promise<InstallProperties | null> {
  const token = await attributionToken()
  for (let attempt = 0; attempt < APPLE_TRIES; attempt++) {
    if (attempt > 0) await wait(APPLE_RETRY_MS)
    const answer = await post(token)
    if (answer.status === 200) return fromAppleRecord(answer.data)
    // 404: the record isn't ready. 5xx: Apple is down. Anything else won't change.
    if (answer.status !== 404 && answer.status < 500) return null
  }
  return null
}

interface DecantiInstallSourcePlugin {
  /** iOS: a fresh AdServices token. */
  attributionToken(): Promise<{ token: string }>
  /** Android: the referrer, empty when this Play Store can't give one. */
  installReferrer(): Promise<{ referrer: string }>
}

const PLUGIN_NAME = 'DecantiInstallSource'
const Native = registerPlugin<DecantiInstallSourcePlugin>(PLUGIN_NAME)

const waitFor = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

async function lookUpNative(): Promise<InstallProperties | null> {
  if (!Capacitor.isPluginAvailable(PLUGIN_NAME)) return null
  if (nativePlatform() === 'android') {
    return fromPlayReferrer((await Native.installReferrer()).referrer)
  }
  return lookUpApple(
    async () => (await Native.attributionToken()).token,
    // Native, because Apple's server sends no CORS headers for a web view.
    (token) =>
      CapacitorHttp.post({
        url: APPLE_ATTRIBUTION_URL,
        headers: { 'Content-Type': 'text/plain' },
        data: token,
        connectTimeout: REQUEST_TIMEOUT_MS,
        readTimeout: REQUEST_TIMEOUT_MS,
      }),
    waitFor,
  )
}

type StoredInstall = {
  /** The answer; missing while no launch has had one. */
  answer?: InstallProperties
  launches: number
  /** Accounts whose first install this is: it sent their `signed_up`. Gone at sign-out. */
  firstFor?: string[]
}

/** All four, always: PostHog applies `$set_once` to each property on its own. */
export type InstallRecord = Required<InstallProperties>

export type PersonUpdate = { set: InstallRecord } | { setOnce: InstallRecord }

/** A property left out could be filled in later by another install's answer. */
function asRecord(install: InstallProperties): InstallRecord {
  return { install_campaign: 'none', install_ad_group: 'none', install_keyword: 'none', ...install }
}

export type InstallSourceDeps = {
  /** False on the web, which isn't an install. */
  isApp: () => boolean
  lookUp: () => Promise<InstallProperties | null>
}

export function createInstallSource(deps: InstallSourceDeps) {
  let reading: Promise<void> | null = null
  /** Kept in memory too, for a phone whose storage is blocked. */
  let stored: StoredInstall | null = null

  function load(): StoredInstall {
    if (stored) return stored
    try {
      stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null') as StoredInstall | null
    } catch {
      // Unreadable: start over.
    }
    return (stored ??= { launches: 0 })
  }

  function save(next: StoredInstall): void {
    stored = next
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
    } catch {
      // Storage blocked: the next launch asks again.
    }
  }

  async function read(): Promise<void> {
    if (load().answer) return
    save({ ...load(), launches: load().launches + 1 })
    const found = await deps.lookUp().catch(() => null)
    const answer = found ?? (load().launches >= MAX_LAUNCHES ? UNKNOWN_INSTALL : null)
    if (answer) save({ ...load(), answer })
  }

  return {
    /** Reads it once per run. Can take many seconds, so nothing may wait for it but the source itself. */
    ready(): Promise<void> {
      if (!deps.isApp()) return Promise.resolve()
      return (reading ??= read())
    },

    /** This phone sends the account's `signed_up`, so its install is the account's first. */
    markFirstInstall(userId: string): void {
      if (!deps.isApp()) return
      const { firstFor = [] } = load()
      if (!firstFor.includes(userId)) save({ ...load(), firstFor: [...firstFor, userId] })
    },

    /** Drops the account ids. The answer stays: it is about the phone, not an account. */
    forgetAccounts(): void {
      if (!load().firstFor) return
      const { answer, launches } = load()
      save({ launches, ...(answer ? { answer } : {}) })
    },

    /** The same for one account, once it is deleted. */
    forgetAccount(userId: string): void {
      const { firstFor, ...rest } = load()
      if (!firstFor?.includes(userId)) return
      const others = firstFor.filter((id) => id !== userId)
      save(others.length > 0 ? { ...rest, firstFor: others } : rest)
    },

    /**
     * What to record on an account now. Its first install may write over
     * anything, even "unknown" while there is no answer yet. Any other install
     * only fills a gap, and says nothing until it has an answer.
     */
    personUpdate(userId: string): PersonUpdate | null {
      if (!deps.isApp()) return null
      const { answer, firstFor = [] } = load()
      if (firstFor.includes(userId)) return { set: asRecord(answer ?? UNKNOWN_INSTALL) }
      return answer ? { setOnce: asRecord(answer) } : null
    },
  }
}

export const installSource = createInstallSource({
  isApp: () => nativePlatform() !== 'web',
  lookUp: lookUpNative,
})
