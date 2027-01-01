import type { Wine, WineType, TasteProfile, RankingPreference, WineStatus } from '../types'
import { normalizeWithFriendIds } from './wineWithFriends'
import { mergeComparedWithIds } from './wineComparisons'
import { withSupabaseAuthRetry } from './supabaseAuthRetry'
import { getSupabase, type WineRow } from './supabase'
import { isFreeCellarFullError } from './cellarLimits'
import { assertCleanText } from './contentFilter'
import { applyCompositeRating, resolveRankingPreference, wineEnjoyment } from './ranking'
import { toTenPoint } from './scoreScale'
import { normalizeTriedOn, normalizeWinePhotos } from './wineMoments'
import { normalizePours, type Pour } from './winePours'
import { resolveWinePrices } from './winePrice'
import { persistWinePhotos, removeWinePhotoFolder } from './winePhotos'
import { prepareReferralForSession, retryReferralQualification } from './referrals'
import type { CellarWine } from './heldImport'
import { photoWaitMs, SAVE_WAIT_MS, stopIfCancelled, withTimeLimit, type WaitAgain } from './timeLimit'

function wineStatusFromRow(raw: string | null | undefined): WineStatus {
  return raw === 'wishlist' ? 'wishlist' : 'tried'
}

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

/** The database takes only a UUID. */
export function ensureWineId(wine: Wine): Wine {
  if (UUID_RE.test(wine.id)) return wine
  return { ...wine, id: crypto.randomUUID() }
}

const scaleFromRow = (row: Pick<WineRow, 'rating_scale'>) => (row.rating_scale === 10 ? 10 : 5)
const enjoymentFromRow = (row: Pick<WineRow, 'rating' | 'rating_enjoyment' | 'rating_scale'>) =>
  toTenPoint(row.rating_enjoyment != null ? Number(row.rating_enjoyment) : Number(row.rating), scaleFromRow(row))

export function wineFromRow(row: WineRow): Wine {
  const scale = scaleFromRow(row)
  const enjoyment = enjoymentFromRow(row)
  const wine: Wine = {
    id: row.id,
    name: row.name,
    winery: row.winery,
    vintage: row.vintage,
    type: row.type as WineType,
    varietal: row.varietal,
    region: row.region,
    ...resolveWinePrices({
      price: row.price != null ? Number(row.price) : null,
      glassPrice: row.glass_price != null ? Number(row.glass_price) : null,
      bottlePrice: row.bottle_price != null ? Number(row.bottle_price) : null,
    }),
    ratingEnjoyment: enjoyment,
    ratingValue:
      row.rating_value != null && Number(row.rating_value) > 0
        ? toTenPoint(Number(row.rating_value), scale)
        : null,
    ratingScale: 10,
    ratingBuyAgain: row.rating_buy_again != null ? Number(row.rating_buy_again) : null,
    rating: Number(row.rating),
    notes: row.notes,
    tastingTags: Array.isArray(row.tasting_tags) ? row.tasting_tags : [],
    withFriendIds: normalizeWithFriendIds(row.with_friend_ids),
    comparedWithIds: mergeComparedWithIds(row.compared_with_ids, [], row.id),
    purchasedAt: row.purchased_at,
    triedOn: normalizeTriedOn(row.tried_on),
    pours: normalizePours(row.pours),
    photos: normalizeWinePhotos(row.photo_urls),
    taste: (row.taste ?? {}) as TasteProfile,
    tasteSource: row.taste_source === 'custom' ? 'custom' : row.taste_source === 'typical' ? 'typical' : undefined,
    status: wineStatusFromRow(row.status),
    addedAt: row.added_at,
  }
  return applyCompositeRating(wine, resolveRankingPreference())
}

export function wineToRow(
  userId: string,
  wine: Wine,
  pref: RankingPreference = resolveRankingPreference(),
): Omit<WineRow, 'user_id'> & { user_id: string } {
  const normalized = applyCompositeRating(wine, pref)
  const prices = resolveWinePrices(normalized)
  return {
    id: normalized.id,
    user_id: userId,
    name: normalized.name,
    winery: normalized.winery,
    vintage: normalized.vintage,
    type: normalized.type,
    varietal: normalized.varietal,
    region: normalized.region,
    price: prices.price,
    glass_price: prices.glassPrice,
    bottle_price: prices.bottlePrice,
    rating: normalized.rating,
    rating_enjoyment: wineEnjoyment(normalized),
    rating_value: normalized.ratingValue ?? null,
    rating_buy_again: normalized.ratingBuyAgain ?? null,
    rating_scale: 10,
    notes: normalized.notes,
    tasting_tags: normalized.tastingTags ?? [],
    with_friend_ids: normalizeWithFriendIds(normalized.withFriendIds),
    compared_with_ids: mergeComparedWithIds(normalized.comparedWithIds, [], normalized.id),
    purchased_at: normalized.purchasedAt,
    tried_on: normalizeTriedOn(normalized.triedOn),
    pours: normalizePours(normalized.pours),
    photo_urls: normalizeWinePhotos(normalized.photos),
    taste: (normalized.taste ?? {}) as Record<string, number>,
    taste_source: normalized.tasteSource ?? null,
    status: normalized.status === 'wishlist' ? 'wishlist' : 'tried',
    added_at: normalized.addedAt,
  }
}

const CELLAR_PAGE = 1000

/**
 * Every wine in a cellar, however many: one request stops at the server's row
 * limit (#900). Pages follow the id, which never changes, so a wine added or
 * removed meanwhile can't make another one come twice or be passed over. Each
 * answer says how many are left, so a smaller limit on the server ends nothing
 * early, and a page that doesn't come fails the whole read.
 */
async function readCellar(
  userId: string,
  columns: string,
  { signal, onPage }: { signal?: AbortSignal; onPage?: () => void } = {},
): Promise<WineRow[]> {
  const wines: WineRow[] = []
  let left = 0
  for (;;) {
    let page = getSupabase().from('wines').select(columns, { count: 'exact' }).eq('user_id', userId)
    const last = wines[wines.length - 1]
    if (last) page = page.gt('id', last.id)
    page = page.order('id').limit(CELLAR_PAGE)
    const { data, error, count } = await (signal ? page.abortSignal(signal) : page)
    if (error) throw error
    const rows = data as unknown as WineRow[]
    // There were more a moment ago. None at all is what someone else's sign-in would get.
    if (left > 0 && rows.length === 0) throw new Error('The rest of the cellar did not come')
    wines.push(...rows)
    // Without a count (null or NaN), a full page may have more behind it.
    if (count ? rows.length >= count : rows.length < CELLAR_PAGE) return wines
    left = count ? count - rows.length : 0
    onPage?.()
  }
}

/** `onPage` hears of each part of a large cellar that came, with more to follow. */
export async function fetchWines(userId: string, onPage?: () => void): Promise<Wine[]> {
  return withSupabaseAuthRetry(async () => {
    const rows = await readCellar(userId, '*', { onPage })
    return rows.map(wineFromRow).sort((a, b) => b.addedAt - a.addedAt)
  })
}

/** These wines whole, without the rest of the cellar: a large one takes long to read (#939). */
export async function fetchWinesById(userId: string, ids: readonly string[]): Promise<Wine[]> {
  return withSupabaseAuthRetry(() =>
    withTimeLimit(SAVE_WAIT_MS, async (signal, waitAgain) => {
      const rows: WineRow[] = []
      // A request's address has room for this many ids.
      for (let i = 0; i < ids.length; i += 100) {
        waitAgain()
        const { data, error } = await getSupabase().from('wines').select('*').eq('user_id', userId).in('id', ids.slice(i, i + 100)).abortSignal(signal)
        if (error) throw error
        rows.push(...(data as unknown as WineRow[]))
      }
      return rows.map(wineFromRow)
    }),
  )
}

/** What the wines in the account are recognised by. */
export async function fetchCellarWines(userId: string): Promise<CellarWine[]> {
  return withTimeLimit(SAVE_WAIT_MS, async (signal, waitAgain) => {
    const columns = 'id, name, winery, vintage, region, status, tried_on, rating, rating_enjoyment, rating_scale'
    const rows = await readCellar(userId, columns, { signal, onPage: waitAgain })
    return rows.map(({ id, name, winery, vintage, region, status, ...row }) => ({
      id, name, winery, vintage, region, status: wineStatusFromRow(status), triedOn: normalizeTriedOn(row.tried_on), ratingEnjoyment: enjoymentFromRow(row),
    }))
  })
}

/** A rated bottle may be what an invite waits for. Asked once the wine is saved, and never holds up the next one for long. */
export async function qualifyInvite(wine: Wine): Promise<void> {
  if (wine.status === 'wishlist' || !(Number(wine.rating) > 0)) return
  try {
    await withTimeLimit(SAVE_WAIT_MS, retryReferralQualification)
  } catch {
    // The wine is saved. The invite qualifies on the next rated bottle.
  }
}

/**
 * The "Had it again" dates a save was sent with since the app opened, by id: the
 * account may hold them, whatever became of the answer (#1015). A phone that says
 * it has no connection sends nothing.
 */
const sentPours = new Set<string>()
function noteSent(rows: { pours?: unknown }[]): void {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return
  for (const row of rows) for (const pour of normalizePours(row.pours)) if (pour.id) sentPours.add(pour.id)
}
export const pourMayBeSent = (pourId: string): boolean => sentPours.has(pourId)

/** `signal` gives the save up, and `waitAgain` hears before each request. `qualifyInvite` is the caller's, once this is through. */
export async function upsertWine(
  userId: string,
  wine: Wine,
  pref?: RankingPreference,
  { signal, waitAgain }: { signal?: AbortSignal; waitAgain?: WaitAgain } = {},
): Promise<Wine> {
  assertCleanText(wine.notes)
  const normalized = await persistWinePhotos(userId, ensureWineId(wine), signal, waitAgain)
  const resolved = pref ?? resolveRankingPreference()
  const row = wineToRow(userId, normalized, resolved)
  await prepareReferralForSession()
  stopIfCancelled(signal)
  waitAgain?.()
  noteSent([row])
  const write = getSupabase().from('wines').upsert(row)
  const { error, status } = await (signal ? write.abortSignal(signal) : write)
  if (error) {
    const refused = Object.assign(error, { status })
    if (!isFreeCellarFullError(refused)) throw refused
    stopIfCancelled(signal)
    waitAgain?.()
    if (!(await updateStoredWine(userId, row, signal))) throw refused
  }
  return applyCompositeRating(normalized, resolved)
}

/**
 * Many saves in one request, all or none, for the queue (#663). `qualifyInvite` is
 * the caller's. A full free cellar refuses them all: `upsertWine` sorts that out.
 */
export async function upsertWinesTogether(
  userId: string,
  changes: { wine: Wine; pref?: RankingPreference }[],
  { signal, waitAgain }: { signal: AbortSignal; waitAgain: WaitAgain },
): Promise<Wine[]> {
  for (const { wine } of changes) assertCleanText(wine.notes)
  const prepared = await Promise.all(
    changes.map(async ({ wine, pref }) => ({
      wine: await persistWinePhotos(userId, ensureWineId(wine), signal, waitAgain),
      pref: pref ?? resolveRankingPreference(),
    })),
  )
  await prepareReferralForSession()
  stopIfCancelled(signal)
  waitAgain()
  const rows = prepared.map(({ wine, pref }) => wineToRow(userId, wine, pref))
  noteSent(rows)
  const { error, status } = await getSupabase().from('wines').upsert(rows).abortSignal(signal)
  if (error) throw Object.assign(error, { status })
  return prepared.map(({ wine, pref }) => applyCompositeRating(wine, pref))
}

/**
 * A full free cellar refuses an upsert of a wine it already holds, because the
 * database checks it as a new one first (#581). A plain update can't add a wine,
 * and still can't move a wishlist bottle into a full cellar. False: not stored.
 */
async function updateStoredWine(userId: string, row: ReturnType<typeof wineToRow>, signal?: AbortSignal): Promise<boolean> {
  const write = getSupabase().from('wines').update(row).eq('id', row.id).eq('user_id', userId).select('id')
  const { data, error, status } = await (signal ? write.abortSignal(signal) : write)
  if (error) throw Object.assign(error, { status })
  return data.length > 0
}

/** A stored wine's later dates, exactly as they are kept. Null when the account hasn't the wine. */
export async function readWinePours(userId: string, wineId: string): Promise<unknown[] | null> {
  const { data, error } = await withTimeLimit(SAVE_WAIT_MS, async (signal) =>
    getSupabase().from('wines').select('pours').eq('id', wineId).eq('user_id', userId).abortSignal(signal),
  )
  if (error) throw error
  const row = (data as unknown as { pours: unknown }[])[0]
  return row ? (Array.isArray(row.pours) ? row.pours : []) : null
}

/**
 * Writes only a wine's later dates, and only while they are still `was`: a date
 * added since they were read is not written over (#1015). False: they had changed.
 */
export async function replaceWinePours(userId: string, wineId: string, was: unknown[], pours: unknown[]): Promise<boolean> {
  const { data, error } = await withTimeLimit(SAVE_WAIT_MS, async (signal) =>
    getSupabase().from('wines').update({ pours: pours as Pour[] }).eq('id', wineId).eq('user_id', userId).eq('pours', JSON.stringify(was)).select('id').abortSignal(signal),
  )
  if (error) throw error
  return data.length > 0
}

/** Fails as a dropped connection does when the server doesn't answer in time (#658). */
export async function deleteWine(userId: string, wineId: string): Promise<void> {
  // Naming the owner lets the account gate refuse it under anyone else's sign-in, where it would "succeed" on nothing.
  const { error, status } = await withTimeLimit(SAVE_WAIT_MS, async (signal) =>
    getSupabase().from('wines').delete().eq('id', wineId).eq('user_id', userId).abortSignal(signal),
  )
  if (error) throw Object.assign(error, { status })
  try {
    await withTimeLimit(SAVE_WAIT_MS, (signal) => removeWinePhotoFolder(userId, wineId, signal))
  } catch {
    // The bottle is already gone. A leftover file can be cleaned up later.
  }
}

/** Wines saved in one request. With more, a try that fails may have saved the first ones. */
export const UPSERT_BATCH = 500

export async function bulkUpsertWines(
  userId: string,
  wines: Wine[],
  pref?: RankingPreference,
  { signal, waitAgain }: { signal?: AbortSignal; waitAgain?: WaitAgain } = {},
): Promise<Wine[]> {
  if (wines.length === 0) return []
  for (const wine of wines) assertCleanText(wine.notes)
  const prepared = wines.map(ensureWineId)
  const normalized: Wine[] = []
  for (const wine of prepared) {
    normalized.push(await persistWinePhotos(userId, wine, signal, waitAgain))
  }
  const resolved = pref ?? resolveRankingPreference()
  const rows = normalized.map((w) => wineToRow(userId, w, resolved))
  await prepareReferralForSession()
  waitAgain?.()
  // Large imports go up in batches so no single request is too big.
  for (let i = 0; i < rows.length; i += UPSERT_BATCH) {
    stopIfCancelled(signal)
    const batch = rows.slice(i, i + UPSERT_BATCH)
    waitAgain?.(photoWaitMs(JSON.stringify(batch)))
    const write = getSupabase().from('wines').upsert(batch)
    const { error, status } = await (signal ? write.abortSignal(signal) : write)
    if (error) throw Object.assign(error, { status })
  }
  waitAgain?.()
  if (rows.some((row) => row.status === 'tried' && Number(row.rating) > 0)) {
    try {
      await retryReferralQualification()
    } catch {
      // The cellar is saved. The invite qualifies on the next rated bottle.
    }
  }
  return normalized.map((w) => applyCompositeRating(w, resolved))
}

/** Most rows the friend-ratings lookup reads, newest first. */
const FRIEND_WINES_MAX = 3000
const FRIEND_WINES_PAGE = 1000

/**
 * Rated bottles from friends' cellars, for "your friends rated this".
 * Row-level security returns only cellars the viewer may see.
 */
export async function fetchFriendsTriedWines(friendIds: string[]): Promise<{ userId: string; wine: Wine }[]> {
  if (friendIds.length === 0) return []
  return withSupabaseAuthRetry(async () => {
    const out: { userId: string; wine: Wine }[] = []
    for (let from = 0; from < FRIEND_WINES_MAX; from += FRIEND_WINES_PAGE) {
      const { data, error } = await getSupabase()
        .from('wines')
        .select('*')
        .in('user_id', friendIds)
        .order('added_at', { ascending: false })
        .range(from, from + FRIEND_WINES_PAGE - 1)
      if (error) throw error
      const rows = (data ?? []) as (WineRow & { user_id: string })[]
      // Older rows have no status and count as tried, so filter here, not in the query.
      for (const row of rows) {
        const wine = wineFromRow(row)
        if (wine.status !== 'wishlist') out.push({ userId: row.user_id, wine })
      }
      if (rows.length < FRIEND_WINES_PAGE) break
    }
    return out
  })
}
