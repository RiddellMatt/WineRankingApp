import { STORAGE_PREFIX } from '../brand'
import type { Wine } from '../types'
import { loadHeldBackWines, plainWine, saveHeldBackWines, type HeldWine } from './heldBackWines'

/**
 * A guest who signs in to an existing account (instead of saving the guest
 * one), or whose session the server ended, would leave their wines behind on
 * the guest user. A copy is kept on the device; the next account to load is
 * offered it, on every launch until it answers, and no other account is (#452),
 * unless that was a guest too: no guest account opens again once another has.
 */
const KEY = `${STORAGE_PREFIX}.guest-carry-over.v1`

interface CarryOver {
  fromUserId: string
  wines: HeldWine[]
  /** The account it was first offered to. */
  offeredTo?: string
  /** That account was a guest when it last loaded. */
  toGuest?: boolean
  /** The account that tapped to add them. They are its own from then on, and wait here until they are in (#946). */
  acceptedBy?: string
}

/** The list as the app has it, after a change the phone had no room to save. It counts while the app is open. */
let unsaved: CarryOver[] | null = null
/** The wines someone tapped to add since the app opened, and those they then said "Not now" to (#946). */
const tapped = new Set<string>()
const putOff = new Set<string>()

/** The wines on the sheet. An answer is only ever about these: others may be waiting unseen. */
type Shown = readonly Pick<Wine, 'id'>[]
const idsOf = (wines: Shown): ReadonlySet<string> => new Set(wines.map((wine) => wine.id))

function load(): CarryOver[] {
  if (unsaved) return unsaved.map((c) => ({ ...c }))
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '[]') as CarryOver | CarryOver[]
    // Older builds kept one, not a list.
    return (Array.isArray(raw) ? raw : [raw]).filter((c) => c && Array.isArray(c.wines) && c.wines.length > 0)
  } catch {
    return []
  }
}

/** False when the phone couldn't keep them. */
function write(list: CarryOver[]): boolean {
  try {
    if (list.length === 0) localStorage.removeItem(KEY)
    else localStorage.setItem(KEY, JSON.stringify(list))
    unsaved = null
    return true
  } catch {
    // Too full for photos that were never uploaded: the wines matter more.
    const light = list.map((c) => ({ ...c, wines: c.wines.map((w) => ({ ...w, photos: w.photos?.filter((url) => !url.startsWith('data:')) })) }))
    try {
      localStorage.setItem(KEY, JSON.stringify(light))
      unsaved = null
      return true
    } catch {
      // Storage blocked: the wines stay on the guest account.
      return false
    }
  }
}

/** A change to what is kept already: a phone too full to save it must not undo it (#946). */
function store(list: CarryOver[]): void {
  if (!write(list)) unsaved = list
}

/** With the wines that wait for Pro, which stay marked as picked from a file (#877). */
export function saveGuestCarryOver(fromUserId: string, wines: Wine[]): void {
  const others = load().filter((c) => c.fromUserId !== fromUserId)
  const withOnly = (carried: HeldWine[]) => (carried.length > 0 ? [...others, { fromUserId, wines: carried }] : others)
  const have = new Set(wines.map((wine) => wine.id))
  const held = (loadHeldBackWines(fromUserId) ?? []).filter((wine) => !have.has(wine.id))
    .map((wine): HeldWine => (wine.fromFile ? { ...plainWine(wine), fromFile: true } : plainWine(wine)))
  // No room for both: the cellar matters more.
  if (!write(withOnly([...wines, ...held])) && held.length > 0) write(withOnly(wines))
}

const goneListeners = new Set<(wineIds: ReadonlySet<string>) => void>()

/** Hears which wines can no longer be offered, because the guest's copy was forgotten. Returns the way to stop. */
export function onGuestCopyForgotten(listener: (wineIds: ReadonlySet<string>) => void): () => void {
  goneListeners.add(listener)
  return () => void goneListeners.delete(listener)
}

function forget(list: CarryOver[], isGone: (carried: CarryOver) => boolean): void {
  const gone = new Set(list.filter(isGone).flatMap((c) => c.wines.map((wine) => wine.id)))
  store(list.filter((c) => !isGone(c)))
  if (gone.size > 0) for (const listener of goneListeners) listener(gone)
}

/** Forgets one guest's copy, unless another account has accepted it. */
export function clearGuestCarryOver(fromUserId: string): void {
  forget(load(), (c) => c.fromUserId === fromUserId && !c.acceptedBy)
}

/**
 * The account was deleted: its copy goes, and so does what it accepted from another guest. What
 * another account accepted from it stays, without its id.
 */
export function forgetDeletedAccount(userId: string): void {
  const list = load().map((c) => (c.fromUserId === userId && c.acceptedBy ? { ...c, fromUserId: '' } : c))
  forget(list, (c) => c.fromUserId === userId || c.acceptedBy === userId)
}

/**
 * This account tapped to add the wines it was shown. Noted before anything is sent, which may fail or never be
 * answered (#946). False when the phone had no room to save that.
 */
export function acceptGuestCarryOver(forUserId: string, shown: Shown): boolean {
  const ids = idsOf(shown)
  for (const id of ids) tapped.add(id)
  store(load().map((c) => (c.offeredTo === forUserId && c.wines.some((wine) => ids.has(wine.id)) ? { ...c, acceptedBy: forUserId } : c)))
  return unsaved === null
}

/** A guest saved their account: it can be opened again, so what it was offered stays with it. */
export function keepOfferFor(userId: string): void {
  store(load().map((c) => (c.offeredTo === userId ? { ...c, toGuest: false } : c)))
}

/**
 * The guests' wines to offer this account, or null. They get new ids so they
 * never collide with the rows still owned by the guest user, the same ones
 * every time, so an upload that was cut short adds nothing twice. Never offered
 * to the guest account itself (a sign-in that failed). Without those it put off until the next launch.
 */
export function offerGuestCarryOver(
  forUserId: string,
  newId: () => string = () => crypto.randomUUID(),
  isGuest = false,
): HeldWine[] | null {
  const list = load()
  for (const carried of list) {
    if (carried.offeredTo === forUserId) carried.toGuest = isGuest
    if (carried.fromUserId === forUserId || (carried.offeredTo && (carried.offeredTo === forUserId || !carried.toGuest))) continue
    carried.offeredTo = forUserId
    carried.toGuest = isGuest
    // Friends tagged by the guest can't exist (guests can't add friends), so drop the tags.
    carried.wines = carried.wines.map((wine) => ({ ...wine, id: newId(), withFriendIds: [] }))
  }
  const mine = list.filter((c) => c.offeredTo === forUserId)
  if (mine.length === 0) return null
  store(list)
  const offered = mine.flatMap((c) => c.wines).filter((wine) => !putOff.has(wine.id))
  return offered.length > 0 ? offered : null
}

/** Offered again: it tapped to add all of these before the app was last closed, and they didn't get in (#946). */
export function isRepeatOffer(forUserId: string, shown: Shown): boolean {
  const accepted = new Set(load().filter((c) => c.offeredTo === forUserId && c.acceptedBy === forUserId).flatMap((c) => c.wines.map((wine) => wine.id)))
  return shown.length > 0 && shown.every(({ id }) => accepted.has(id) && !tapped.has(id))
}

/** Takes these wines out of what is kept for this account. The rest stays as it is. */
function drop(forUserId: string, done: ReadonlySet<string>): void {
  const list = load()
  if (!list.some((c) => c.offeredTo === forUserId && c.wines.some((wine) => done.has(wine.id)))) return
  for (const carried of list) {
    if (carried.offeredTo !== forUserId) continue
    carried.wines = carried.wines.filter((wine) => !done.has(wine.id))
    if (carried.wines.length === 0) saveHeldBackWines(carried.fromUserId, null)
  }
  store(list.filter((c) => c.wines.length > 0))
}

/** These are in this account's cellar, or held for it, or it has answered about them. */
export function answerGuestCarryOver(forUserId: string, wines: Shown): void {
  drop(forUserId, idsOf(wines))
}

/**
 * "Not now" to the wines that were shown. Straight after a tap to add that didn't work, they are offered
 * again on the next launch. On that later offer, as on any other, it ends the offer.
 * True when all of them are offered again: false too when the phone had no room to save that.
 */
export function declineGuestCarryOver(forUserId: string, shown: Shown): boolean {
  const later = shown.filter(({ id }) => tapped.has(id))
  for (const { id } of later) putOff.add(id)
  const kept = idsOf(later)
  drop(forUserId, idsOf(shown.filter(({ id }) => !kept.has(id))))
  return shown.length > 0 && later.length === shown.length && unsaved === null
}
