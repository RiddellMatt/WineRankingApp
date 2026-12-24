/**
 * Google's consent for ads (#558): the check at every launch, the consent form,
 * and the privacy options form behind More > Ad privacy choices. Google's SDK
 * keeps the answers; the app reads them each time and never saves its own copy.
 */
import { AdMob, type AdmobConsentInfo } from '@capacitor-community/admob'
import { useSyncExternalStore } from 'react'
import { consentDebugOptions } from './adConfig'
import { nativePlatform } from './platform'

const UPDATE_LIMIT_MS = 12_000
const READ_LIMIT_MS = 5_000

export interface AdConsentState extends AdmobConsentInfo {
  /** iPhone only, from the IAB strings the SDK stores: 1 when GDPR applies. */
  gdprApplies?: number
  /** iPhone only: one digit per TCF purpose, Purpose 1 first. Empty before any answer. */
  purposeConsents?: string
}

/** Not in the plugin: scripts/patch-admob-consent-state.mjs adds it, and stops the build when it can't. */
const consentPlugin = AdMob as typeof AdMob & { getConsentState(): Promise<AdConsentState> }

export function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return Promise.race([
    promise,
    new Promise<T>((_, reject) => {
      window.setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms)
    }),
  ])
}

/** As the SDK last said, for the row in More. */
let choicesRequired = false
const listeners = new Set<() => void>()

/** What the SDK says now, also after a failed update. Null when it can't be read: then ask for no ad. */
export async function readAdConsent(): Promise<AdConsentState | null> {
  try {
    const state = await withTimeout(consentPlugin.getConsentState(), READ_LIMIT_MS, 'UMP consent state')
    const required = state.privacyOptionsRequirementStatus === 'REQUIRED'
    if (required !== choicesRequired) {
      choicesRequired = required
      for (const listener of listeners) listener()
    }
    return state
  } catch (err) {
    console.warn('Ad consent: could not read the stored state', err)
    return null
  }
}

let heard: (state: AdConsentState | null) => void = () => {}

/** Hears what the SDK says after every check, late answers too, when a banner may already be up. */
export function onAdConsentChecked(listener: typeof heard): void {
  heard = listener
}

let updated = false
let updating: Promise<boolean> | null = null

async function requestUpdate(): Promise<boolean> {
  const answer = AdMob.requestConsentInfo(consentDebugOptions())
  let late = false
  answer.then(
    () => {
      updated = true
      // The row in More can still appear, and a banner that is no longer allowed has to go.
      if (late) void readAdConsent().then(heard)
    },
    () => undefined,
  )
  try {
    await withTimeout(answer, UPDATE_LIMIT_MS, 'UMP consent info')
  } catch (err) {
    late = true
    console.warn('Ad consent: the update failed, so the last session’s answer decides', err)
  }
  heard(await readAdConsent())
  return updated
}

/**
 * Asks Google whether consent is needed: once per launch, for everyone, showing
 * nothing. Only a failed one is asked again, when a banner or the form needs it.
 * Never rejects; false means it failed.
 */
export function updateAdConsent(): Promise<boolean> {
  if (nativePlatform() === 'web') return Promise.resolve(false)
  if (updated) return Promise.resolve(true)
  updating ??= requestUpdate().finally(() => {
    updating = null
  })
  return updating
}

let consentForm: Promise<void> | null = null

/** No time limit: someone may read it for minutes, and no ad may be asked for behind it. */
export function showConsentForm(): Promise<void> {
  consentForm ??= AdMob.showConsentForm()
    .then(
      () => undefined,
      (err) => console.warn('Ad consent: the form failed', err),
    )
    .finally(() => {
      consentForm = null
    })
  return consentForm
}

/** True when GDPR applies and Purpose 1 (storage on the device) was refused: Google then advises against Apple's prompt. */
export function refusedStorage(state: AdConsentState): boolean {
  return state.gdprApplies === 1 && !state.purposeConsents?.startsWith('1')
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

export const adPrivacyChoicesRequired = () => choicesRequired

/** Whether Google says this person must be able to reopen their choices. */
export function useAdPrivacyChoicesRequired(): boolean {
  return useSyncExternalStore(subscribe, adPrivacyChoicesRequired)
}
