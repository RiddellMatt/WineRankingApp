/**
 * Free trial rules shared by the Edge Functions and the app.
 * Store trials (App Store, Google Play) are set up in each store; this length
 * applies to website checkout and should match them.
 */
export const WEB_TRIAL_DAYS = 14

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

export type TrialStore = 'app_store' | 'play_store' | 'stripe' | 'other'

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
