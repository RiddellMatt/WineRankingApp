import { PRO_PLAN_STORAGE_KEY, PRO_STORAGE_KEY } from './brand'
import { hasProAccess } from './lib/referrals'

/**
 * How long paid Pro is trusted after the last profile load that confirmed it,
 * while the account can't be asked. `Infinity` means until the next load that
 * answers. Pro from invites ends at its own `pro_until` instead.
 */
export const PRO_TRUST_DAYS = 30

const DAY_MS = 86_400_000
/** A confirmation from further ahead than this means the phone's clock was moved. */
const CLOCK_SLACK_MS = DAY_MS

/** What a profile says about Pro. */
export interface ProfilePlan {
  isPro?: boolean
  proUntil?: string | null
}

/** The plan saved on this phone, and whose it is. */
interface SavedPlan {
  accountId: string
  /** When a profile load last said Pro (ms). */
  confirmedAt: number
  /** Paid or trial. False: Pro from invites only. */
  paid: boolean
  proUntil: string | null
}

/**
 * Pro, free, or unknown. Unknown is no profile (no signal, a failed request), or
 * one that came without the columns that decide, as saving a name returns.
 */
export function planFromProfile(
  profile: ProfilePlan | null | undefined,
  now = Date.now(),
): 'pro' | 'free' | 'unknown' {
  if (!profile) return 'unknown'
  if (hasProAccess(profile.isPro, profile.proUntil, now)) return 'pro'
  return profile.isPro === undefined || profile.proUntil === undefined ? 'unknown' : 'free'
}

function parsePlan(raw: string): SavedPlan | null {
  try {
    const plan = JSON.parse(raw) as Partial<SavedPlan> | null
    if (typeof plan?.accountId !== 'string' || typeof plan.confirmedAt !== 'number') return null
    return {
      accountId: plan.accountId,
      confirmedAt: plan.confirmedAt,
      paid: plan.paid === true,
      proUntil: typeof plan.proUntil === 'string' ? plan.proUntil : null,
    }
  } catch {
    return null
  }
}

function isTrusted(plan: SavedPlan, now: number): boolean {
  const age = now - plan.confirmedAt
  if (age < -CLOCK_SLACK_MS) return false
  return hasProAccess(plan.paid && age <= PRO_TRUST_DAYS * DAY_MS, plan.proUntil, now)
}

/** Saves Pro on this phone for one account. Without an account (no backend), only the flag. */
export function saveProPlan(
  accountId: string | null,
  profile: ProfilePlan = { isPro: true },
  now = Date.now(),
): void {
  try {
    if (accountId) {
      const plan: SavedPlan = {
        accountId,
        confirmedAt: now,
        paid: profile.isPro === true,
        proUntil: profile.proUntil ?? null,
      }
      // First, so the flag never stands without an owner.
      localStorage.setItem(PRO_PLAN_STORAGE_KEY, JSON.stringify(plan))
    }
    localStorage.setItem(PRO_STORAGE_KEY, 'active')
  } catch {
    // Private mode or full storage: Pro lasts for this session.
  }
}

function clearProPlan(): void {
  try {
    localStorage.removeItem(PRO_STORAGE_KEY)
    localStorage.removeItem(PRO_PLAN_STORAGE_KEY)
  } catch {
    // Private mode or a blocked storage API.
  }
}

/** Whether the plan saved on this phone gives this account Pro. Needs no connection. */
export function loadSavedPro(accountId: string | null, deviceOnly: boolean, now = Date.now()): boolean {
  try {
    if (localStorage.getItem(PRO_STORAGE_KEY) !== 'active') return false
    // No backend on this build: there is no account to match.
    if (!accountId) return deviceOnly
    const raw = localStorage.getItem(PRO_PLAN_STORAGE_KEY)
    if (raw === null) {
      // Saved by a build that kept only the flag: it is this account's from now on.
      saveProPlan(accountId, { isPro: true }, now)
      return true
    }
    const plan = parsePlan(raw)
    return plan !== null && plan.accountId === accountId && isTrusted(plan, now)
  } catch {
    return false
  }
}

/**
 * Saves what a profile load said and returns whether the account is Pro now.
 * Pro renews the saved plan, free removes it at once, unknown changes nothing.
 */
export function applyProfilePlan(
  accountId: string,
  profile: ProfilePlan | null,
  now = Date.now(),
): boolean {
  const answer = planFromProfile(profile, now)
  if (answer === 'unknown') return loadSavedPro(accountId, false, now)
  if (answer === 'free') {
    clearProPlan()
    return false
  }
  saveProPlan(accountId, profile!, now)
  return true
}

/**
 * Orders the profile answers, which can arrive out of order. Take a ticket before
 * a read; the answer is used only if nothing newer for that account was used
 * meanwhile, whether a later read or Pro being unlocked.
 */
export function createProfileOrder() {
  let issued = 0
  const newest = new Map<string, number>()
  /** Accounts whose store purchase or restore the server hasn't confirmed yet. */
  const fromStore = new Set<string>()
  return {
    start: (): number => ++issued,
    /** Whether the answer to this read is still current. If so, older ones no longer are. */
    take(accountId: string, ticket: number): boolean {
      if (ticket < (newest.get(accountId) ?? 0)) return false
      newest.set(accountId, ticket)
      return true
    },
    /**
     * A purchase, restore or code: every read already on its way is out of date.
     * `store`: the store said so, which `answer` then stands by.
     */
    unlocked(accountId: string, store = false): void {
      newest.set(accountId, ++issued)
      if (store) fromStore.add(accountId)
    },
    /**
     * A current answer as the app should show it. After a store purchase or
     * restore, "free" means the server hasn't caught up, whichever read says it,
     * until one says paid or the app starts again.
     */
    answer<T extends ProfilePlan>(accountId: string, profile: T): T {
      if (profile.isPro) fromStore.delete(accountId)
      return fromStore.has(accountId) ? { ...profile, isPro: true } : profile
    },
    /** Signed out. */
    forgetStore(): void {
      fromStore.clear()
    },
  }
}
