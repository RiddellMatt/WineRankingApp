import { STORAGE_PREFIX } from '../brand'
import { cantReachAccount } from './accountAway'
import { track } from './analytics'
import { freeScansLeft, refreshFreeScansLeft, setFreeScansLeft } from './freeScans'
import { getSupabase } from './supabase'
import { withTimeLimit } from './timeLimit'

/**
 * A free AI scan the app couldn't show doesn't count (#957). Each scan is sent
 * with a random id; when it failed on our side of the answer, or no answer came,
 * the app asks the server to give that one back (`return_scan`). One that can't
 * be asked about now is kept on the phone, for its account, and asked again when
 * the connection or the app comes back, at launch and before the next scan.
 */
export interface UnshownScan {
  id: string
  kind: 'menu' | 'shelf' | 'label'
  /** The failure's reason, as in `menu_scan_failed`. */
  reason: string
}

/** `none`: the server didn't know this scan. The request may still arrive, so the next launch asks once more. */
type Waiting = UnshownScan & { none?: boolean }

/** `returned`, `already` (it didn't count anyway), `none` (no such scan) or `cap` (no more give-backs for this account). */
type Answer = 'returned' | 'already' | 'none' | 'cap'
const ANSWERS: readonly unknown[] = ['returned', 'already', 'none', 'cap'] satisfies Answer[]

/** How long a scan screen waits for the answer. One that comes later still counts. */
export const RETURN_WAIT_MS = 5_000
/** When a request that gets no answer is given up, to be sent again later. */
const ASK_LIMIT_MS = 15_000
/** Far more than anyone has waiting. The oldest go first. */
const MOST_KEPT = 20

const keyOf = (userId: string) => `${STORAGE_PREFIX}.scan-returns.v1.${userId}`

function waitingFor(userId: string): Waiting[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(keyOf(userId)) ?? '[]')
    return Array.isArray(saved) ? saved.filter((scan): scan is Waiting => typeof (scan as Waiting | null)?.id === 'string') : []
  } catch {
    // Damaged or blocked storage: nothing is known to wait.
    return []
  }
}

function change(userId: string, next: (scans: Waiting[]) => Waiting[]): void {
  try {
    const scans = next(waitingFor(userId)).slice(-MOST_KEPT)
    if (scans.length === 0) localStorage.removeItem(keyOf(userId))
    else localStorage.setItem(keyOf(userId), JSON.stringify(scans))
  } catch {
    // Storage blocked: this scan is only asked about now.
  }
}

/** Scans the server didn't know since the app opened: asked about again only at the next launch. */
const unknownNow = new Set<string>()
const askable = (userId: string) => waitingFor(userId).filter((scan) => !unknownNow.has(scan.id))

/** The person signed in on this phone, if it is this account. */
async function signedIn(userId: string) {
  const { data } = await getSupabase().auth.getSession()
  return data.session?.user.id === userId ? data.session.user : null
}

/** Null when it wasn't answered, or couldn't be asked. The scan then goes on waiting. */
async function send(userId: string, scan: Waiting, late: boolean): Promise<Answer | null> {
  let answer: Answer | null = null
  try {
    answer = await withTimeLimit(ASK_LIMIT_MS, async (signal) => {
      if (!(await signedIn(userId))) return null
      const { data, error } = await getSupabase().rpc('return_scan', { scan_id: scan.id }).abortSignal(signal)
      if (error) throw error
      if (!ANSWERS.includes(data)) throw new Error('Unknown answer')
      return data as Answer
    })
    if (answer === null) return null
  } catch (error) {
    console.warn('Could not give a scan back yet', error)
  }
  if (answer === 'none') unknownNow.add(scan.id)
  if (answer !== null) {
    const keep = answer === 'none' && !scan.none
    change(userId, (scans) => scans.flatMap((each) => (each.id !== scan.id ? each : keep ? { ...each, none: true } : [])))
  }
  // A retry that fails again says nothing new.
  if (answer !== null || !late) {
    track({ name: 'scan_returned', props: { kind: scan.kind, reason: scan.reason, result: answer ?? 'failed', late } })
  }
  return answer
}

const asking = new Map<string, Promise<Answer | null>>()
function ask(userId: string, scan: Waiting, late: boolean): Promise<Answer | null> {
  const running = asking.get(scan.id)
  if (running) return running
  const asked = send(userId, scan, late).finally(() => asking.delete(scan.id))
  asking.set(scan.id, asked)
  return asked
}

/** The count as the server has it now. */
async function readCount(userId: string): Promise<void> {
  const user = await signedIn(userId).catch(() => null)
  if (user) await refreshFreeScansLeft(userId, user.is_anonymous === true)
}

/** What `promise` gives, or undefined after `ms`. It carries on either way. */
function within<T>(ms: number, promise: Promise<T>): Promise<T | undefined> {
  return withTimeLimit(ms, () => promise).catch(() => undefined)
}

/**
 * Asks for a scan back as soon as it failed, and waits a little for the answer.
 * True when it is certain that it doesn't count. `before` is the count on this
 * phone before the scan.
 */
export async function giveBackScan(userId: string, scan: UnshownScan, before: number): Promise<boolean> {
  // Kept first: the app may be closed before the answer.
  change(userId, (scans) => [...scans, scan])
  if (cantReachAccount()) return false
  const until = Date.now() + RETURN_WAIT_MS
  const asked = ask(userId, scan, false)
  const counted = asked.then((answer) => (answer === null ? undefined : readCount(userId)))
  const answer = await within(RETURN_WAIT_MS, asked)
  if (answer === 'returned' || answer === 'already') {
    setFreeScansLeft(Math.max(freeScansLeft(), before))
    return true
  }
  // It stays counted: the card needs the real count.
  if (answer === 'cap') await within(Math.max(0, until - Date.now()), counted)
  return false
}

/** Whether a scan of this account waits to be given back, and asking could help now. */
export function scanReturnsWaiting(userId: string | null | undefined): boolean {
  return Boolean(userId) && !cantReachAccount() && askable(userId!).length > 0
}

/** Asks again about every scan that waits, then reads the count. Never rejects. */
export async function retryScanReturns(userId: string): Promise<void> {
  if (!scanReturnsWaiting(userId)) return
  const answers = await Promise.all(askable(userId).map((scan) => ask(userId, scan, true)))
  if (answers.some((answer) => answer !== null)) await readCount(userId)
}

/** The same before a scan, which mustn't wait long. */
export async function settleScanReturns(userId: string): Promise<void> {
  await within(RETURN_WAIT_MS, retryScanReturns(userId))
}
