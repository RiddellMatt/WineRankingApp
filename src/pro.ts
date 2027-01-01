import { PRO_PLAN_STORAGE_KEY, PRO_STORAGE_KEY } from './brand'
import { hasProAccess } from './lib/referrals'

/**
 * How long paid Pro is trusted once the account can't be asked, counted from the
 * first app open where the profile couldn't be read (Matt, #462). Later ones don't
 * restart the count; a profile load clears it. Pro from invites ends at its own
 * `pro_until` instead.
 */
export const PRO_TRUST_DAYS = 7
/**
 * Someone who keeps setting the phone's clock back can stop the days from passing,
 * so the opens are counted too. 20 full starts a day is more than anyone makes.
 */
export const PRO_TRUST_OPENS = PRO_TRUST_DAYS * 20

const DAY_MS = 86_400_000
/** If the app has seen a time further ahead than this, the phone's clock was set back. */
const CLOCK_SLACK_MS = DAY_MS

/** What a profile says about Pro. */
export interface ProfilePlan {
  isPro?: boolean
  proUntil?: string | null
}

/** The plan saved on this phone, and whose it is. */
interface SavedPlan {
  accountId: string
  /** The latest time the app has seen (ms). Only a new answer can lower it. */
  seenAt: number
  /** When the 7 days began (ms): the first open that couldn't read the profile. Null: none since the last answer. */
  unconfirmedSince: number | null
  /** How many opens since then couldn't read it, that one included. */
  unconfirmedOpens: number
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
    if (typeof plan?.accountId !== 'string' || typeof plan.seenAt !== 'number') return null
    return {
      accountId: plan.accountId,
      seenAt: plan.seenAt,
      unconfirmedSince: typeof plan.unconfirmedSince === 'number' ? plan.unconfirmedSince : null,
      unconfirmedOpens: typeof plan.unconfirmedOpens === 'number' ? plan.unconfirmedOpens : 0,
      paid: plan.paid === true,
      proUntil: typeof plan.proUntil === 'string' ? plan.proUntil : null,
    }
  } catch {
    return null
  }
}

/**
 * Whether the saved plan still gives Pro. The phone's clock can't stretch it for ever:
 * - more than a day behind a time already seen (so also a start in the future): not trusted;
 * - behind by less: time stands still until it catches up, and never runs backwards;
 * - held still by setting it back again and again: `PRO_TRUST_OPENS` ends it.
 */
function isTrusted(plan: SavedPlan, now: number): boolean {
  const { seenAt, unconfirmedSince: since, unconfirmedOpens: opens } = plan
  if (Math.max(seenAt, since ?? 0) > now + CLOCK_SLACK_MS) return false
  const latest = Math.max(now, seenAt)
  const paid = plan.paid && (since === null || (latest - since <= PRO_TRUST_DAYS * DAY_MS && opens <= PRO_TRUST_OPENS))
  return hasProAccess(paid, plan.proUntil, latest)
}

/** Accounts whose profile last said free, in this run of the app. A free answer leaves nothing saved. */
const readFree = new Set<string>()

/**
 * Whether the app knows the account's plan: its profile has said free, or a plan
 * is saved on this phone. Not while the profile hasn't been read, or couldn't be
 * and nothing is saved: then `pro` is false only for want of an answer (#1070).
 */
export function planIsKnown(accountId: string): boolean {
  return readFree.has(accountId) || hasSavedPlan(accountId)
}

/** Saves an answer of Pro for one account and clears its 7 days. Without an account (no backend), only the flag. */
export function saveProPlan(
  accountId: string | null,
  profile: ProfilePlan = { isPro: true },
  now = Date.now(),
): void {
  if (accountId) readFree.delete(accountId)
  try {
    if (accountId) {
      const plan: SavedPlan = {
        accountId,
        seenAt: now,
        unconfirmedSince: null,
        unconfirmedOpens: 0,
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

/**
 * Pro from a store purchase or restore, a launch check that found the subscription
 * in the store (Matt, #525), or a promo code, whatever the profile says so far. It
 * clears the 7 days: the store or the server has just confirmed the plan.
 * This is the only place that decides so. To keep them running instead, carry over
 * the saved `unconfirmedSince`, `unconfirmedOpens` and `seenAt` here.
 */
export function saveUnlockedPro(accountId: string | null, profile?: ProfilePlan, now = Date.now()): void {
  saveProPlan(accountId, profile, now)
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

/** Whether this phone has a plan saved for the account, run out or not. Another account's "free" removes it. */
export function hasSavedPlan(accountId: string): boolean {
  try {
    const raw = localStorage.getItem(PRO_PLAN_STORAGE_KEY)
    return raw !== null && parsePlan(raw)?.accountId === accountId
  } catch {
    return false
  }
}

/**
 * This open couldn't read the profile. The first time since the last answer, the
 * 7 days begin; after that the start stays put. `newOpen` is false for another try
 * in the same open. Returns true when the plan saved for this account has run out.
 */
export function noteUnconfirmedOpen(accountId: string, newOpen = true, now = Date.now()): boolean {
  try {
    const raw = localStorage.getItem(PRO_PLAN_STORAGE_KEY)
    const plan = raw === null || localStorage.getItem(PRO_STORAGE_KEY) !== 'active' ? null : parsePlan(raw)
    if (plan?.accountId !== accountId) return false
    const next: SavedPlan = {
      ...plan,
      seenAt: Math.max(plan.seenAt, now),
      unconfirmedSince: plan.unconfirmedSince ?? now,
      unconfirmedOpens: plan.unconfirmedSince === null ? 1 : plan.unconfirmedOpens + (newOpen ? 1 : 0),
    }
    localStorage.setItem(PRO_PLAN_STORAGE_KEY, JSON.stringify(next))
    return !isTrusted(next, now)
  } catch {
    return false
  }
}

/**
 * Saves what a profile load said and returns whether the account is Pro now.
 * Pro saves the plan afresh, free removes it at once, unknown changes nothing.
 */
export function applyProfilePlan(
  accountId: string,
  profile: ProfilePlan | null,
  now = Date.now(),
): boolean {
  const answer = planFromProfile(profile, now)
  if (answer === 'unknown') return loadSavedPro(accountId, false, now)
  if (answer === 'free') {
    readFree.add(accountId)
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
  /** The reads that said free, which may still be waiting to be used. */
  const heardFree = new Map<string, Set<number>>()
  /** Those the server has gone back on since, and when the store check that made it do so was asked. */
  const overruled = new Map<string, { asked: number; reads: Set<number> }>()
  /** Accounts the store says are Pro while the server doesn't, and since which ticket. */
  const fromStore = new Map<string, number>()
  /** The last ticket out when the server said paid, or the store said no. A store check asked by then is out of date. */
  const settled = new Map<string, number>()
  /** The same for signing out, whoever it was. */
  let signedOut = 0
  return {
    start: (): number => ++issued,
    /** A read said free. A launch uses that only at its end, but from now on no older `pro` answer counts. */
    heardFree(accountId: string, ticket: number): void {
      heardFree.set(accountId, (heardFree.get(accountId) ?? new Set()).add(ticket))
    },
    /** Whether the answer to this read is still current. If so, older ones no longer are. */
    take(accountId: string, ticket: number, pro = false): boolean {
      if (ticket < (newest.get(accountId) ?? 0)) return false
      if (pro && ticket < Math.max(0, ...(heardFree.get(accountId) ?? []))) return false
      if (!pro && overruled.get(accountId)?.reads.has(ticket)) return false
      newest.set(accountId, ticket)
      return true
    },
    /**
     * The launch's store check, asked at `asked`, had the server answer that the account
     * is paid. A "free" that came before that and still waits for the end of its load is
     * out of date, even if it was read after `asked` (#908). One that comes later counts.
     * Nothing changes if an answer newer than `asked` was used already, the server or a
     * later store check settled it, or someone signed out since.
     */
    serverConfirmed(accountId: string, asked: number): void {
      if (asked < (newest.get(accountId) ?? 0) || asked <= Math.max(signedOut, settled.get(accountId) ?? 0)) return
      const before = overruled.get(accountId)
      overruled.set(accountId, {
        asked: Math.max(asked, before?.asked ?? 0),
        reads: new Set([...(before?.reads ?? []), ...(heardFree.get(accountId) ?? [])]),
      })
      heardFree.delete(accountId)
    },
    /**
     * A purchase, restore or code: every read already on its way is out of date.
     * `store`: the store said so, which `answer` then stands by.
     */
    unlocked(accountId: string, store = false): void {
      newest.set(accountId, ++issued)
      if (store) fromStore.set(accountId, issued)
    },
    /**
     * The launch's store check, asked at `asked`, found a live subscription the server
     * doesn't know: from now on it stands like a purchase (#525). False, and nothing
     * changes, if the server said paid, the store said no or someone signed out since.
     */
    storeSaysPro(accountId: string, asked: number): boolean {
      if (asked <= Math.max(signedOut, settled.get(accountId) ?? 0)) return false
      fromStore.set(accountId, Math.max(asked, fromStore.get(accountId) ?? 0))
      return true
    },
    /**
     * The store check, asked at `asked`, found no live subscription: the server's "free"
     * counts again. False if Pro was bought or restored since, which stands.
     */
    storeSaysFree(accountId: string, asked: number): boolean {
      settled.set(accountId, Math.max(asked, settled.get(accountId) ?? 0))
      if ((fromStore.get(accountId) ?? Infinity) <= asked) fromStore.delete(accountId)
      const then = overruled.get(accountId)
      if (then && then.asked <= asked) {
        overruled.delete(accountId)
        heardFree.set(accountId, new Set([...then.reads, ...(heardFree.get(accountId) ?? [])]))
      }
      return !fromStore.has(accountId)
    },
    /**
     * A current answer as the app should show it. After a store purchase, a
     * restore or a launch check that found the subscription, "free" means the
     * server hasn't caught up, whichever read says it, until one says paid, the
     * store says no, the person signs out or the app starts again. `read`: false
     * for an answer the app made itself, which ends nothing.
     */
    answer<T extends ProfilePlan>(accountId: string, profile: T, read = true): T {
      if (!profile.isPro) return fromStore.has(accountId) ? { ...profile, isPro: true } : profile
      if (read) {
        fromStore.delete(accountId)
        settled.set(accountId, issued)
      }
      return profile
    },
    /** Signed out. */
    forgetStore(): void {
      fromStore.clear()
      signedOut = issued
    },
  }
}
