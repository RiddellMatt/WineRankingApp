import { useSyncExternalStore } from 'react'
import { FREE_AI_SCANS, freeAiScansFor } from '../../supabase/functions/_shared/scanQuota'
import { getSupabase } from './supabase'

/**
 * Free AI scans left on this account: one lifetime allowance shared by label,
 * menu and shelf scans. The server enforces it; this copy keeps every scan
 * screen showing the same number.
 */
let left = FREE_AI_SCANS
const listeners = new Set<() => void>()

export function freeScansLeft(): number {
  return left
}

export function setFreeScansLeft(value: number): void {
  const next = Math.max(0, Math.floor(value))
  if (next === left) return
  left = next
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function useFreeScansLeft(): number {
  return useSyncExternalStore(subscribe, freeScansLeft, freeScansLeft)
}

/** Free scans left, from the scans used so far and any referral bonus. */
export function remainingFreeScans(used: number, bonus = 0, isGuest = false): number {
  return Math.max(0, freeAiScansFor(isGuest) + Math.max(0, bonus) - Math.max(0, used))
}

let reads = 0
let shownRead = 0

/** Read the account's scan history to show the right number: before the first scan, and once one was given back (#957). */
export async function refreshFreeScansLeft(userId: string, isGuest = false): Promise<void> {
  const read = ++reads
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
    if (read < shownRead) return
    shownRead = read
    setFreeScansLeft(remainingFreeScans(labels + menus, bonus, isGuest))
  } catch {
    // Keep the last known number; the server still decides each scan.
  }
}
