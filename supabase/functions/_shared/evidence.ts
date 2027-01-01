import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1'

/**
 * Copies the files of a reported account to the private `evidence` bucket and
 * keeps a record of the rows that belong with them (#828, docs/REPORTS.md).
 * Storage copies each file itself: nothing here downloads or opens one.
 *
 * In `evidence`, one folder per report:
 *   {report}/records/{time}.json   written first in every run: the rows, and every file known so far
 *   {report}/files/{hash}.{ext}    one per version of a file, named in the record as `held_as`
 *   {report}/results/{time}.json   written last: by path, what isn't held or removed yet
 * Nothing in that folder is ever overwritten or deleted here.
 *
 * The answer and the logs carry counts and the report ID only. Messages from
 * Supabase can hold a path, so they are never passed on: a failure is named by
 * the step it happened in (EvidenceError).
 */
export const EVIDENCE_BUCKET = 'evidence'
/** The only buckets files are taken from. The same list is in evidence_files (20270113_evidence_store.sql). */
export const SOURCE_BUCKETS = ['avatars', 'wine-photos', 'share-cards', 'ai-scan-uploads'] as const

const MAX_PATHS = 1000
/** Supabase ends a request at 150 seconds. What is left is for the checks after the copying. */
const COPY_MS = 90_000
const COPIES_AT_ONCE = 6
const REMOVE_AT_ONCE = 100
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

/** Path and size of everything held for the report. Refuses a bucket that is missing or public. */
async function readHeld(admin: SupabaseClient, reportId: string): Promise<Map<string, number | null>> {
  const held = await call<{ private: boolean; objects: { name: string; size: number | null }[] }>(admin, 'reading what is held', 'evidence_held', {
    for_report: reportId,
  })
  if (!held.private) throw new EvidenceError('the evidence bucket is missing or not private')
  return new Map(held.objects.map(({ name, size }) => [name, size]))
}

async function readRecords(admin: SupabaseClient, reportId: string, held: Map<string, unknown>): Promise<EvidenceRecord[]> {
  const records: EvidenceRecord[] = []
  for (const name of [...held.keys()].filter((path) => path.startsWith(`${reportId}/records/`)).sort()) {
    const { data, error } = await admin.storage.from(EVIDENCE_BUCKET).download(name)
    if (error || !data) throw new EvidenceError('reading an earlier record')
    try {
      records.push(JSON.parse(await data.text()) as EvidenceRecord)
    } catch {
      throw new EvidenceError('reading an earlier record')
    }
  }
  return records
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
  copyMs = COPY_MS,
): Promise<EvidenceAnswer> {
  const copyUntil = Date.now() + copyMs
  const heldAt = new Date().toISOString()
  // Two runs at the same moment each write their own.
  const fileName = `${heldAt.replace(/[:.]/g, '-')}-${crypto.randomUUID().slice(0, 8)}.json`

  const before = await readHeld(admin, reportId)
  const records = await readRecords(admin, reportId, before)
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
    // Never sooner than an earlier record said.
    keep_until: [yearAfter(ncmec ?? reportedAt), ...records.map((earlier) => earlier.keep_until)].sort().at(-1)!,
    ncmec_reported_on: ncmec,
    rows,
    extra: foundExtra,
    files,
  }
  await save(admin, 'writing the record', `${reportId}/records/${fileName}`, record)

  const isHeld = (held: Map<string, number | null>, file: KnownFile) => file.size !== null && held.get(file.held_as) === file.size
  const waiting = files.filter((file) => !before.has(file.held_as))
  const copyNext = async () => {
    for (let file = waiting.shift(); file && Date.now() < copyUntil; file = waiting.shift()) {
      // Refused when the copy exists: only `x-upsert` would overwrite. How it went is read back below.
      await admin.storage.from(file.bucket).copy(file.path, file.held_as, { destinationBucket: EVIDENCE_BUCKET }).catch(() => undefined)
    }
  }
  await Promise.all(Array.from({ length: COPIES_AT_ONCE }, copyNext))

  const after = await readHeld(admin, reportId)
  const source = await readSource()
  // By path, which version is there now. A version never comes back once it is
  // replaced, so one that is still there is the one that was copied.
  const current = new Map(source.map((file) => [fullPath(file), file.version]))
  const isCurrent = (file: KnownFile) => current.get(fullPath(file)) === file.version

  const notCopied = files.filter((file) => !isHeld(after, file))
  const uploadedSince = source.filter((file) => !files.some((old) => fullPath(old) === fullPath(file) && old.version === file.version))
  const notHeld = [...notCopied.filter(isCurrent), ...uploadedSince]
  const seen = new Set([...knownPaths, ...uploadedSince.map(fullPath)])
  const missing = [
    ...notCopied.filter((file) => !isCurrent(file)).map(({ bucket, path }) => ({ bucket, path })),
    ...named.filter((path) => !seen.has(path)).map((path) => ({ bucket: path.slice(0, path.indexOf('/')), path: path.slice(path.indexOf('/') + 1) })),
  ]
  const extraNotFound = extra.filter((path) => !seen.has(path))

  // Only what was listed, in the account's own folders or asked for by name, and
  // with the version that is there now confirmed as held.
  const mayRemove = (file: KnownFile) =>
    (file.path.startsWith(`${account}/`) || foundExtra.includes(fullPath(file))) && isCurrent(file) && isHeld(after, file)
  const removable = files.filter((file) => remove.includes(fullPath(file)) && mayRemove(file))
  for (const bucket of SOURCE_BUCKETS) {
    const inBucket = removable.filter((file) => file.bucket === bucket).map((file) => file.path)
    for (let i = 0; i < inBucket.length; i += REMOVE_AT_ONCE) {
      await admin.storage.from(bucket).remove(inBucket.slice(i, i + REMOVE_AT_ONCE)).catch(() => undefined)
    }
  }
  const left = removable.length > 0 ? new Set((await readSource()).map(fullPath)) : new Set(current.keys())
  // An original that is gone counts as removed only when a copy is held. By path, so a second run agrees with the first.
  const removed = remove.filter((path) => !left.has(path) && files.some((file) => fullPath(file) === path && isHeld(after, file)))
  const notRemoved = remove.filter((path) => !removed.includes(path))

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
