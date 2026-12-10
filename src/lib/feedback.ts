/**
 * In-app messages instead of the browser's alert() and confirm(), which show
 * as a web page dialog inside the app. FeedbackHost draws them.
 */

export type ToastTone = 'info' | 'error'

export interface ToastRequest {
  id: number
  message: string
  tone: ToastTone
}

export interface ConfirmRequest {
  id: number
  title: string
  message?: string
  confirmLabel: string
  cancelLabel: string
  destructive: boolean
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

export function showToast(message: string, tone: ToastTone = 'info'): void {
  if (!listener) {
    console.warn(message)
    return
  }
  listener.toast({ id: nextId++, message, tone })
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
      resolve,
    })
  })
}

/** True when an error looks like the connection, not the request. */
export function isNetworkError(error: unknown): boolean {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true
  const message = error instanceof Error ? error.message : String(error ?? '')
  return /failed to fetch|networkerror|network request failed|load failed|internet connection|timed? ?out/i.test(message)
}

/** One plain sentence for a failed action: "Couldn't load your cellar." plus why, if it's the connection. */
export function failureMessage(action: string, error: unknown): string {
  return isNetworkError(error)
    ? `${action} You're offline or the connection dropped. Try again when you're back online.`
    : `${action} Please try again.`
}
