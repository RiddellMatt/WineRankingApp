import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1'

/**
 * Copies the files of a reported account to the private `evidence` bucket and
 * keeps a record of the rows that belong with them (#828, docs/REPORTS.md).
 * Storage copies and moves each file itself: nothing here downloads or opens one.
 *
 * In `evidence`, one folder per report:
 *   {report}/records/{time}.json   written first in every run: the rows, and every file known so far
 *   {report}/files/{hash}.{ext}    one per version of a file, named in the record as `held_as`
 *   {report}/originals/{hash}.{ext}  an original taken off its public address, under the name of its copy
 *   {report}/doubts/{time}.json    copies that can't be tied to one version; they don't count as held
 *   {report}/results/{time}.json   written last: by path, what isn't held or removed yet, and the originals taken
 * Nothing in that folder is ever overwritten or deleted here, and no original
 * is deleted either: it is moved in. Storage moves whatever is there at that
 * moment, or refuses if it changes meanwhile (read in its code and tested on
 * 1.112.1, what production ran on 2026-12-31).
 *
 * The answer and the logs carry counts and the report ID only. Messages from
 * Supabase can hold a path, so they are never passed on: a failure is named by
 * the step it happened in (EvidenceError).
 */
export const EVIDENCE_BUCKET = 'evidence'
/** The only buckets files are taken from. The same list is in evidence_files (20270113_evidence_store.sql). */
export const SOURCE_BUCKETS = ['avatars', 'wine-photos', 'share-cards', 'ai-scan-uploads'] as const

const MAX_PATHS = 1000
/** When to start no more of each, from the start of the run. Supabase ends a request at 150 seconds. */
const UNTIL_MS = { copy: 80_000, measure: 100_000, move: 115_000 }
const COPIES_AT_ONCE = 6
const MEASURES_AT_ONCE = 20
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/
const DAY_MS = 24 * 60 * 60 * 1000

export interface EvidenceRequest {
  reportId: string
  /** Files outside the account's own folders, as '<bucket>/<path>'. */
  extra: string[]
  /** Originals to remove once their copy is confirmed, as '<bucket>/<path>'. */
  remove: string[]
  /** The day the report went to NCMEC, YYYY-MM-DD. */
  ncmecReportedOn: string | null
}

/** A file as Storage has it now. */
interface SourceFile {
  bucket: string
  path: string
  size: number | null
  type: string | null
  /** New each time the file is replaced. */
  version: string
  created_at: string
  updated_at: string
}

interface KnownFile extends SourceFile {
  held_as: string
}

interface Rows {
  account_id: string | null
  report: { created_at: string } | null
  account: { email: string | null; created_at: string } | null
  profile: { avatar_url?: string | null } | null
  wines: { photo_urls?: string[] | null }[]
  wine_shares: { user_id: string; image_path: string }[]
  top_list_shares: unknown[]
}

interface EvidenceRecord {
  report_id: string
  account_id: string
  held_at: string
  /** Delete the folder after this day, unless police or NCMEC asked us to keep it. */
  keep_until: string
  ncmec_reported_on: string | null
  rows: Rows
  /** Asked for by name, and found. Only these may be removed from outside the account's folders. */
  extra: string[]
  files: KnownFile[]
}

export interface EvidenceAnswer {
  ok: boolean
  report_id: string
  held: number
  /** Still there, and not copied yet. Run it again. By bucket. */
  not_held: Record<string, number>
  /** Gone before they could be copied. Running it again can't bring them back. By bucket. */
  missing: Record<string, number>
  /** Paths in `extra` that name no file: a typing mistake, or already gone. */
  extra_not_found: number
  removed: number
  not_removed: number
  run_again: boolean
}

/** `message` is the step that failed, safe to log and to answer with. */
export class EvidenceError extends Error {
  status: number
  constructor(message: string, status = 500) {
    super(message)
    this.name = 'EvidenceError'
    this.status = status
  }
}

/** The request, or what is wrong with it, without repeating any of it. */
export function parseEvidenceRequest(body: unknown, now = Date.now()): EvidenceRequest | string {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return 'Send a JSON object.'
  const { report_id, extra = [], remove = [], ncmec_reported_on = null, ...rest } = body as Record<string, unknown>
  // A misspelled field must not pass for "nothing to remove".
  if (Object.keys(rest).length > 0) return 'Only report_id, extra, remove and ncmec_reported_on are accepted.'
  const reportId = typeof report_id === 'string' ? report_id.trim().toLowerCase() : ''
  if (!UUID.test(reportId)) return 'report_id must be the ID of a report.'
  if (!isPathList(extra)) return `extra must be a list of ${PATHS}`
  if (!isPathList(remove)) return `remove must be a list of ${PATHS}`
  if (ncmec_reported_on !== null && !isPastDay(ncmec_reported_on, now)) {
    return 'ncmec_reported_on must be a day that is not in the future, as YYYY-MM-DD.'
  }
  return { reportId, extra: [...new Set(extra)], remove: [...new Set(remove)], ncmecReportedOn: ncmec_reported_on as string | null }
}

const PATHS = `at most ${MAX_PATHS} files as bucket/path, in ${SOURCE_BUCKETS.join(', ')}.`

function isPathList(value: unknown): value is string[] {
  return (
    Array.isArray(value) &&
    value.length <= MAX_PATHS &&
    value.every((path) => typeof path === 'string' && SOURCE_BUCKETS.some((bucket) => path.startsWith(`${bucket}/`) && path.length > bucket.length + 1))
  )
}

function isPastDay(value: unknown, now: number): boolean {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const time = Date.parse(`${value}T00:00:00Z`)
  // Date.parse takes some days that don't exist, such as 31 February. A day's slack for time zones.
  return Number.isFinite(time) && new Date(time).toISOString().startsWith(value) && time <= now + DAY_MS
}

/** Runs `work` on each item, some at the same time, and starts no more after `until`. */
export async function each<T>(items: T[], atOnce: number, until: number, work: (item: T) => Promise<void>): Promise<void> {
  const waiting = [...items]
  const next = async () => {
    while (waiting.length > 0 && Date.now() < until) await work(waiting.shift()!)
  }
  await Promise.all(Array.from({ length: atOnce }, next))
}

/** One year on. */
function yearAfter(day: string): string {
  const date = new Date(`${day.slice(0, 10)}T00:00:00Z`)
  date.setUTCFullYear(date.getUTCFullYear() + 1)
  return date.toISOString().slice(0, 10)
}

const fullPath = (file: { bucket: string; path: string }) => `${file.bucket}/${file.path}`

/**
 * Where a version of a file is held. A hash, because a path can be as long as
 * Storage allows, which leaves no room for the folder in front of it. The
 * version is part of it, so a replaced file is held next to the earlier one.
 */
async function heldAs(reportId: string, file: SourceFile): Promise<string> {
  const bytes = new TextEncoder().encode(JSON.stringify([file.bucket, file.path, file.version]))
  const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map((b) => b.toString(16).padStart(2, '0')).join('')
  const ext = /\.([A-Za-z0-9]{1,5})$/.exec(file.path)?.[1]
  return `${reportId}/files/${hash}${ext ? `.${ext.toLowerCase()}` : ''}`
}

/** Where the original of a held file goes when it is taken down. */
const originalAs = (file: KnownFile) => file.held_as.replace('/files/', '/originals/')

/** The size of what is stored in the bucket under a name, or null if that can't be told now. */
export type Measure = (name: string, expected: number) => Promise<number | null>

/**
 * Asks for the first byte only: the answer says how long the stored file is.
 * The size on a copy's row, which `info` and HEAD give, is the original's.
 */
export function measureStored(storageUrl: string, key: string, fetcher: typeof fetch, bucket = EVIDENCE_BUCKET): Measure {
  return async (name, expected) => {
    try {
      const res = await fetcher(`${storageUrl}/storage/v1/object/${bucket}/${name}`, {
        // An empty file has no first byte to ask for.
        headers: { apikey: key, Authorization: `Bearer ${key}`, 'Accept-Encoding': 'identity', ...(expected > 0 && { Range: 'bytes=0-0' }) },
      })
      await res.body?.cancel()
      const size = res.status === 206 ? /\/(\d+)$/.exec(res.headers.get('content-range') ?? '')?.[1] : res.ok ? res.headers.get('content-length') : null
      return size ? Number(size) : null
    } catch {
      return null
    }
  }
}

/**
 * The files the rows name. A wine's photo can be in another folder than its
 * owner's: a guest's wines keep their old addresses after a move (#947).
 */
function namedByRows(rows: Rows, storageUrl: string): string[] {
  const prefix = `${storageUrl}/storage/v1/object/public/`
  const urls = [rows.profile?.avatar_url, ...rows.wines.flatMap((wine) => wine.photo_urls ?? [])]
  const paths = urls
    .filter((url): url is string => typeof url === 'string' && url.startsWith(prefix))
    .map((url) => url.slice(prefix.length).split('?')[0]!)
  return [...paths, ...rows.wine_shares.filter((share) => share.user_id === rows.account_id).map((share) => `share-cards/${share.image_path}`)]
}

async function call<T>(admin: SupabaseClient, step: string, fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await admin.rpc(fn, args)
  if (error || data === null) throw new EvidenceError(step)
  return data as T
}

/** The path of everything held for the report. Refuses a bucket that is missing or public. */
async function readHeld(admin: SupabaseClient, reportId: string): Promise<Set<string>> {
  const held = await call<{ private: boolean; names: string[] }>(admin, 'reading what is held', 'evidence_held', {
    for_report: reportId,
  })
  if (!held.private) throw new EvidenceError('the evidence bucket is missing or not private')
  return new Set(held.names)
}

/** What earlier runs wrote under a folder, oldest first. */
async function readSaved<T>(admin: SupabaseClient, folder: string, held: Set<string>): Promise<T[]> {
  const saved: T[] = []
  for (const name of [...held].filter((path) => path.startsWith(folder)).sort()) {
    const { data, error } = await admin.storage.from(EVIDENCE_BUCKET).download(name)
    if (error || !data) throw new EvidenceError('reading an earlier record')
    try {
      saved.push(JSON.parse(await data.text()) as T)
    } catch {
      throw new EvidenceError('reading an earlier record')
    }
  }
  return saved
}

async function save(admin: SupabaseClient, step: string, path: string, content: unknown): Promise<void> {
  const body = new Blob([JSON.stringify(content, null, 2)], { type: 'application/json' })
  const { error } = await admin.storage.from(EVIDENCE_BUCKET).upload(path, body, { contentType: 'application/json', upsert: false })
  if (error) throw new EvidenceError(step)
}

function countByBucket(files: { bucket: string }[]): Record<string, number> {
  const counts: Record<string, number> = {}
  for (const { bucket } of files) counts[bucket] = (counts[bucket] ?? 0) + 1
  return counts
}

export async function holdEvidence(
  admin: SupabaseClient,
  { reportId, extra, remove, ncmecReportedOn }: EvidenceRequest,
  storageUrl: string,
  measure: Measure,
  untilMs = UNTIL_MS,
): Promise<EvidenceAnswer> {
  const startedAt = Date.now()
  const heldAt = new Date().toISOString()
  // Two runs at the same moment each write their own.
  const fileName = `${heldAt.replace(/[:.]/g, '-')}-${crypto.randomUUID().slice(0, 8)}.json`

  const before = await readHeld(admin, reportId)
  const records = await readSaved<EvidenceRecord>(admin, `${reportId}/records/`, before)
  const doubts = await readSaved<{ held_as: string[] }>(admin, `${reportId}/doubts/`, before)
  const doubtful = new Set(doubts.flatMap((doubt) => doubt.held_as))
  const extraSoFar = [...new Set([...records.flatMap((record) => record.extra), ...extra])]
  // The report goes with either account, so from the second run on the record stands in for it.
  const rows = await call<Rows>(admin, 'reading the rows', 'evidence_rows', {
    for_report: reportId,
    for_account: records[0]?.account_id ?? null,
    share_cards: extraSoFar.filter((path) => path.startsWith('share-cards/')).map((path) => path.slice('share-cards/'.length)),
  })
  const account = rows.account_id
  if (!account) throw new EvidenceError('there is no such report, and nothing is held for it', 404)

  const named = [...new Set([rows, ...records.map((record) => record.rows)].flatMap((some) => namedByRows(some, storageUrl)))]
  const known = new Map<string, KnownFile>()
  for (const file of records.flatMap((record) => record.files)) known.set(file.held_as, file)
  const paths = [...new Set([...extraSoFar, ...named, ...[...known.values()].map(fullPath)])]
  const readSource = () => call<SourceFile[]>(admin, 'listing the files', 'evidence_files', { for_account: account, paths })

  for (const file of await readSource()) {
    const held_as = await heldAs(reportId, file)
    if (!known.has(held_as)) known.set(held_as, { ...file, held_as })
  }
  const files = [...known.values()]
  const knownPaths = new Set(files.map(fullPath))
  const foundExtra = extraSoFar.filter((path) => knownPaths.has(path))

  const ncmec = ncmecReportedOn ?? records.map((record) => record.ncmec_reported_on).filter((day) => day !== null).sort().at(-1) ?? null
  const reportedAt = rows.report?.created_at ?? records[0]?.rows.report?.created_at ?? heldAt
  const record: EvidenceRecord = {
    report_id: reportId,
    account_id: account,
    held_at: heldAt,
    // The latest of them, so a mistyped day, or an earlier one, never shortens it.
    keep_until: [yearAfter(reportedAt), ...(ncmec ? [yearAfter(ncmec)] : []), ...records.map((earlier) => earlier.keep_until)].sort().at(-1)!,
    ncmec_reported_on: ncmec,
    rows,
    extra: foundExtra,
    files,
  }
  await save(admin, 'writing the record', `${reportId}/records/${fileName}`, record)

  await each(files.filter((file) => !before.has(file.held_as)), COPIES_AT_ONCE, startedAt + untilMs.copy, async (file) => {
    // Refused when the copy exists: only `x-upsert` would overwrite. How it went is read back below.
    await admin.storage.from(file.bucket).copy(file.path, file.held_as, { destinationBucket: EVIDENCE_BUCKET }).catch(() => undefined)
  })

  const after = await readHeld(admin, reportId)
  // The record names the version each copy is of, so the source is read again
  // after copying, and a copy that can't be tied to its version is written down.
  // Not by eTag: Storage's copy gets a new one, which on S3 can differ from the
  // original's although the bytes are the same.
  const copied = files.filter((file) => !before.has(file.held_as) && after.has(file.held_as))
  if (copied.length > 0) {
    const there = new Map((await readSource()).map((file) => [fullPath(file), file]))
    const unsure = copied.filter((file) => {
      const current = there.get(fullPath(file))
      return current !== undefined && current.version !== file.version && current.size === file.size
    })
    if (unsure.length > 0) {
      const held_as = unsure.map((file) => file.held_as)
      for (const name of held_as) doubtful.add(name)
      await save(admin, 'writing what is in doubt', `${reportId}/doubts/${fileName}`, { held_as })
    }
  }
  const sizes = new Map<string, number>()
  await each(files.filter((file) => after.has(file.held_as)), MEASURES_AT_ONCE, startedAt + untilMs.measure, async (file) => {
    const size = await measure(file.held_as, file.size ?? 1)
    if (size !== null) sizes.set(file.held_as, size)
  })
  const isHeld = (file: KnownFile) => file.size !== null && sizes.get(file.held_as) === file.size && !doubtful.has(file.held_as)

  // By path, which version is there now. A version never comes back once it is
  // replaced, so one that is still there is the one that was copied.
  const readCurrent = async () => {
    const source = await readSource()
    const versions = new Map(source.map((file) => [fullPath(file), file.version]))
    return { source, versions, has: (file: KnownFile) => versions.get(fullPath(file)) === file.version }
  }
  // Only what was listed, in the account's own folders or asked for by name, and
  // with the version that is there now confirmed as held.
  if (remove.length > 0) {
    const now = await readCurrent()
    const removable = files.filter(
      (file) =>
        remove.includes(fullPath(file)) &&
        (file.path.startsWith(`${account}/`) || foundExtra.includes(fullPath(file))) &&
        now.has(file) &&
        isHeld(file),
    )
    await each(removable, COPIES_AT_ONCE, startedAt + untilMs.move, async (file) => {
      await admin.storage.from(file.bucket).move(file.path, originalAs(file), { destinationBucket: EVIDENCE_BUCKET }).catch(() => undefined)
    })
  }
  // A moved file still belongs to the account, and Supabase says it won't delete an account that owns files.
  await call<number>(admin, 'clearing the owner of what is held', 'evidence_disown', { for_report: reportId })

  const current = await readCurrent()
  const left = current.versions
  const notCopied = files.filter((file) => !isHeld(file))
  const uploadedSince = current.source.filter((file) => !files.some((old) => fullPath(old) === fullPath(file) && old.version === file.version))
  // A copy that is there but couldn't be measured this time isn't lost: the next run measures it.
  const canStillBeHeld = (file: KnownFile) => current.has(file) || (after.has(file.held_as) && !sizes.has(file.held_as) && !doubtful.has(file.held_as))
  const notHeld = [...notCopied.filter(canStillBeHeld), ...uploadedSince]
  const seen = new Set([...knownPaths, ...uploadedSince.map(fullPath)])
  const missing = [
    ...notCopied.filter((file) => !canStillBeHeld(file)).map(({ bucket, path }) => ({ bucket, path })),
    ...named.filter((path) => !seen.has(path)).map((path) => ({ bucket: path.slice(0, path.indexOf('/')), path: path.slice(path.indexOf('/') + 1) })),
  ]
  const extraNotFound = extra.filter((path) => !seen.has(path))
  // An original that is gone counts as removed only when a copy is held. By path, so a second run agrees with the first.
  const removed = remove.filter((path) => !left.has(path) && files.some((file) => fullPath(file) === path && isHeld(file)))
  const notRemoved = remove.filter((path) => !removed.includes(path))
  // Read back, so this also names what an earlier run took and didn't get to write down.
  const now = await readHeld(admin, reportId)
  const taken = files.filter((file) => now.has(originalAs(file)))
  // Another size than the record has: the file was replaced right before it was taken, and the later one is here.
  const originals: { path: string; held_as: string; size: number | null }[] = []
  await each(taken, MEASURES_AT_ONCE, startedAt + untilMs.move, async (file) => {
    originals.push({ path: fullPath(file), held_as: originalAs(file), size: await measure(originalAs(file), file.size ?? 1) })
  })

  const ok = notHeld.length + missing.length + extraNotFound.length + notRemoved.length === 0
  await save(admin, 'writing the result', `${reportId}/results/${fileName}`, {
    report_id: reportId,
    finished_at: new Date().toISOString(),
    ok,
    not_held: notHeld.map(fullPath),
    missing: missing.map(fullPath),
    extra_not_found: extraNotFound,
    removed,
    not_removed: notRemoved,
    originals,
  })

  return {
    ok,
    report_id: reportId,
    held: files.length - notCopied.length,
    not_held: countByBucket(notHeld),
    missing: countByBucket(missing),
    extra_not_found: extraNotFound.length,
    removed: removed.length,
    not_removed: notRemoved.length,
    run_again: notHeld.length > 0 || notRemoved.some((path) => knownPaths.has(path) && left.has(path)),
  }
}
