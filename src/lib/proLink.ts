import { planFromProfile, type ProfilePlan } from '../pro'

/**
 * A member the server has missed (#603): the app shows Pro, and the server has said
 * otherwise. `App.tsx` keeps whose account that is, and asks the store and the server
 * again; this file decides who counts and how often to ask without a tap.
 */

/** How asking again went. `free`: the store has no live subscription, and the free plan now shows. */
export type ProLink = 'linked' | 'free' | 'failed'

/** `bought`: the store has the subscription, so there is a purchase to link whatever else gives them Pro. */
export interface ProRefusal {
  userId: string
  bought: boolean
}

/** Without a tap, the store is asked at most this often. */
export const LINK_CHECK_EVERY_MS = 60_000

/**
 * Whether to show this account as one the server has missed. Someone whose Pro comes
 * from invites has no purchase to link, unless the store says they do.
 */
export function isUnlinked(input: {
  accountId: string | null
  /** The account the server last refused as not Pro. */
  refused: ProRefusal | null
  /** Whether the screen says Pro. */
  pro: boolean
  /** The profile as the app shows it: a missed member's says paid. */
  profile: ProfilePlan | null
}, now = Date.now()): boolean {
  const { accountId, refused, pro, profile } = input
  if (!pro || accountId === null || refused?.userId !== accountId) return false
  if (profile?.isPro === false) return false
  return refused.bought || planFromProfile({ isPro: false, proUntil: profile?.proUntil }, now) !== 'pro'
}

/** Whether coming back to the app may ask again. A phone clock set back since doesn't stop it. */
export function mayCheckLink(lastAsked: number | null, now = Date.now()): boolean {
  return lastAsked === null || now < lastAsked || now - lastAsked >= LINK_CHECK_EVERY_MS
}
