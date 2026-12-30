import type { Wine } from '../types'
import { isTemporaryFailure } from './feedback'
import { dropTicket, keepGuestTicket, loadGuestTickets, noteTicketHanded, TICKETS_KEY } from './guestTickets'
import { movedPhotosApi, type MovedPhotosApi } from './movedPhotosApi'
import { ownCopyOf } from './winePhotos'

/**
 * Photos of wines that came from another account, mostly a guest's, are still in
 * that account's folder, and go when it does (#947). In the background, one at a
 * time and only while the account is open, this copies each into the account
 * that has the wine, and then changes the wine's address of it. Nothing is said
 * or lost when that fails: the wine keeps the old address, and it is tried again.
 *
 * Around it, the tickets (`guestTickets.ts`): asked for while still the guest,
 * handed in once the wines are the new account's, and finished when nothing on
 * this phone or in the account needs the guest's files any more.
 */

export interface PhotoMove {
  userId: string
  /** This account is open and can be reached. */
  isOpen: () => boolean
  /** Its cellar with what is on screen. Null until the account itself has answered. */
  wines: () => Wine[] | null
  /** What waits for Pro on this phone. Null while it is being sent, when nothing is known about any of it. */
  held: () => Wine[] | null
  /** Anything of this account's is on its way: that goes first. */
  sending: () => boolean
  /** A change to this wine hasn't reached the account. */
  busy: (wineId: string) => boolean
  /** The account has the new address. Heard before this looks at `wines` again. */
  onMoved: (wineId: string, from: string, to: string) => void
  onHeldMoved: (wineId: string, from: string, to: string) => void
}

const TRY_AGAIN_MS = 5 * 60_000
const ASK_AGAIN_MS = 60_000
const RENEW_MS = 30 * 86_400_000
const POLL_MS = 1000
/** How often it looks whether something else is through, before it leaves the rest for another time. */
const POLLS = 60
const UUID = /^[0-9a-f-]{36}$/

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

/** `photos` with one address changed. Never the same one twice. */
export function withPhotoMoved(photos: string[], from: string, to: string): string[] {
  return photos.includes(from) ? [...new Set(photos.map((photo) => (photo === from ? to : photo)))] : photos
}

export function createPhotoMover(api: MovedPhotosApi = movedPhotosApi, wait = pause, now = Date.now) {
  /** By wine and address, when it may be tried again. Until the app closes. */
  const notBefore = new Map<string, number>()
  /** Addresses whose photo no longer exists. */
  const gone = new Set<string>()
  const running = new Map<string, { again: boolean }>()
  const handing = new Map<string, Promise<void>>()
  const asking = new Set<string>()
  let askedAt = -Infinity
  /** The server doesn't know about tickets yet. Asked again at the next launch. */
  let noTickets = false

  /** For the calls about tickets: a failure is never the person's concern. */
  function noteFailure(error: unknown): void {
    if ((error as { code?: string } | null)?.code === 'PGRST202') noTickets = true
    else console.warn('A guest ticket call failed', error)
  }

  /** While still the guest, once there is a photo that could be left behind. */
  async function askTicket(guest: string, wines: readonly Wine[]): Promise<void> {
    const mine = loadGuestTickets().find((t) => t.guest === guest)
    if (noTickets || asking.has(guest) || (mine && !mine.account && now() - mine.asked < RENEW_MS)) return
    if (now() - askedAt < ASK_AGAIN_MS || !wines.some((wine) => wine.photos?.some((url) => url.startsWith('http')))) return
    askedAt = now()
    asking.add(guest)
    try {
      const ticket = await api.requestTicket(guest)
      if (ticket) keepGuestTicket(guest, ticket, now())
    } catch (error) {
      noteFailure(error)
    } finally {
      asking.delete(guest)
    }
  }

  /** Tells the server whose wines this account took over. One at a time; whoever asks meanwhile waits for the same. */
  function handIn(userId: string): Promise<void> {
    const before = handing.get(userId)
    if (before) return before
    if (noTickets || !loadGuestTickets().some((t) => t.account === userId && !t.handed)) return Promise.resolve()
    const next = (async () => {
      try {
        for (const { ticket } of loadGuestTickets().filter((t) => t.account === userId && !t.handed)) {
          const recorded = await api.handIn(userId, ticket)
          if (recorded === null) return
          if (recorded) noteTicketHanded(ticket)
          else dropTicket(ticket)
        }
      } catch (error) {
        noteFailure(error)
      }
    })().finally(() => handing.delete(userId))
    handing.set(userId, next)
    return next
  }

  type Next = { wine: Wine; url: string; held: boolean }
  const keyOf = (wineId: string, url: string) => `${wineId} ${url}`

  function nextPhoto(move: PhotoMove): Next | null {
    const wines = move.wines()
    if (!wines) return null
    const inCellar = new Set(wines.map((wine) => wine.id))
    const waits = (move.held() ?? []).filter((wine) => !inCellar.has(wine.id))
    for (const [list, held] of [[wines, false], [waits, true]] as const) {
      for (const wine of list) {
        if (!UUID.test(wine.id) || (!held && move.busy(wine.id))) continue
        const url = wine.photos?.find((photo) => ownCopyOf(move.userId, wine.id, photo) && (notBefore.get(keyOf(wine.id, photo)) ?? 0) <= now())
        if (url) return { wine, url, held }
      }
    }
    return null
  }

  /**
   * Until no change to this wine is on its way, nor what waits for Pro. False when that takes too long,
   * or the account has closed.
   */
  async function settled(move: PhotoMove, wineId: string): Promise<boolean> {
    for (let polls = 0; move.busy(wineId) || move.held() === null; polls++) {
      if (polls >= POLLS || !move.isOpen()) return false
      await wait(POLL_MS)
    }
    return move.isOpen()
  }

  async function copy(move: PhotoMove, { wine: { id }, url, held }: Next): Promise<void> {
    const { userId } = move
    const own = ownCopyOf(userId, id, url)!
    const photosNow = () => (held ? move.held() : move.wines())?.find((wine) => wine.id === id)?.photos ?? []
    /**
     * Whether it has waited for Pro at any time during this copy, or may have. Then a send of it
     * can have taken the copy before its row is there to say so, and the copy stays.
     */
    let waitedForPro = held
    const lookForPro = () => {
      waitedForPro ||= move.held()?.some((wine) => wine.id === id) ?? true
    }
    lookForPro()
    const photo = await api.download(url)
    // The original has gone. A copy made before may still be there.
    if (photo === 'gone' && (await api.download(own.url)) === 'gone') {
      gone.add(url)
      notBefore.set(keyOf(id, url), Infinity)
      return
    }
    // Removed, or sent, while it was loading.
    if (!move.isOpen() || !photosNow().includes(url)) return
    const isNew = photo !== 'gone' && (await api.upload(own.path, photo)) === 'uploaded'
    lookForPro()
    /** Nothing names the copy that was just made, and nothing is going to. */
    const undo = () => (isNew ? api.remove(own.path).catch(() => {}) : undefined)
    if (!move.isOpen()) return
    if (held && photosNow().includes(url)) {
      move.onHeldMoved(id, url, own.url)
      return
    }
    // The person may have changed the wine meanwhile. Theirs goes first, and it counts.
    if (!(await settled(move, id))) return
    let photos = photosNow()
    for (let tries = 0; tries < 3; tries++) {
      if (photos.includes(url) && (await api.replacePhotos(userId, id, photos, withPhotoMoved(photos, url, own.url)))) {
        if (move.isOpen()) move.onMoved(id, url, own.url)
        return
      }
      if (!move.isOpen()) return
      lookForPro()
      const stored = await api.storedPhotos(userId, id)
      if (!stored?.includes(url)) {
        if (stored?.includes(own.url)) {
          // Another phone was first.
          if (move.isOpen()) move.onMoved(id, url, own.url)
        } else if (move.isOpen()) {
          lookForPro()
          // A spare copy does no harm. A wine left pointing at a removed one has lost its photo.
          if (!waitedForPro && !move.busy(id)) await undo()
        }
        return
      }
      photos = stored
    }
  }

  /** Whether this phone or the account still has a photo of that guest's to copy. */
  function stillNeeded(move: PhotoMove, guest: string): boolean {
    const wines = move.wines()
    const held = move.held()
    if (!wines || !held) return true
    const isNeeded = (text: string) => (text.includes(guest) ? (text.match(/https?:[^"'\s\\]+\/wine-photos\/[^"'\s\\]+/g) ?? []) : []).some((url) => url.includes(`/wine-photos/${guest}/`) && !gone.has(url))
    if ([...wines, ...held].some((wine) => wine.photos?.some(isNeeded))) return true
    // Unsent changes, wines not answered about yet, and other people's. What is kept of the guests themselves needs nothing.
    const left = loadGuestTickets().filter((t) => t.account === move.userId).map((t) => `.${t.guest}`)
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i)
        if (key && key !== TICKETS_KEY && !left.some((end) => key.endsWith(end)) && isNeeded(localStorage.getItem(key) ?? '')) return true
      }
    } catch {
      return true
    }
    return false
  }

  async function finish(move: PhotoMove): Promise<void> {
    if (noTickets) return
    try {
      for (const { guest, ticket } of loadGuestTickets().filter((t) => t.account === move.userId && t.handed)) {
        if (!move.isOpen() || stillNeeded(move, guest)) continue
        if ((await api.finish(move.userId, ticket)) !== null) dropTicket(ticket)
      }
    } catch (error) {
      noteFailure(error)
    }
  }

  async function run(move: PhotoMove): Promise<void> {
    let polls = 0
    let failures = 0
    while (move.isOpen()) {
      const next = nextPhoto(move)
      if (!next) break
      if (move.sending()) {
        if (++polls > POLLS) return
        await wait(POLL_MS)
        continue
      }
      const key = keyOf(next.wine.id, next.url)
      notBefore.set(key, now() + TRY_AGAIN_MS)
      try {
        await copy(move, next)
        failures = 0
      } catch (error) {
        console.warn("A photo wasn't copied into this account", error)
        const { status, statusCode } = error as { status?: number; statusCode?: string }
        // A refusal stays one. Anything else may pass; two in a row are no accident.
        if (!isTemporaryFailure(error)) notBefore.set(key, Infinity)
        else if (Number(status) === 429 || Number(statusCode) === 429 || ++failures > 1) return
      }
    }
    if (move.isOpen()) await finish(move)
  }

  return {
    askTicket,
    handIn,
    /** Copies what there is to copy. Never throws. Asked while it runs, it goes once more afterwards. */
    async tend(move: PhotoMove): Promise<void> {
      const already = running.get(move.userId)
      if (already) {
        already.again = true
        return
      }
      const state = { again: false }
      running.set(move.userId, state)
      try {
        do {
          state.again = false
          await handIn(move.userId)
          await run(move)
        } while (state.again && move.isOpen())
      } catch (error) {
        console.error('Copying photos stopped', error)
      } finally {
        running.delete(move.userId)
      }
    },
  }
}

export const photoMover = createPhotoMover()

/** Deleting an account waits this long, at most, for the server to know which guests' photos were its own. */
const BEFORE_DELETING_MS = 3000
export async function handInBeforeDeleting(userId: string): Promise<void> {
  await Promise.race([photoMover.handIn(userId), pause(BEFORE_DELETING_MS)])
}
