/**
 * In-app messages instead of the browser's alert() and confirm(), which show
 * as a web page dialog inside the app. FeedbackHost draws them.
 */

export type ToastTone = 'info' | 'error'

export interface ToastRequest {
  id: number
  message: string
  tone: ToastTone
  /** How long it stays, when not the usual time. */
  ms?: number
  /** One thing to do about it, in place of OK: "Undo". */
  action?: ToastAction
}

export interface ToastAction {
  label: string
  run: () => void
}

export interface ConfirmRequest {
  id: number
  title: string
  message?: string
  confirmLabel: string
  cancelLabel: string
  destructive: boolean
  /** Opens with Cancel focused, not the button that confirms. */
  focusCancel: boolean
  resolve: (ok: boolean) => void
}

type Listener = {
  toast: (toast: ToastRequest) => void
  confirm: (request: ConfirmRequest) => void
  dismiss: (id?: number) => void
  /** Takes a question away unanswered, which counts as Cancel. */
  withdraw?: (id: number) => void
}

let listener: Listener | null = null
let nextId = 1

/** FeedbackHost registers itself here while it is mounted. */
export function setFeedbackListener(next: Listener | null): void {
  listener = next
}

/** Takes away the toast on screen: it was about an account that has just closed. With an id, only that toast. */
export function dismissToast(id?: number): void {
  listener?.dismiss(id)
}

/** For a toast that must be read, such as why a different account opened. It can be dismissed sooner. */
export const LONG_TOAST_MS = 15_000

/** For a toast with something to tap: long enough to read it, see the slip and reach it. */
export const ACTION_TOAST_MS = 10_000

/** Returns the toast's id, for `dismissToast`. */
export function showToast(message: string, tone: ToastTone = 'info', ms?: number, action?: ToastAction): number {
  const id = nextId++
  if (listener) listener.toast({ id, message, tone, ms, action })
  else console.warn(message)
  return id
}

export function showError(message: string, error?: unknown): void {
  if (error !== undefined) console.warn(message, error)
  showToast(message, 'error')
}

/**
 * Counts each question answered yes. Work that only hears that someone else's
 * question is over compares two readings to tell a yes from a no.
 */
let agreed = 0

export function agreedCount(): number {
  return agreed
}

export function askConfirm(options: {
  title: string
  message?: string
  confirmLabel: string
  cancelLabel?: string
  destructive?: boolean
  focusCancel?: boolean
  /** Aborted, the question goes: what it was about is gone. */
  signal?: AbortSignal
}): Promise<boolean> {
  return new Promise((resolve) => {
    if (!listener) {
      resolve(false)
      return
    }
    const id = nextId++
    options.signal?.addEventListener('abort', () => listener?.withdraw?.(id))
    listener.confirm({
      id,
      title: options.title,
      message: options.message,
      confirmLabel: options.confirmLabel,
      cancelLabel: options.cancelLabel ?? 'Cancel',
      destructive: options.destructive ?? false,
      focusCancel: options.focusCancel ?? false,
      resolve: (ok) => {
        if (ok) agreed += 1
        resolve(ok)
      },
    })
  })
}

/** True when an error looks like the connection, not the request. */
export function isNetworkError(error: unknown): boolean {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true
  // supabase-js returns a dropped request as a plain object, not an Error.
  const message = String((error as { message?: unknown } | null | undefined)?.message ?? error ?? '')
  return /failed to fetch|networkerror|network request failed|load failed|internet connection|timed? ?out/i.test(message)
}

/** No answer from the server itself: a dropped connection, a timeout, or a gateway in front of it. The change may have been saved. */
export function isUnanswered(error: unknown): boolean {
  const { status } = (error ?? {}) as { status?: unknown }
  return isNetworkError(error) || status === 0 || status === 408 || Number(status) >= 502
}

/**
 * True when a change should wait and be sent again, not be given up: the
 * connection dropped, the sign-in needs renewing, or the server is busy, down or
 * failing (#452). The database refuses a change with a 4xx.
 */
export function isTemporaryFailure(error: unknown): boolean {
  if (isNetworkError(error)) return true
  // The photo store can answer 400 and name the real status in the body.
  const { status, statusCode } = (error ?? {}) as { status?: unknown; statusCode?: unknown }
  return [status, statusCode].map(Number).some((code) => code === 401 || code === 408 || code === 429 || (code >= 500 && code < 600))
}

/** A plain 500 can be about this one change, so the ones behind it are still sent. */
export function mayBeThisChange(error: unknown): boolean {
  return Number((error as { status?: unknown } | null | undefined)?.status) === 500
}

/** One plain sentence for a failed action: "Couldn't load your cellar." plus why, if it's the connection. */
export function failureMessage(action: string, error: unknown): string {
  return isNetworkError(error)
    ? `${action} You're offline or the connection dropped. Try again when you're back online.`
    : `${action} Please try again.`
}
