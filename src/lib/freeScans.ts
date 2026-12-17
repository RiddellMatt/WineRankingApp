import { useSyncExternalStore } from 'react'
import {
  freeScansFor,
  scansGainedBySaving,
  type ScanUsageKind,
} from '../../supabase/functions/_shared/scanQuota'
import { getSupabase } from './supabase'

/**
 * Free AI scans left on this account, per kind: wine-list and shelf scans
 * share one lifetime allowance, label scans have their own. The server
 * enforces both; this copy keeps every scan screen showing the same numbers.
 */
const left: Record<ScanUsageKind, number> = {
  menu: freeScansFor('menu', false),
  label: freeScansFor('label', false),
}
const listeners = new Set<() => void>()

export function freeScansLeft(kind: ScanUsageKind): number {
  return left[kind]
}

export function setFreeScansLeft(kind: ScanUsageKind, value: number): void {
  const next = Math.max(0, Math.floor(value))
  if (next === left[kind]) return
  left[kind] = next
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function useFreeScansLeft(kind: ScanUsageKind): number {
  const get = () => left[kind]
  return useSyncExternalStore(subscribe, get, get)
}

/** Free scans of one kind left, from the scans used so far and any referral bonus (wine lists only). */
export function remainingFreeScans(
  kind: ScanUsageKind,
  used: number,
  bonus = 0,
  isGuest = false,
): number {
  const extra = kind === 'menu' ? Math.max(0, bonus) : 0
  return Math.max(0, freeScansFor(kind, isGuest) + extra - Math.max(0, used))
}

/**
 * The one line every screen shows for free scans of a kind, so the numbers
 * and wording never disagree. Null for Pro, whose monthly count shows after a
 * scan instead.
 */
export function freeScanLine(kind: ScanUsageKind, remaining: number, isGuest: boolean): string {
  const gain = isGuest ? scansGainedBySaving(kind) : 0
  const save = gain > 0 ? ` Save your account for ${gain} more.` : ''
  if (kind === 'menu') {
    const count =
      remaining > 0
        ? `${remaining} free wine-list scan${remaining === 1 ? '' : 's'} left.`
        : 'No free wine-list scans left.'
    return count + save
  }
  if (remaining > 0) return `${remaining} free AI label scan${remaining === 1 ? '' : 's'} left.${save}`
  if (gain > 0) return `Labels are read on this phone.${save.replace(' more', ' free AI label scans')}`
  return 'Labels are read on this phone. Pro reads them with AI.'
}

/** Read the account's scan history to show the right numbers before the first scan. */
export async function refreshFreeScansLeft(userId: string, isGuest = false): Promise<void> {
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
    setFreeScansLeft('menu', remainingFreeScans('menu', menus, bonus, isGuest))
    setFreeScansLeft('label', remainingFreeScans('label', labels, 0, isGuest))
  } catch {
    // Keep the last known numbers; the server still decides each scan.
  }
}
