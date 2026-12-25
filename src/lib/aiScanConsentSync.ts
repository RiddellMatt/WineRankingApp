import type { User } from '@supabase/supabase-js'
import { cantReachAccount } from './accountAway'
import {
  aiScanConsent,
  mergeAccountChoice,
  parseAiScanChoice,
  recordAiScanChoice,
  storedAiScanChoice,
  type AiScanChoice,
} from './aiScanConsent'
import { track } from './analytics'
import { getSupabase } from './supabase'

/** In the account's sign-in metadata, next to `analytics_opt_out`, so it survives a reinstall. */
export const ACCOUNT_KEY = 'ai_scan_consent'

const saving = new Set<string>()

/** Sends the phone's choice to the account. If that fails, the phone's copy stands and `syncAiScanConsent` tries again. */
async function saveToAccount(userId: string): Promise<void> {
  const choice = storedAiScanChoice(userId)
  if (!choice || saving.has(userId) || cantReachAccount()) return
  saving.add(userId)
  try {
    const { auth } = getSupabase()
    const { data } = await auth.getSession()
    // Someone else has signed in meanwhile: this isn't theirs.
    if (data.session?.user.id !== userId) return
    // `account` says whose it is, in case they sign in while this is on its way.
    const { error } = await auth.updateUser({ data: { [ACCOUNT_KEY]: { ...choice, account: userId } } })
    if (error) throw error
  } catch (err) {
    console.warn('Saving the AI scan choice to the account failed:', err)
  } finally {
    saving.delete(userId)
  }
  // Changed again while that was on its way.
  if (storedAiScanChoice(userId)?.at !== choice.at) await saveToAccount(userId)
}

function accountChoice(user: User): AiScanChoice | null {
  const raw = user.user_metadata?.[ACCOUNT_KEY] as { account?: unknown } | null | undefined
  return raw?.account === user.id ? parseAiScanChoice(raw) : null
}

/** With the account open and in reach: the newer of the two copies wins, on both sides. */
export function syncAiScanConsent(user: User): void {
  if (mergeAccountChoice(user.id, accountChoice(user))) void saveToAccount(user.id)
}

/** The person answered: on the sheet, or with the switch in settings. */
export function chooseAiScan(
  userId: string,
  allowed: boolean,
  source: { from: 'sheet'; kind: 'menu' | 'shelf' | 'label' } | { from: 'settings' },
): void {
  // "Not now" when it is already off changes nothing.
  if (aiScanConsent(userId) === (allowed ? 'allowed' : 'off')) return
  recordAiScanChoice(userId, allowed)
  track({ name: 'ai_scan_consent', props: { choice: allowed ? 'allow' : 'decline', ...source } })
  void saveToAccount(userId)
}
