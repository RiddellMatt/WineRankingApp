import { useSyncExternalStore } from 'react'
import { freeAiScansFor } from '../../supabase/functions/_shared/scanQuota'
import { getSupabase } from './supabase'

/**
 * Free AI scans left on each account: one lifetime allowance shared by label,
 * menu and shelf scans. The server enforces it; this copy keeps every scan
 * screen showing the same number. Kept by account, so a count that arrives
 * after someone else signed in is never shown to them (#957).
 */
const left = new Map<string, number>()
const listeners = new Set<() => void>()

/** Null until the account's count is known: show no number, and let the server decide a scan. */
export function freeScansLeft(userId: string | null | undefined): number | null {
  return (userId ? left.get(userId) : undefined) ?? null
}

export function setFreeScansLeft(userId: string | null | undefined, value: number): void {
  const next = Math.max(0, Math.floor(value))
  if (!userId || next === left.get(userId)) return
  left.set(userId, next)
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function useFreeScansLeft(userId: string | null | undefined): number | null {
  const now = () => freeScansLeft(userId)
  return useSyncExternalStore(subscribe, now, now)
}

/** Free scans left, from the scans used so far and any referral bonus. */
export function remainingFreeScans(used: number, bonus = 0, isGuest = false): number {
  return Math.max(0, freeAiScansFor(isGuest) + Math.max(0, bonus) - Math.max(0, used))
}

let reads = 0
/** The latest read shown, by account. */
const shownRead = new Map<string, number>()
/** Accounts last counted as a guest's, which has fewer free scans. */
const guests = new Set<string>()

/** The guest saved the account, which has more: their 0 no longer holds, even if the new count can't be read (#1070). */
function forgetGuestCount(userId: string, read: number): void {
  // Nor does a guest's count still on its way.
  shownRead.set(userId, read)
  if (left.get(userId) !== 0) return
  left.delete(userId)
  for (const listener of listeners) listener()
}

/** Read the account's scan history to show the right number: before the first scan, and once one was given back (#957). */
export async function refreshFreeScansLeft(userId: string, isGuest = false): Promise<void> {
  const read = ++reads
  if (isGuest) guests.add(userId)
  else if (guests.delete(userId)) forgetGuestCount(userId, read)
  const supabase = getSupabase()
  const countRows = async (table: 'label_scan_usage' | 'menu_scan_usage') => {
    const query = () =>
      supabase.from(table).select('*', { count: 'exact', head: true }).eq('user_id', userId)
    // Failed and empty scans keep a row with counted = false; they don't use a scan.
    const counted = await query().eq('counted', true)
    if (!counted.error) return counted.count ?? 0
    // Before the counted column exists, every row was a used scan.
    const all = await query()
    if (all.error) throw all.error
    return all.count ?? 0
  }
  try {
    const [labels, menus, profile] = await Promise.all([
      countRows('label_scan_usage'),
      countRows('menu_scan_usage'),
      supabase.from('profiles').select('bonus_menu_scans').eq('id', userId).maybeSingle(),
    ])
    const bonus = profile.error ? 0 : Number(profile.data?.bonus_menu_scans ?? 0)
    // One that was asked for later has answered already.
    if (read < (shownRead.get(userId) ?? 0)) return
    shownRead.set(userId, read)
    setFreeScansLeft(userId, remainingFreeScans(labels + menus, bonus, isGuest))
  } catch {
    // Keep the last known number; the server still decides each scan.
  }
}
