import type { RankingPreference, Wine } from '../types'
import { STORAGE_PREFIX } from '../brand'
import { normalizeWine } from './ranking'
import { NoAnswerError } from './timeLimit'

/**
 * A signed-in cellar kept on the phone, so it opens without signal, and a queue
 * of changes the account hasn't received yet. Each wine has at most one queued
 * change: the latest edit, or its removal.
 */
export type OutboxEntry =
  /**
   * `pro`: made while the screen said Pro, which the server may not know yet (#564).
   * `waits`: a full free cellar refused it under Pro, or will, until Pro is linked (#586).
   */
  | { op: 'upsert'; wine: Wine; pref?: RankingPreference; queuedAt: number; pro?: true; waits?: true }
  | { op: 'delete'; id: string; queuedAt: number }

export function cellarCacheKey(userId: string): string {
  return `${STORAGE_PREFIX}.cellar-cache.v1.${userId}`
}

export function cellarOutboxKey(userId: string): string {
  return `${STORAGE_PREFIX}.cellar-outbox.v1.${userId}`
}

export function outboxEntryId(entry: OutboxEntry): string {
  return entry.op === 'upsert' ? entry.wine.id : entry.id
}

/** Replace any queued change for the same wine. `pro` and `waits` stay once a change to it had them. */
export function queueUpsert(outbox: OutboxEntry[], wine: Wine, pref?: RankingPreference, now = Date.now(), pro = false, waits = false): OutboxEntry[] {
  const before = outbox.find((e): e is UpsertEntry => e.op === 'upsert' && e.wine.id === wine.id)
  return [
    ...outbox.filter((e) => outboxEntryId(e) !== wine.id),
    { op: 'upsert', wine, pref, queuedAt: now, ...(pro || before?.pro ? { pro: true as const } : {}), ...(waits || before?.waits ? { waits: true as const } : {}) },
  ]
}

export function queueDelete(outbox: OutboxEntry[], id: string, now = Date.now()): OutboxEntry[] {
  return [...outbox.filter((e) => outboxEntryId(e) !== id), { op: 'delete', id, queuedAt: now }]
}

/** The queued wines that wait for Pro to be linked. */
export function waitingForPro(outbox: OutboxEntry[]): string[] {
  return outbox.filter((e) => e.op === 'upsert' && e.waits && e.wine.status !== 'wishlist').map(outboxEntryId)
}

/** Notes on the phone that these wait for Pro, so it is still known after a restart (#586). */
export function markWaiting(userId: string, ids: string[]): void {
  const wanted = new Set(ids)
  const outbox = loadOutbox(userId)
  if (!outbox.some((e) => e.op === 'upsert' && !e.waits && wanted.has(e.wine.id))) return
  // Short of room it goes unnoted: no photo is dropped for it.
  write(cellarOutboxKey(userId), outbox.map((e) => (e.op === 'upsert' && wanted.has(e.wine.id) ? { ...e, waits: true } : e)))
}

/** The account's plan is settled: none of them waits any more. */
export function endWaiting(userId: string): void {
  const outbox = loadOutbox(userId)
  if (!outbox.some((e) => e.op === 'upsert' && e.waits)) return
  write(cellarOutboxKey(userId), outbox.map((e) => (e.op === 'upsert' ? { ...e, waits: undefined } : e)))
}

/** The cellar as the person last left it: the account's copy with queued changes on top. */
export function applyOutbox(wines: Wine[], outbox: OutboxEntry[]): Wine[] {
  if (outbox.length === 0) return wines
  const byId = new Map(wines.map((w) => [w.id, w]))
  for (const entry of outbox) {
    if (entry.op === 'delete') byId.delete(entry.id)
    else byId.set(entry.wine.id, entry.wine)
  }
  // Keep the account's order; new wines go first, as a fresh save does.
  const known = new Set(wines.map((w) => w.id))
  const added = outbox
    .filter((e): e is Extract<OutboxEntry, { op: 'upsert' }> => e.op === 'upsert' && !known.has(e.wine.id))
    .map((e) => e.wine)
  const kept = wines.filter((w) => byId.has(w.id)).map((w) => byId.get(w.id)!)
  return [...added, ...kept]
}

function read<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key)
    return raw ? (JSON.parse(raw) as T) : null
  } catch {
    return null
  }
}

function write(key: string, value: unknown): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(value))
    return true
  } catch {
    return false
  }
}

function hasLocalPhotos(wine: Wine): boolean {
  return wine.photos?.some((url) => url.startsWith('data:')) ?? false
}

/** Photos not yet uploaded are data URLs; too large to keep in the cellar copy. */
function withoutLocalPhotos(wine: Wine): Wine {
  if (!hasLocalPhotos(wine)) return wine
  return { ...wine, photos: wine.photos!.filter((url) => !url.startsWith('data:')) }
}

export function loadCellarCache(userId: string): Wine[] | null {
  const raw = read<Partial<Wine>[]>(cellarCacheKey(userId))
  if (!Array.isArray(raw)) return null
  return raw.map((w) => normalizeWine({ purchasedAt: '', taste: {}, ...w }))
}

export function saveCellarCache(userId: string, wines: Wine[]): void {
  write(cellarCacheKey(userId), wines.map(withoutLocalPhotos))
}

export function loadOutbox(userId: string): OutboxEntry[] {
  const raw = read<OutboxEntry[]>(cellarOutboxKey(userId))
  return Array.isArray(raw) ? raw.filter((e) => e && (e.op === 'upsert' || e.op === 'delete')) : []
}

/**
 * False when the phone had no room for it: the queue then stays as it was. Short of room, unsent photos are
 * left out of it to make it fit, unless `whole`: for a change whose only other copy is let go of next (#1026).
 */
export function saveOutbox(userId: string, outbox: OutboxEntry[], whole = false): boolean {
  if (outbox.length === 0) {
    try {
      localStorage.removeItem(cellarOutboxKey(userId))
    } catch {
      // ignore
    }
    return true
  }
  if (write(cellarOutboxKey(userId), outbox)) return true
  if (whole) return false
  // A full phone can't hold new photos: keep the wines, and drop unsent photos from the newest change back until it fits.
  const lighter = [...outbox]
  for (let i = lighter.length - 1; i >= 0; i--) {
    const entry = lighter[i]!
    if (entry.op !== 'upsert' || !hasLocalPhotos(entry.wine)) continue
    lighter[i] = { ...entry, wine: withoutLocalPhotos(entry.wine) }
    if (write(cellarOutboxKey(userId), lighter)) return true
  }
  return false
}

/**
 * Holds a change that is being sent directly, so it survives the app closing.
 * Short of room, only its own unsent photos are left out, never a waiting change's.
 */
export function holdUpsert(userId: string, wine: Wine, pref: RankingPreference, queuedAt: number, pro = false, waits = false): void {
  const hold = (held: Wine) => write(cellarOutboxKey(userId), queueUpsert(loadOutbox(userId), held, pref, queuedAt, pro, waits))
  if (!hold(wine)) hold(withoutLocalPhotos(wine))
}

/** The same for a removal (#658). Without room for it, nothing in the queue changes. */
export function holdDelete(userId: string, id: string, queuedAt: number): void {
  write(cellarOutboxKey(userId), queueDelete(loadOutbox(userId), id, queuedAt))
}

/** Left free when a file's wines are queued, so that what is saved meanwhile still fits. */
const ROOM_TO_SPARE = 1_000_000

/**
 * Queues the wines a file brought, photos included, as far as there is room, and
 * returns those that don't fit (#663). What was already waiting stays as it was.
 */
export function queueWhatFits(userId: string, wines: Wine[], pref: RankingPreference, now = Date.now(), pro = false, waits = false): Wine[] {
  const before = loadOutbox(userId)
  // Wines with photos in the file last: they are the ones that may not fit.
  const inOrder = [...wines].sort((a, b) => Number(hasLocalPhotos(a)) - Number(hasLocalPhotos(b)))
  const hold = (count: number, spare: number) => {
    const queue = inOrder.slice(0, count).reduce((box, wine) => queueUpsert(box, wine, pref, now, pro, waits), before)
    try {
      // Spaces after JSON mean nothing when it is read.
      localStorage.setItem(cellarOutboxKey(userId), JSON.stringify(queue) + ' '.repeat(spare))
      return true
    } catch {
      return false
    }
  }
  let fits = 0
  let tooMany = inOrder.length + 1
  for (let count = inOrder.length; fits + 1 < tooMany; count = Math.floor((fits + tooMany) / 2)) {
    if (hold(count, ROOM_TO_SPARE)) fits = count
    else tooMany = count
  }
  if (fits > 0) hold(fits, 0)
  return inOrder.slice(fits)
}

/** The direct send is over. A newer change to this wine has taken its place in the queue, and stays. */
export function letGo(userId: string, id: string, queuedAt: number): void {
  saveOutbox(userId, loadOutbox(userId).filter((e) => outboxEntryId(e) !== id || e.queuedAt !== queuedAt))
}

/** A change that sends photos of its own, which a slow connection may never get through. */
export function hasUnsentPhotos(entry: OutboxEntry): boolean {
  return entry.op === 'upsert' && hasLocalPhotos(entry.wine)
}

export function clearCellarCache(userId: string): void {
  try {
    localStorage.removeItem(cellarCacheKey(userId))
  } catch {
    // ignore
  }
}

export interface FlushDeps {
  upsert: (wine: Wine, pref?: RankingPreference) => Promise<Wine>
  remove: (id: string) => Promise<void>
  isTemporary: (error: unknown, entry: OutboxEntry) => boolean
  /** Of those, one that may be about this change alone: it waits, and the rest are still sent. */
  mayBeThisChange?: (error: unknown, entry: OutboxEntry) => boolean
  /** Several saves in one request, returned in the same order. It saves all of them or none. */
  upsertTogether?: (changes: UpsertEntry[]) => Promise<Wine[]>
  /** Not sent in this run: it stays queued. Asked again as each change comes up. */
  holdsBack?: (entry: OutboxEntry) => boolean
}

type UpsertEntry = Extract<OutboxEntry, { op: 'upsert' }>
/** Fewer than this go one by one. */
const TOGETHER_FROM = 5
const TOGETHER_MOST = 25

/** The saves from `start` on that can share a request: a photo is sent on its own, and a removal keeps its turn. */
function savesTogether(queue: OutboxEntry[], start: number, holdsBack: FlushDeps['holdsBack']): UpsertEntry[] {
  const run: UpsertEntry[] = []
  for (const entry of queue.slice(start, start + TOGETHER_MOST)) {
    if (entry.op !== 'upsert' || hasUnsentPhotos(entry) || holdsBack?.(entry)) break
    run.push(entry)
  }
  return run.length < TOGETHER_FROM ? [] : run
}

export interface FlushResult {
  /** Wines the account saved, as it returned them (ids can change). */
  saved: { queuedId: string; wine: Wine }[]
  /** Changes the account refused for good, such as the free cellar cap. */
  rejected: { entry: OutboxEntry; error: unknown }[]
  /** Still queued: the connection dropped, or the server was busy, part way. */
  remaining: OutboxEntry[]
  /** The run ended early, so there is no use in trying the rest now. */
  stopped: boolean
}

/**
 * Send queued changes oldest first. A failure that will pass stops the run and
 * keeps the rest queued; any other error drops that one change, so a change the
 * account will never take can't block the queue. Many saves in a row, as a file
 * brings, share requests (#663). When one fails, for whatever reason, its saves go
 * one by one: on a slow connection each may get through where all of them don't.
 */
export async function flushOutbox(outbox: OutboxEntry[], deps: FlushDeps): Promise<FlushResult> {
  const queue = [...outbox].sort((a, b) => a.queuedAt - b.queuedAt)
  const result: FlushResult = { saved: [], rejected: [], remaining: [], stopped: false }
  let aloneUntil = 0
  for (let i = 0; i < queue.length; i++) {
    if (deps.holdsBack?.(queue[i]!)) {
      result.remaining.push(queue[i]!)
      continue
    }
    const run = deps.upsertTogether && i >= aloneUntil ? savesTogether(queue, i, deps.holdsBack) : []
    if (run.length > 0) {
      try {
        const wines = await deps.upsertTogether!(run)
        run.forEach((entry, n) => result.saved.push({ queuedId: entry.wine.id, wine: wines[n]! }))
        i += run.length - 1
        continue
      } catch (error) {
        // Too much for this connection: the next ones would run out of time too.
        aloneUntil = error instanceof NoAnswerError ? queue.length : i + run.length
      }
    }
    const entry = queue[i]!
    try {
      if (entry.op === 'upsert') {
        const wine = await deps.upsert(entry.wine, entry.pref)
        result.saved.push({ queuedId: entry.wine.id, wine })
      } else {
        await deps.remove(entry.id)
      }
    } catch (error) {
      if (deps.isTemporary(error, entry)) {
        if (deps.mayBeThisChange?.(error, entry)) {
          result.remaining.push(entry)
          continue
        }
        result.remaining.push(...queue.slice(i))
        result.stopped = true
        return result
      }
      result.rejected.push({ entry, error })
    }
  }
  return result
}
