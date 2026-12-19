/**
 * "How was it?" (DEVELOPMENT_PLAN #24). When someone saves a wine to Want to
 * try from a menu scan, they were most likely about to drink it. The next
 * morning a local notification asks how it was; tapping it opens the form to
 * log and rate that wine. Phone only: nothing reaches the server.
 *
 * The reminder is skipped or cancelled when the wine is no longer on Want to
 * try (logged, deleted), and it respects the "How was it?" switch in
 * Notifications settings.
 */
import { STORAGE_PREFIX } from '../brand'

/** Local hour the reminder fires at. */
export const HOW_WAS_IT_HOUR = 10
/** Saved before this hour counts as last night, so the reminder is the same morning. */
const LATE_NIGHT_END_HOUR = 5

const PENDING_KEY = `${STORAGE_PREFIX}.how-was-it.v1`
export const HOW_WAS_IT_EVENT = 'decanti:how-was-it'

/** The morning after `savedAt`, at 10:00 local time. */
export function howWasItFireAt(savedAt: Date): Date {
  const at = new Date(savedAt)
  if (at.getHours() >= LATE_NIGHT_END_HOUR) at.setDate(at.getDate() + 1)
  at.setHours(HOW_WAS_IT_HOUR, 0, 0, 0)
  return at
}

/** A stable positive 31-bit id per wine, as the plugins need an int. */
export function reminderIdForWine(wineId: string): number {
  let hash = 0
  for (let i = 0; i < wineId.length; i += 1) hash = (hash * 31 + wineId.charCodeAt(i)) | 0
  return (Math.abs(hash) % 2_000_000_000) + 1
}

export function howWasItCopy(name: string): { title: string; body: string } {
  const clean = name.trim()
  return {
    title: 'How was it?',
    body: clean ? `Rate the ${clean} while you remember it.` : 'Rate last night’s wine while you remember it.',
  }
}

function readPending(): string[] {
  try {
    const raw = localStorage.getItem(PENDING_KEY)
    const list = raw ? (JSON.parse(raw) as unknown) : []
    return Array.isArray(list) ? list.filter((id): id is string => typeof id === 'string') : []
  } catch {
    return []
  }
}

function writePending(ids: string[]): void {
  try {
    if (ids.length) localStorage.setItem(PENDING_KEY, JSON.stringify(ids.slice(-20)))
    else localStorage.removeItem(PENDING_KEY)
  } catch {
    // Storage full or blocked: the reminder still fires; it just can't be cancelled early.
  }
}

type NotificationsPlugin = typeof import('@capacitor/local-notifications').LocalNotifications

/**
 * Loads the plugin on a native build, null on the web. The plugin comes back
 * inside an object: Capacitor's plugin object throws on `.then`, so returning
 * it bare from an async function rejects the promise
 * ("LocalNotifications.then() is not implemented on android", #348).
 */
async function loadNativeNotifications(): Promise<{ notifications: NotificationsPlugin } | null> {
  const { isNativeApp } = await import('./platform')
  if (!isNativeApp()) return null
  const { LocalNotifications } = await import('@capacitor/local-notifications')
  return { notifications: LocalNotifications }
}

let loadNotifications = loadNativeNotifications

/** Tests only: swap in a fake plugin (pass null to restore the real one). */
export function setNotificationsLoaderForTest(
  loader: (() => Promise<{ notifications: NotificationsPlugin } | null>) | null,
): void {
  loadNotifications = loader ?? loadNativeNotifications
}

/** Schedule the reminder for a wine just saved from a menu. Asks for permission once, here, in context. */
export async function scheduleHowWasIt(wine: { id: string; name: string }, now = new Date()): Promise<void> {
  try {
    const loaded = await loadNotifications()
    if (!loaded) return
    const { notifications } = loaded
    let permission = await notifications.checkPermissions()
    if (permission.display === 'prompt' || permission.display === 'prompt-with-rationale') {
      permission = await notifications.requestPermissions()
    }
    if (permission.display !== 'granted') return
    const id = reminderIdForWine(wine.id)
    const { title, body } = howWasItCopy(wine.name)
    await notifications.cancel({ notifications: [{ id }] })
    await notifications.schedule({
      notifications: [
        {
          id,
          title,
          body,
          schedule: { at: howWasItFireAt(now), allowWhileIdle: true },
          extra: { kind: 'how_was_it', wineId: wine.id },
        },
      ],
    })
    writePending([...readPending().filter((x) => x !== wine.id), wine.id])
  } catch (err) {
    console.warn('how-was-it schedule failed', err)
  }
}

/** Cancel reminders for wines that are no longer on Want to try. */
export async function cancelHowWasItExcept(wishlistIds: ReadonlySet<string>): Promise<void> {
  const pending = readPending()
  const stale = pending.filter((id) => !wishlistIds.has(id))
  if (!stale.length) return
  writePending(pending.filter((id) => wishlistIds.has(id)))
  try {
    const loaded = await loadNotifications()
    await loaded?.notifications.cancel({ notifications: stale.map((id) => ({ id: reminderIdForWine(id) })) })
  } catch (err) {
    console.warn('how-was-it cancel failed', err)
  }
}

/** Cancel every pending reminder, for sign-out or a switched-off setting. */
export async function cancelAllHowWasIt(): Promise<void> {
  await cancelHowWasItExcept(new Set())
}

/**
 * Listen for taps on the reminder. The app shell opens the wine from the
 * `HOW_WAS_IT_EVENT` window event (detail: the wine id). Call once at launch,
 * so a tap that cold-starts the app is still caught.
 */
export async function listenForHowWasIt(): Promise<void> {
  try {
    const loaded = await loadNotifications()
    if (!loaded) return
    await loaded.notifications.addListener('localNotificationActionPerformed', (action) => {
      const extra = action.notification.extra as { kind?: string; wineId?: string } | undefined
      if (extra?.kind !== 'how_was_it' || !extra.wineId) return
      const wineId = extra.wineId
      writePending(readPending().filter((id) => id !== wineId))
      // The app may still be loading the cellar on a cold start; App.tsx keeps the last request.
      pendingOpen = wineId
      window.dispatchEvent(new CustomEvent(HOW_WAS_IT_EVENT, { detail: wineId }))
    })
  } catch (err) {
    console.warn('how-was-it listener failed', err)
  }
}

let pendingOpen: string | null = null

/** The wine a reminder tap asked to open, if the app hasn't handled it yet. */
export function takePendingHowWasIt(): string | null {
  const id = pendingOpen
  pendingOpen = null
  return id
}
