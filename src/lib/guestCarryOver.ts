import { STORAGE_PREFIX } from '../brand'
import type { Wine } from '../types'
import { claimGuestTickets, dropTicketsForRoom, forgetGuestTicket, forgetTicketsOf } from './guestTickets'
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
  /** The same, saved on a phone with no room for the offer (#946). The wines have no ids: those made room for it. */
  to?: string
  /** That account was a guest when it last loaded. */
  toGuest?: boolean
  /** The account that tapped to add them. They are its own from then on, and wait here until they are in (#946). */
  acceptedBy?: string
  /** That tap got none of them in, for certain. Without it, nobody knows. */
  refused?: true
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
  return unsaved ? unsaved.map((c) => ({ ...c })) : loadSaved()
}

function loadSaved(): CarryOver[] {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '[]') as CarryOver | CarryOver[]
    // Older builds kept one, not a list.
    return (Array.isArray(raw) ? raw : [raw]).filter((c) => c && Array.isArray(c.wines) && c.wines.length > 0)
  } catch {
    return []
  }
}

/** False when the phone couldn't keep them: what it had saved is still there, as it was. */
function write(list: CarryOver[]): boolean {
  const save = () => {
    try {
      if (list.length === 0) localStorage.removeItem(KEY)
      else localStorage.setItem(KEY, JSON.stringify(list))
      unsaved = null
      return true
    } catch {
      return false
    }
  }
  // The wines come before the tickets for their old photos (#947).
  return save() || dropTicketsForRoom(save)
}

/** Without the photos that were never uploaded, apart from those in `keep`. */
function light(list: CarryOver[], keep: ReadonlySet<string>): CarryOver[] {
  return list.map((c) => ({ ...c, wines: c.wines.map((w) => ({ ...w, photos: w.photos?.filter((url) => !url.startsWith('data:') || keep.has(url)) })) }))
}

/** A change to what is kept already: a phone too full to save it must not undo it (#946). */
function store(list: CarryOver[]): void {
  if (!write(list)) unsaved = list
}

/**
 * Whose the wines are has to outlast the app, or another account is offered them after a restart (#946). With no
 * room for the whole list, only that is noted, on the saved copy. False when not even that fits: nothing changed.
 */
function storeOwner(mark: (carried: CarryOver) => CarryOver, open = (carried: CarryOver) => carried): boolean {
  const list = load().map(mark).map(open)
  if (write(list)) return true
  if (!write(loadSaved().map(mark))) return false
  unsaved = list
  return true
}

/** With the wines that wait for Pro, which stay marked as picked from a file (#877). */
export function saveGuestCarryOver(fromUserId: string, wines: Wine[]): void {
  const before = load()
  const others = before.filter((c) => c.fromUserId !== fromUserId)
  const withOnly = (carried: HeldWine[]) => (carried.length > 0 ? [...others, { fromUserId, wines: carried }] : others)
  const have = new Set(wines.map((wine) => wine.id))
  const held = (loadHeldBackWines(fromUserId) ?? []).filter((wine) => !have.has(wine.id))
    .map((wine): HeldWine => (wine.fromFile ? { ...plainWine(wine), fromFile: true } : plainWine(wine)))
  // Too full for photos that were never uploaded: the wines matter more. Photos kept here already go last.
  const saved = new Set(before.flatMap((c) => c.wines.flatMap((wine) => wine.photos ?? [])))
  const keep = (list: CarryOver[]) => write(list) || write(light(list, saved)) || write(light(list, new Set()))
  // No room for both: the cellar matters more.
  if (!keep(withOnly([...wines, ...held])) && held.length > 0) keep(withOnly(wines))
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
  forgetGuestTicket(fromUserId)
  forget(load(), (c) => c.fromUserId === fromUserId && !c.acceptedBy)
}

/**
 * The account was deleted: its copy goes, and so does what it accepted from another guest. What
 * another account accepted from it stays, without its id.
 */
export function forgetDeletedAccount(userId: string): void {
  forgetTicketsOf(userId)
  const list = load().map((c) => (c.fromUserId === userId && c.acceptedBy ? { ...c, fromUserId: '' } : c))
  forget(list, (c) => c.fromUserId === userId || c.acceptedBy === userId)
}

/**
 * This account tapped to add the wines it was shown. Noted before anything is sent, which may fail or never be
 * answered (#946). Noted again with `refused` when it is certain that none got in. False when the phone had no
 * room to save that.
 */
export function acceptGuestCarryOver(forUserId: string, shown: Shown, refused = false): boolean {
  const ids = idsOf(shown)
  for (const id of ids) tapped.add(id)
  store(load().map((c) => (c.offeredTo === forUserId && c.wines.some((wine) => ids.has(wine.id)) ? { ...c, acceptedBy: forUserId, refused: refused || undefined } : c)))
  return unsaved === null
}

/** A guest saved their account: it can be opened again, so what it was offered stays with it. */
export function keepOfferFor(userId: string): void {
  const mark = (c: CarryOver): CarryOver => ((c.offeredTo ?? c.to) === userId ? { ...c, toGuest: undefined } : c)
  if (!storeOwner(mark)) store(load().map(mark))
}

/**
 * The guests' wines to offer this account, or null. They get new ids so they
 * never collide with the rows still owned by the guest user, the same ones
 * every time, so an upload that was cut short adds nothing twice. Offered only
 * once it is saved that they are this account's (#946). Never offered
 * to the guest account itself (a sign-in that failed). Without those it put off until the next launch.
 */
export function offerGuestCarryOver(
  forUserId: string,
  newId: () => string = () => crypto.randomUUID(),
  isGuest = false,
): HeldWine[] | null {
  const toGuest = isGuest || undefined
  const mark = (c: CarryOver): CarryOver => {
    const owner = c.offeredTo ?? c.to
    if (owner === forUserId) return { ...c, toGuest }
    if (c.fromUserId === forUserId || (owner && !c.toGuest)) return c
    // Friends tagged by the guest can't exist (guests can't add friends), so drop the tags.
    const wines = c.wines.map((wine) => ({ ...wine, id: undefined, withFriendIds: undefined }) as unknown as HeldWine)
    return { ...c, offeredTo: undefined, to: forUserId, toGuest, wines }
  }
  const open = (c: CarryOver): CarryOver =>
    c.to === forUserId ? { ...c, to: undefined, offeredTo: forUserId, wines: c.wines.map((wine) => ({ ...wine, id: newId(), withFriendIds: [] })) } : c
  if (!load().map(mark).some((c) => (c.offeredTo ?? c.to) === forUserId)) return null
  // Not even room to note whose they are: they stay as they are, for a later launch. Those already noted are offered.
  if (!storeOwner(mark, open)) unsaved = load().map(open)
  const mine = load().filter((c) => c.offeredTo === forUserId)
  const offered = mine.flatMap((c) => c.wines).filter((wine) => !putOff.has(wine.id))
  return offered.length > 0 ? offered : null
}

/**
 * What the sheet says about earlier launches (#946). `again`: it tapped to add all of these then, and they were
 * refused, or nobody knows. `last`: some were tapped then or since, and closing the sheet ends the offer of at least one.
 */
export function earlierTries(forUserId: string, shown: Shown): { again?: 'refused' | 'unanswered'; last: boolean } {
  const accepted = new Map(load().filter((c) => c.offeredTo === forUserId && c.acceptedBy === forUserId).flatMap((c) => c.wines.map((wine) => [wine.id, c.refused])))
  const again = shown.length > 0 && shown.every(({ id }) => accepted.has(id) && !tapped.has(id))
  return {
    again: again ? (shown.every(({ id }) => accepted.get(id)) ? 'refused' : 'unanswered') : undefined,
    last: shown.some(({ id }) => accepted.has(id)) && shown.some(({ id }) => !tapped.has(id)),
  }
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
  const ids = idsOf(wines)
  const from = load().filter((c) => c.offeredTo === forUserId && c.wines.some((wine) => ids.has(wine.id))).map((c) => c.fromUserId)
  // First, while it is still known whose they were (#947).
  if (from.length > 0) claimGuestTickets(from, forUserId)
  drop(forUserId, ids)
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
