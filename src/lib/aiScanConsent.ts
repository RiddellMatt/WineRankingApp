import { useSyncExternalStore } from 'react'
import { STORAGE_PREFIX } from '../brand'
import { AI_SCAN_CONSENT_VERSION } from './aiScanConsentCopy'

/**
 * Whether each account lets its scan photos go to Google (#616): this phone's
 * copy, one entry per account. `aiScanConsentSync.ts` keeps the account's copy.
 * Anything missing or unreadable is "unset", never "allowed".
 */
export interface AiScanChoice {
  allowed: boolean
  /** The wording that was answered (`AI_SCAN_CONSENT_VERSION`). */
  version: number
  /** When, in ms. The newer of two choices wins. */
  at: number
}

/** `unset`: ask before an AI scan. `off`: turned down, so don't ask again. */
export type AiScanConsent = 'allowed' | 'off' | 'unset'

export const AI_SCAN_CONSENT_KEY = `${STORAGE_PREFIX}.ai-scan-consent.v1`

/** A saved choice, or null when it isn't one. */
export function parseAiScanChoice(raw: unknown): AiScanChoice | null {
  if (!raw || typeof raw !== 'object') return null
  const { allowed, version, at } = raw as Record<string, unknown>
  if (typeof allowed !== 'boolean') return null
  if (typeof version !== 'number' || !Number.isFinite(version)) return null
  if (typeof at !== 'number' || !Number.isFinite(at)) return null
  return { allowed, version, at }
}

let choices: Map<string, AiScanChoice> | null = null
const listeners = new Set<() => void>()

function load(): Map<string, AiScanChoice> {
  if (choices) return choices
  choices = new Map()
  try {
    const saved = JSON.parse(localStorage.getItem(AI_SCAN_CONSENT_KEY) ?? '{}') as Record<string, unknown> | null
    for (const [userId, raw] of Object.entries(saved ?? {})) {
      const choice = parseAiScanChoice(raw)
      if (choice) choices.set(userId, choice)
    }
  } catch {
    // Blocked or damaged storage: nothing is known, so the app asks.
  }
  return choices
}

function changed(): void {
  try {
    if (load().size === 0) localStorage.removeItem(AI_SCAN_CONSENT_KEY)
    else localStorage.setItem(AI_SCAN_CONSENT_KEY, JSON.stringify(Object.fromEntries(load())))
  } catch {
    // Storage blocked; the choice holds until the app closes.
  }
  for (const listener of listeners) listener()
}

export function storedAiScanChoice(userId: string): AiScanChoice | null {
  return load().get(userId) ?? null
}

/** What this account has said about the wording this build shows. */
export function aiScanConsent(userId: string | null | undefined): AiScanConsent {
  const choice = userId ? storedAiScanChoice(userId) : null
  if (!choice || choice.version !== AI_SCAN_CONSENT_VERSION) return 'unset'
  return choice.allowed ? 'allowed' : 'off'
}

/** Keeps an answer given on this phone. Always newer than what the phone knew, even if a clock was wrong. */
export function recordAiScanChoice(userId: string, allowed: boolean): void {
  const at = Math.max(Date.now(), (storedAiScanChoice(userId)?.at ?? 0) + 1)
  load().set(userId, { allowed, version: AI_SCAN_CONSENT_VERSION, at })
  changed()
}

/** Takes the account's copy when it is newer. Returns true when the phone's is newer, so the account needs it. */
export function mergeAccountChoice(userId: string, account: AiScanChoice | null): boolean {
  const phone = storedAiScanChoice(userId)
  if (account && account.at > (phone?.at ?? -Infinity)) {
    load().set(userId, account)
    changed()
    return false
  }
  return phone !== null && phone.at > (account?.at ?? -Infinity)
}

/** With the account's other copies on this phone, once it is deleted. */
export function forgetAiScanChoice(userId: string): void {
  if (load().delete(userId)) changed()
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function useAiScanConsent(userId: string | null | undefined): AiScanConsent {
  const read = () => aiScanConsent(userId)
  return useSyncExternalStore(subscribe, read, read)
}
