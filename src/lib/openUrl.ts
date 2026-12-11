import { Browser } from '@capacitor/browser'
import { isNativeApp } from './platform'

/** Open external pages in the system browser on native. */
export async function openExternalUrl(url: string): Promise<void> {
  if (isNativeApp()) {
    await Browser.open({ url, presentationStyle: 'popover' })
    return
  }
  window.location.href = url
}

/**
 * Open a page in the Safari / Chrome app itself rather than the in-app sheet.
 * The in-app sheet keeps its own cookies, so an affiliate cookie set there is
 * gone if the person closes it and buys later in their browser.
 * Capacitor hands `window.open` to the OS browser on native (and returns null).
 */
export async function openInSystemBrowser(url: string): Promise<void> {
  if (isNativeApp()) {
    window.open(url, '_blank')
    return
  }
  window.location.href = url
}
