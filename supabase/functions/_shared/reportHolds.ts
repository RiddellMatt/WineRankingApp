import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1'
import { each, measureStored } from './evidence.ts'
import { secretKey } from './keys.ts'

/**
 * Keeps a report, and the photos it is about, for 90 days after one of its
 * accounts is deleted (#1138, docs/REPORTS.md). The database decides what and
 * how long (20270118_report_holds.sql); this copies and removes the files.
 * Nothing here throws, and no name, path or message from Supabase gets out: a
 * failure is named by its step.
 */
const HOLD_BUCKET = 'report-holds'
/**
 * From the start, when a deletion stops waiting for each step. With 1 second that the
 * database can wait while the account goes, and 2 to report a failure: 15 at most.
 */
const DELETION_MS = { record: 4_000, list: 6_000, copy: 10_000, confirm: 12_000 }
/** The daily job: for copying, and for any other call. */
const DAILY_COPY_MS = 45_000
const CALL_MS = 10_000
const COPIES_AT_ONCE = 6
const REMOVE = 100

interface WaitingFile {
  held_as: string
  bucket: string
  path: string
  size: number | null
}

/** `work`, or an error once `until` has passed. What is still running is left alone. */
async function within<T>(work: PromiseLike<T>, until: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('Too slow')), Math.max(0, until - Date.now()))
  })
  try {
    return await Promise.race([work, late])
  } finally {
    clearTimeout(timer)
  }
}

/** Null: the migration isn't applied. */
async function call<T>(admin: SupabaseClient, fn: string, args: Record<string, unknown>, until: number): Promise<T | null> {
  const { data, error } = await within(admin.rpc(fn, args), until)
  if (error?.code === 'PGRST202') return null
  if (error || data === null) throw new Error('Failed')
  return data as T
}

/** Copies each file, and returns the copies whose real size is the original's. An existing copy is never overwritten. */
async function copyAndMeasure(admin: SupabaseClient, files: WaitingFile[], until: number): Promise<string[]> {
  const url = Deno.env.get('SUPABASE_URL')!
  const measure = measureStored(url, secretKey()!, fetch, HOLD_BUCKET)
  const held: string[] = []
  await each(files, COPIES_AT_ONCE, until, async ({ bucket, path, held_as, size }) => {
    try {
      // Refused when an earlier try made the copy. Then that one is measured.
      await within(admin.storage.from(bucket).copy(path, held_as, { destinationBucket: HOLD_BUCKET }), until)
      if (size !== null && (await within(measure(held_as, size), until)) === size) held.push(held_as)
    } catch {
      // Stays waiting. The daily job tries again.
    }
  })
  return held
}

export interface DeletionHold {
  /** Files the deletion has to leave, as '<bucket>/<path>'. Their owner is cleared. */
  keep: Set<string>
  /** The step that failed. */
  failed: 'record' | 'list' | 'copy' | 'confirm' | null
}

/**
 * For delete-account, before it removes any file. The reports are saved first, in a
 * call of their own. Whatever fails or hangs, it answers in 12 seconds. If it can't
 * confirm what may stay, nothing stays: the deletion comes first.
 */
export async function holdForDeletion(admin: SupabaseClient, userId: string): Promise<DeletionHold> {
  const start = Date.now()
  let step: NonNullable<DeletionHold['failed']> = 'record'
  try {
    if (!(await call<boolean>(admin, 'report_hold_save', { for_account: userId }, start + DELETION_MS.record))) return { keep: new Set(), failed: null }
    step = 'list'
    const files = await call<WaitingFile[]>(admin, 'report_hold_start', { for_account: userId }, start + DELETION_MS.list)
    if (!files?.length) return { keep: new Set(), failed: null }
    step = 'copy'
    const held = await copyAndMeasure(admin, files, start + DELETION_MS.copy)
    step = 'confirm'
    const keep = await call<string[]>(admin, 'report_hold_confirm', { held, for_account: userId }, start + DELETION_MS.confirm)
    return { keep: new Set(keep), failed: null }
  } catch {
    return { keep: new Set(), failed: step }
  }
}

export interface ReportHoldsResult {
  /** Copied and confirmed in this run. */
  held: number
  /** Not copied yet. */
  waiting: number
  /** Originals removed. */
  originals: number
  /** Holds that ended, with their files. */
  ended: number
  errors: string[]
}

/** The daily job: copies what is waiting, removes what was left behind, and ends holds after their date. Null: no migration. */
export async function cleanReportHolds(admin: SupabaseClient): Promise<ReportHoldsResult | null> {
  const result: ReportHoldsResult = { held: 0, waiting: 0, originals: 0, ended: 0, errors: [] }
  const soon = () => Date.now() + CALL_MS
  let step = 'list'
  /** Takes '<bucket>/<path>', and counts what went. */
  const remove = async (files: string[]): Promise<number> => {
    let gone = 0
    for (const bucket of new Set(files.map((file) => file.slice(0, file.indexOf('/'))))) {
      const paths = files.filter((file) => file.startsWith(`${bucket}/`)).map((file) => file.slice(bucket.length + 1))
      for (let i = 0; i < paths.length; i += REMOVE) {
        const { data, error } = await within(admin.storage.from(bucket).remove(paths.slice(i, i + REMOVE)), soon())
        if (error) throw error
        gone += data?.length ?? 0
      }
    }
    return gone
  }
  try {
    const files = await call<WaitingFile[]>(admin, 'report_hold_start', { for_account: null }, soon())
    if (!files) return null
    if (files.length > 0) {
      step = 'copy'
      const held = await copyAndMeasure(admin, files, Date.now() + DAILY_COPY_MS)
      // If this fails, stop: below, a file that is held could pass for one that never was.
      step = 'confirm'
      await call(admin, 'report_hold_confirm', { held }, soon())
      result.held = held.length
      result.waiting = files.length - held.length
    }
    step = 'due'
    const due = await call<{ originals: string[]; copies: string[] }>(admin, 'report_hold_due', {}, soon())
    step = 'originals'
    result.originals = await remove(due?.originals ?? [])
    step = 'copies'
    await remove((due?.copies ?? []).map((name) => `${HOLD_BUCKET}/${name}`))
    step = 'end'
    result.ended = (await call<number>(admin, 'report_hold_end', {}, soon())) ?? 0
  } catch {
    result.errors.push(`report holds: ${step}`)
  }
  return result
}
