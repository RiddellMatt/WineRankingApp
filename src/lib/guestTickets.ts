import { STORAGE_PREFIX } from '../brand'

/**
 * Tickets that tell the server, after a guest's wines went to another account,
 * that they did: only then may the photo files left in the guest's folder go
 * (#947, 20270112_guest_photo_moves.sql), and a month later the guest account
 * (#1030, 20270114_leftover_guests.sql). A ticket signs nobody in. This file is
 * what the phone keeps; `movedPhotos.ts` talks to the server.
 */
export const TICKETS_KEY = `${STORAGE_PREFIX}.guest-move-tickets.v1`

export interface GuestTicket {
  guest: string
  ticket: string
  /** When the server gave it. It is good for 90 days. */
  asked: number
  /** The account that has the guest's wines now, in its cellar or held for Pro. */
  account?: string
  /** The server has recorded that. */
  handed?: true
}

/** A ticket is a nicety: a phone with less room than this keeps none. */
const ROOM_TO_SPARE = 100_000
const MOST = 10

/** What the phone had no room for. It counts while the app is open. */
let unsaved: GuestTicket[] | null = null

export function loadGuestTickets(): GuestTicket[] {
  if (unsaved) return unsaved
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(TICKETS_KEY) ?? '[]')
    return Array.isArray(raw) ? raw.filter((t: GuestTicket | null) => t && typeof t.guest === 'string' && typeof t.ticket === 'string') : []
  } catch {
    return []
  }
}

function save(tickets: GuestTicket[], spare = 0): void {
  try {
    if (tickets.length === 0) localStorage.removeItem(TICKETS_KEY)
    else {
      const text = JSON.stringify(tickets)
      // Spaces after JSON mean nothing when it is read.
      if (spare > 0) localStorage.setItem(TICKETS_KEY, text + ' '.repeat(spare))
      localStorage.setItem(TICKETS_KEY, text)
    }
    unsaved = null
  } catch {
    unsaved = tickets
  }
}

/** In the place of an older one for that guest. */
export function keepGuestTicket(guest: string, ticket: string, now = Date.now()): void {
  save([...loadGuestTickets().filter((t) => t.guest !== guest), { guest, ticket, asked: now }].slice(-MOST), ROOM_TO_SPARE)
}

/** These guests' wines are this account's now, and so is what those guests had taken over from others. */
export function claimGuestTickets(guests: readonly string[], account: string): void {
  const tickets = loadGuestTickets()
  const moved = (t: GuestTicket) => t.guest !== account && ((!t.account && guests.includes(t.guest)) || (t.account !== undefined && guests.includes(t.account)))
  if (tickets.some(moved)) save(tickets.map((t) => (moved(t) ? { ...t, account } : t)))
}

export function noteTicketHanded(ticket: string): void {
  save(loadGuestTickets().map((t) => (t.ticket === ticket ? { ...t, handed: true } : t)))
}

export function dropTicket(ticket: string): void {
  save(loadGuestTickets().filter((t) => t.ticket !== ticket))
}

/** The guest saved their account, or was given up: nothing of theirs moved. */
export function forgetGuestTicket(guest: string): void {
  const tickets = loadGuestTickets()
  const kept = tickets.filter((t) => t.guest !== guest || t.account)
  if (kept.length < tickets.length) save(kept)
}

/** That account was deleted, and the server goes by what it has recorded. */
export function forgetTicketsOf(userId: string): void {
  const tickets = loadGuestTickets()
  const kept = tickets.filter((t) => t.guest !== userId && t.account !== userId)
  if (kept.length < tickets.length) save(kept)
}

/** Makes room for something that matters more, and tries it again. Its answer; the tickets come back if it is no. */
export function dropTicketsForRoom(again: () => boolean): boolean {
  let saved: string | null = null
  try {
    saved = localStorage.getItem(TICKETS_KEY)
    if (saved === null) return false
    const tickets = loadGuestTickets()
    localStorage.removeItem(TICKETS_KEY)
    if (again()) {
      unsaved = tickets
      return true
    }
    localStorage.setItem(TICKETS_KEY, saved)
  } catch {
    // Storage blocked.
  }
  return false
}
