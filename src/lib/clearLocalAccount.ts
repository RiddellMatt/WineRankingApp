import {
  LEGACY_PRO_STORAGE_KEY,
  LEGACY_WINE_STORAGE_KEY,
  PRO_PLAN_STORAGE_KEY,
  PRO_STORAGE_KEY,
  STORAGE_PREFIX,
  WINE_STORAGE_KEY,
} from '../brand'
import { forgetAiScanChoice } from './aiScanConsent'
import { forgetAnalyticsAccount } from './analytics'
import { cellarCacheKey, cellarOutboxKey } from './cellarSync'
import { pourUndoKey } from './pourUndo'
import { forgetEndedAccount } from './endedAccount'
import { forgetFriendRequestAddressesOf } from './friendRequestAddresses'
import { forgetDeletedAccount } from './guestCarryOver'
import { heldBackWinesKey } from './heldBackWines'
import { PROGRESS_GENERATION_KEY } from './progressGeneration'
import { rankingPromptSnoozeKey } from './ranking'
import { badgeTiersStorageKey, journeyCompletionsStorageKey } from './progressStorage'

/** Kept on the phone with no account id on them. Theme, app icon, and the iOS 21+ shop confirmation stay; they are device preferences. */
export const LOCAL_ACCOUNT_KEYS = [
  WINE_STORAGE_KEY,
  LEGACY_WINE_STORAGE_KEY,
  PRO_STORAGE_KEY,
  PRO_PLAN_STORAGE_KEY,
  LEGACY_PRO_STORAGE_KEY,
  `${STORAGE_PREFIX}.badge-tiers.v1`,
  `${STORAGE_PREFIX}.badge-catchup-testing.v1`,
  `${STORAGE_PREFIX}.journey-completions.v1`,
  `${STORAGE_PREFIX}.ranking-preference`,
  `${STORAGE_PREFIX}.ranking-preference-setup-done`,
  `${STORAGE_PREFIX}.custom-tasting-tags`,
  `${STORAGE_PREFIX}.monthly-challenge-join.v1`,
  'cellar-rank.ranking-preference',
  'cellar-rank.ranking-preference-setup-done',
] as const

/** Progress cache only. Pro stays, with the record of whose it is. */
const LOCAL_PROGRESS_KEYS = LOCAL_ACCOUNT_KEYS.filter(
  (key) => key !== PRO_STORAGE_KEY && key !== PRO_PLAN_STORAGE_KEY && key !== LEGACY_PRO_STORAGE_KEY,
)

function removeKeys(keys: readonly string[]): void {
  for (const key of keys) {
    try {
      localStorage.removeItem(key)
    } catch {
      // Private mode or a blocked storage API.
    }
  }
}

/** Drop cached cellar, badges, journeys, and ranking setup. Keeps Pro and device preferences. */
export function clearLocalProgressData(userId?: string | null): void {
  removeKeys(LOCAL_PROGRESS_KEYS)
  // The ranking question's "Not now" snooze goes with the setup flag (#376).
  removeKeys([rankingPromptSnoozeKey(userId)])
  if (!userId) return
  removeKeys([
    badgeTiersStorageKey(userId),
    journeyCompletionsStorageKey(userId),
    heldBackWinesKey(userId),
    cellarCacheKey(userId),
    cellarOutboxKey(userId),
    pourUndoKey(userId),
  ])
}

/** Whose Pro is saved on this phone. Null: nobody's, or a build that kept no record saved it. */
function savedProOwner(): string | null {
  try {
    const plan = JSON.parse(localStorage.getItem(PRO_PLAN_STORAGE_KEY) ?? 'null') as { accountId?: unknown } | null
    return typeof plan?.accountId === 'string' ? plan.accountId : null
  } catch {
    return null
  }
}

/** Everything kept under the account's own id: its cellar, unsent changes, badges, answers to cards and so on. */
function removeKeysOf(userId: string): void {
  try {
    const keys = Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i))
    removeKeys(keys.filter((key) => key !== null && key.startsWith(`${STORAGE_PREFIX}.`) && key.endsWith(`.${userId}`)) as string[])
  } catch {
    // Private mode or a blocked storage API.
  }
}

/** Its progress generation, in the list of every account's. */
function forgetProgressGeneration(userId: string): void {
  try {
    const { [userId]: mine, ...others } = JSON.parse(localStorage.getItem(PROGRESS_GENERATION_KEY) ?? '{}') as Record<string, unknown>
    if (mine === undefined) return
    if (Object.keys(others).length === 0) localStorage.removeItem(PROGRESS_GENERATION_KEY)
    else localStorage.setItem(PROGRESS_GENERATION_KEY, JSON.stringify(others))
  } catch {
    // Unreadable or blocked: nothing of the account can be told apart.
  }
}

/**
 * After an account was deleted: removes what is its own, never what is another
 * account's, signed in or not (#768). `userId`: its session may have ended by
 * now, so the caller says whose it was. `othersOpened`: someone else has used
 * the app since the deletion was sent, so what the phone keeps without an owner
 * may be theirs and stays. A new store that several accounts share needs a line here.
 */
export function clearLocalAccountData(userId: string | null, othersOpened = false): void {
  if (userId) {
    removeKeysOf(userId)
    forgetProgressGeneration(userId)
    forgetAiScanChoice(userId)
    forgetFriendRequestAddressesOf(userId)
    forgetAnalyticsAccount(userId)
    forgetDeletedAccount(userId)
    if (savedProOwner() === userId) removeKeys([PRO_STORAGE_KEY, PRO_PLAN_STORAGE_KEY])
  }
  if (othersOpened) return
  removeKeys([...LOCAL_PROGRESS_KEYS, LEGACY_PRO_STORAGE_KEY, rankingPromptSnoozeKey(null)])
  if (savedProOwner() === null) removeKeys([PRO_STORAGE_KEY, PRO_PLAN_STORAGE_KEY])
  // It may say that a guest's wines are still on the phone.
  forgetEndedAccount()
}
