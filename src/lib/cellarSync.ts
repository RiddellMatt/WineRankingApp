import type { RankingPreference, Wine } from '../types'
import { STORAGE_PREFIX } from '../brand'
import { normalizeWine } from './ranking'

/**
 * A signed-in cellar kept on the phone, so it opens without signal, and a queue
 * of changes the account hasn't received yet. Each wine has at most one queued
 * change: the latest edit, or its removal.
 */
export type OutboxEntry =
  /** `pro`: made while the screen said Pro, which the server may not know yet (#564). */
  | { op: 'upsert'; wine: Wine; pref?: RankingPreference; queuedAt: number; pro?: true }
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

/** Replace any queued change for the same wine. `pro` stays once a change to it was made under Pro. */
export function queueUpsert(outbox: OutboxEntry[], wine: Wine, pref?: RankingPreference, now = Date.now(), pro = false): OutboxEntry[] {
  const wasPro = outbox.some((e) => e.op === 'upsert' && e.wine.id === wine.id && e.pro)
  return [
    ...outbox.filter((e) => outboxEntryId(e) !== wine.id),
    { op: 'upsert', wine, pref, queuedAt: now, ...(pro || wasPro ? { pro: true as const } : {}) },
  ]
}

export function queueDelete(outbox: OutboxEntry[], id: string, now = Date.now()): OutboxEntry[] {
  return [...outbox.filter((e) => outboxEntryId(e) !== id), { op: 'delete', id, queuedAt: now }]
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

/** Photos not yet uploaded are data URLs; too large to keep in the cellar copy. */
function withoutLocalPhotos(wine: Wine): Wine {
  if (!wine.photos?.some((url) => url.startsWith('data:'))) return wine
  return { ...wine, photos: wine.photos.filter((url) => !url.startsWith('data:')) }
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

export function saveOutbox(userId: string, outbox: OutboxEntry[]): void {
  if (outbox.length === 0) {
    try {
      localStorage.removeItem(cellarOutboxKey(userId))
    } catch {
      // ignore
    }
    return
  }
  // A full phone can't hold new photos: keep the wine, drop its unsent photos.
  if (!write(cellarOutboxKey(userId), outbox)) {
    write(
      cellarOutboxKey(userId),
      outbox.map((e) => (e.op === 'upsert' ? { ...e, wine: withoutLocalPhotos(e.wine) } : e)),
    )
  }
}

/**
 * Holds a change that is being sent directly, so it survives the app closing.
 * Short of room, only its own unsent photos are left out, never a waiting change's.
 */
export function holdUpsert(userId: string, wine: Wine, pref: RankingPreference, queuedAt: number, pro = false): void {
  const hold = (held: Wine) => write(cellarOutboxKey(userId), queueUpsert(loadOutbox(userId), held, pref, queuedAt, pro))
  if (!hold(wine)) hold(withoutLocalPhotos(wine))
}

/** The same for a removal (#658). Without room for it, nothing in the queue changes. */
export function holdDelete(userId: string, id: string, queuedAt: number): void {
  write(cellarOutboxKey(userId), queueDelete(loadOutbox(userId), id, queuedAt))
}

/** The direct send is over. A newer change to this wine has taken its place in the queue, and stays. */
export function letGo(userId: string, id: string, queuedAt: number): void {
  saveOutbox(userId, loadOutbox(userId).filter((e) => outboxEntryId(e) !== id || e.queuedAt !== queuedAt))
}

/** A change that sends photos of its own, which a slow connection may never get through. */
export function hasUnsentPhotos(entry: OutboxEntry): boolean {
  return entry.op === 'upsert' && withoutLocalPhotos(entry.wine) !== entry.wine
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
 * account will never take can't block the queue.
 */
export async function flushOutbox(outbox: OutboxEntry[], deps: FlushDeps): Promise<FlushResult> {
  const queue = [...outbox].sort((a, b) => a.queuedAt - b.queuedAt)
  const result: FlushResult = { saved: [], rejected: [], remaining: [], stopped: false }
  for (let i = 0; i < queue.length; i++) {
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
