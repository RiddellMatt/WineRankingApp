import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1'
import { removeAccountFiles } from './accountFiles.ts'

/** The most a run deletes. leftover_guests gives no more either (20270114_leftover_guests.sql). */
const MOST = 20
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/

/** Counts only: no id, path or message ever leaves this file. */
export interface LeftoverGuestsResult {
  dryRun: boolean
  /** In a dry run, how many would be deleted. */
  due: number
  deleted: number
  /** By reason, as leftover_guest_kept names them. */
  kept: Record<string, number>
  /** By the step that failed. Tried again the next day, with every check. */
  failed: Partial<Record<'list' | 'check' | 'files' | 'account', number>>
}

interface Answer {
  due: string[]
  kept: Record<string, number>
}

/** The only value that deletes anything. Unset, misspelled or anything else is a dry run. */
export const deletesLeftoverGuests = (setting: string | undefined): boolean => setting === 'on'

/**
 * Deletes the guest accounts whose wines were all brought into another account
 * 30 days ago (#1030), with the same steps as delete-account. The database
 * decides which, and is asked again right before the files go and right before
 * the account does. A dry run only counts. Null: the migration isn't applied.
 * Never throws.
 */
export async function deleteLeftoverGuests(admin: SupabaseClient, live: boolean): Promise<LeftoverGuestsResult | null> {
  const result: LeftoverGuestsResult = { dryRun: !live, due: 0, deleted: 0, kept: {}, failed: {} }
  const keep = (why: string, count = 1) => void (result.kept[why] = (result.kept[why] ?? 0) + count)
  let step: keyof LeftoverGuestsResult['failed'] = 'list'
  const fail = () => void (result.failed[step] = (result.failed[step] ?? 0) + 1)

  let due: string[]
  try {
    const answer = await ask(admin, null)
    if (!answer) return null
    for (const [why, count] of Object.entries(answer.kept)) keep(why, count)
    due = answer.due.slice(0, MOST)
    result.due = due.length
  } catch {
    fail()
    return result
  }
  if (live !== true) return result

  for (const guest of due) {
    /** Kept after all, or gone since the list was made: false. */
    const mayGo = async () => {
      step = 'check'
      const now = await ask(admin, guest)
      if (now?.due.length === 1 && now.due[0] === guest) return true
      for (const why of Object.keys(now?.kept ?? {})) keep(why)
      return false
    }
    try {
      if (!(await mayGo())) continue
      step = 'files'
      await removeAccountFiles(admin, guest)
      if (!(await mayGo())) continue
      step = 'account'
      const { error } = await admin.auth.admin.deleteUser(guest)
      if (error) throw error
      result.deleted++
    } catch {
      fail()
    }
  }
  return result
}

/** Null without the migration. Throws on an error, and on an answer that isn't one. */
async function ask(admin: SupabaseClient, guest: string | null): Promise<Answer | null> {
  const { data, error } = await admin.rpc('leftover_guests', { for_guest: guest, most: MOST })
  if (error?.code === 'PGRST202') return null
  if (error) throw error
  const { due, kept } = (data ?? {}) as Partial<Answer>
  if (!Array.isArray(due) || !due.every((id) => typeof id === 'string' && UUID.test(id)) || typeof kept !== 'object' || kept === null) {
    throw new Error('leftover_guests: unexpected answer')
  }
  return { due, kept }
}

/** One flat set of counts, for the log and the error report. Null when there is nothing to say. */
export function leftoverCounts({ dryRun, due, deleted, kept, failed }: LeftoverGuestsResult): Record<string, number | boolean> | null {
  const counts = {
    ...Object.fromEntries(Object.entries(kept).map(([why, count]) => [`kept_${why}`, count])),
    ...Object.fromEntries(Object.entries(failed).map(([step, count]) => [`failed_${step}`, count])),
  }
  if (due === 0 && Object.keys(counts).length === 0) return null
  return { dry_run: dryRun, due, deleted, ...counts }
}
