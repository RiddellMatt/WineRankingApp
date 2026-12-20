/**
 * Free trial rules shared by the Edge Functions and the app. The trial itself
 * (14 days on yearly) is set up in App Store Connect and Google Play Console.
 */

/** The reminder push goes out this many days before a trial ends. */
export const TRIAL_REMINDER_DAYS_BEFORE = 2

const DAY_MS = 24 * 60 * 60 * 1000

export interface TrialRow {
  ends_at: string
  cancelled_at?: string | null
  converted_at?: string | null
  reminder_sent_at?: string | null
}

/** True when an open trial ends within the reminder window and hasn't been reminded. */
export function trialReminderDue(trial: TrialRow, nowMs: number): boolean {
  if (trial.cancelled_at || trial.converted_at || trial.reminder_sent_at) return false
  const ends = Date.parse(trial.ends_at)
  if (!Number.isFinite(ends)) return false
  return ends > nowMs && ends - nowMs <= TRIAL_REMINDER_DAYS_BEFORE * DAY_MS
}

/** True while a trial is running and still set to turn into a paid plan. */
export function trialIsActive(trial: TrialRow | null | undefined, nowMs: number): boolean {
  if (!trial || trial.converted_at) return false
  const ends = Date.parse(trial.ends_at)
  return Number.isFinite(ends) && ends > nowMs
}

export type TrialStore = 'app_store' | 'play_store' | 'other'

/**
 * Maps RevenueCat's event `store` to the value saved in pro_trials.store.
 * Purchases are in-app only, so anything but Apple and Google is 'other'.
 */
export function trialStore(store: string | null | undefined): TrialStore {
  if (store === 'APP_STORE' || store === 'MAC_APP_STORE') return 'app_store'
  if (store === 'PLAY_STORE') return 'play_store'
  return 'other'
}

/**
 * True when a RevenueCat event starts a free trial. A first purchase arrives
 * as INITIAL_PURCHASE; someone resubscribing after an earlier subscription
 * expired arrives as RENEWAL. Both carry period_type TRIAL.
 */
export function eventStartsTrial(eventType: string, periodType: string | null | undefined): boolean {
  return periodType === 'TRIAL' && (eventType === 'INITIAL_PURCHASE' || eventType === 'RENEWAL')
}

export function trialStoreName(store: string): string {
  if (store === 'play_store') return 'Google Play'
  if (store === 'app_store') return 'the App Store'
  return 'Settings'
}

export function trialReminderMessage(
  trial: TrialRow & { store: string },
  nowMs: number,
): { title: string; body: string } {
  const days = Math.max(1, Math.round((Date.parse(trial.ends_at) - nowMs) / DAY_MS))
  const when = days === 1 ? 'tomorrow' : `in ${days} days`
  return {
    title: `Your Decanti Pro trial ends ${when}`,
    body: `Do nothing to keep Pro. To stop before you're charged, cancel in ${trialStoreName(trial.store)}.`,
  }
}
