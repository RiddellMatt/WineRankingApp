import {
  LEGACY_PRO_STORAGE_KEY,
  LEGACY_WINE_STORAGE_KEY,
  PRO_PLAN_STORAGE_KEY,
  PRO_STORAGE_KEY,
  STORAGE_PREFIX,
  WINE_STORAGE_KEY,
} from '../brand'
import { forgetAiScanChoices } from './aiScanConsent'
import { cellarCacheKey, cellarOutboxKey } from './cellarSync'
import { NAME_PROMPT_PREFIX } from './displayName'
import { forgetEndedAccount } from './endedAccount'
import { forgetFriendRequestAddresses } from './friendRequestAddresses'
import { clearGuestCarryOver } from './guestCarryOver'
import { heldBackWinesKey } from './heldBackWines'
import { installSource } from './installSource'
import { RANKING_PROMPT_SNOOZE_PREFIX, rankingPromptSnoozeKey } from './ranking'
import { activeProgressUserId, badgeTiersStorageKey, journeyCompletionsStorageKey } from './progressStorage'

/** On-device copies of the account. Theme, app icon, and the iOS 21+ shop confirmation stay; they are device preferences. */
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
  ])
}

/**
 * Signed-in cellar copies and unsent changes (`cellarSync.ts`), and the ranking
 * question's snoozes (`ranking.ts`) and the name card's (`namePrompt.ts`), for every account on this phone.
 */
function removeCellarCopies(): void {
  try {
    const prefixes = [
      `${STORAGE_PREFIX}.cellar-cache.v1.`,
      `${STORAGE_PREFIX}.cellar-outbox.v1.`,
      RANKING_PROMPT_SNOOZE_PREFIX,
      NAME_PROMPT_PREFIX,
    ]
    const keys: string[] = []
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i)
      if (key && prefixes.some((p) => key.startsWith(p))) keys.push(key)
    }
    removeKeys(keys)
  } catch {
    // Private mode or a blocked storage API.
  }
}

/** `userId`: the deleted account. Its session may have ended by now, so the caller says whose it was. */
export function clearLocalAccountData(userId = activeProgressUserId()): void {
  removeKeys(LOCAL_ACCOUNT_KEYS)
  forgetFriendRequestAddresses()
  installSource.forgetAccounts()
  forgetAiScanChoices()
  removeCellarCopies()
  // Only the deleted account's: someone else's wait for Pro on this phone too (#877).
  if (!userId) return
  removeKeys([heldBackWinesKey(userId)])
  clearGuestCarryOver(userId)
  // It may say that a guest's wines are still on the phone.
  forgetEndedAccount()
}
