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
}

let listener: Listener | null = null
let nextId = 1

/** FeedbackHost registers itself here while it is mounted. */
export function setFeedbackListener(next: Listener | null): void {
  listener = next
}

/** For a toast that must be read, such as why a different account opened. It can be dismissed sooner. */
export const LONG_TOAST_MS = 15_000

export function showToast(message: string, tone: ToastTone = 'info', ms?: number): void {
  if (!listener) {
    console.warn(message)
    return
  }
  listener.toast({ id: nextId++, message, tone, ms })
}

export function showError(message: string, error?: unknown): void {
  if (error !== undefined) console.warn(message, error)
  showToast(message, 'error')
}

export function askConfirm(options: {
  title: string
  message?: string
  confirmLabel: string
  cancelLabel?: string
  destructive?: boolean
  focusCancel?: boolean
}): Promise<boolean> {
  return new Promise((resolve) => {
    if (!listener) {
      resolve(false)
      return
    }
    listener.confirm({
      id: nextId++,
      title: options.title,
      message: options.message,
      confirmLabel: options.confirmLabel,
      cancelLabel: options.cancelLabel ?? 'Cancel',
      destructive: options.destructive ?? false,
      focusCancel: options.focusCancel ?? false,
      resolve,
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

/**
 * True when a change should wait and be sent again, not be given up: the
 * connection dropped, the sign-in needs renewing, or the server is busy or down
 * (#452). A plain 500 is the database refusing it.
 */
export function isTemporaryFailure(error: unknown): boolean {
  if (isNetworkError(error)) return true
  const { status, statusCode } = (error ?? {}) as { status?: unknown; statusCode?: unknown }
  const code = Number(status ?? statusCode)
  return code === 401 || code === 408 || code === 429 || (code > 500 && code < 600)
}

/** One plain sentence for a failed action: "Couldn't load your cellar." plus why, if it's the connection. */
export function failureMessage(action: string, error: unknown): string {
  return isNetworkError(error)
    ? `${action} You're offline or the connection dropped. Try again when you're back online.`
    : `${action} Please try again.`
}
