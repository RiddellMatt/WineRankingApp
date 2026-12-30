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

function load(): CarryOver[] {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '[]') as CarryOver | CarryOver[]
    // Older builds kept one, not a list.
    return (Array.isArray(raw) ? raw : [raw]).filter((c) => c && Array.isArray(c.wines) && c.wines.length > 0)
  } catch {
    return []
  }
}

/** False when the phone couldn't keep them. */
function store(list: CarryOver[]): boolean {
  try {
    if (list.length === 0) localStorage.removeItem(KEY)
    else localStorage.setItem(KEY, JSON.stringify(list))
    return true
  } catch {
    // Too full for photos that were never uploaded: the wines matter more.
    const light = list.map((c) => ({ ...c, wines: c.wines.map((w) => ({ ...w, photos: w.photos?.filter((url) => !url.startsWith('data:')) })) }))
    try {
      localStorage.setItem(KEY, JSON.stringify(light))
      return true
    } catch {
      // Storage blocked: the wines stay on the guest account.
      return false
    }
  }
}

/** With the wines that wait for Pro, which stay marked as picked from a file (#877). */
export function saveGuestCarryOver(fromUserId: string, wines: Wine[]): void {
  const others = load().filter((c) => c.fromUserId !== fromUserId)
  const withOnly = (carried: HeldWine[]) => (carried.length > 0 ? [...others, { fromUserId, wines: carried }] : others)
  const have = new Set(wines.map((wine) => wine.id))
  const held = (loadHeldBackWines(fromUserId) ?? []).filter((wine) => !have.has(wine.id))
    .map((wine): HeldWine => (wine.fromFile ? { ...plainWine(wine), fromFile: true } : plainWine(wine)))
  // No room for both: the cellar matters more.
  if (!store(withOnly([...wines, ...held])) && held.length > 0) store(withOnly(wines))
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

/** This account tapped to add what it was offered. Noted before anything is sent, which may fail or never be answered (#946). */
export function acceptGuestCarryOver(forUserId: string): void {
  store(load().map((c) => (c.offeredTo === forUserId ? { ...c, acceptedBy: forUserId } : c)))
}

/** A guest saved their account: it can be opened again, so what it was offered stays with it. */
export function keepOfferFor(userId: string): void {
  store(load().map((c) => (c.offeredTo === userId ? { ...c, toGuest: false } : c)))
}

/**
 * The guests' wines to offer this account, or null. They get new ids so they
 * never collide with the rows still owned by the guest user, the same ones
 * every time, so an upload that was cut short adds nothing twice. Never offered
 * to the guest account itself (a sign-in that failed).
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
  const offered = list.filter((c) => c.offeredTo === forUserId).flatMap((c) => c.wines)
  if (offered.length === 0) return null
  store(list)
  return offered
}

function drop(isDone: (carried: CarryOver) => boolean): void {
  const list = load()
  for (const carried of list) if (isDone(carried)) saveHeldBackWines(carried.fromUserId, null)
  store(list.filter((c) => !isDone(c)))
}

/** The wines this account was offered are in its cellar, or held for it. */
export function answerGuestCarryOver(forUserId: string): void {
  drop((c) => c.offeredTo === forUserId)
}

/** "Not now". Wines it tapped to add before, and that didn't get in, are offered again on the next launch. */
export function declineGuestCarryOver(forUserId: string): void {
  drop((c) => c.offeredTo === forUserId && c.acceptedBy !== forUserId)
}
