/**
 * A stand-in for the phone around the app, only in a harness build asked for
 * with `openApp({ phone: 'ios' })` or `'android'`: src/lib/platform.ts and the
 * two Capacitor plugins a browser sign-in needs. The browser opens nothing: it
 * notes the address, and index.mjs reports it closed or delivers the redirect.
 * Everything else on the phone keeps its web version, and Apple's own sign-in
 * sheet is missing, as on Android and older iOS builds.
 */
interface HarnessPhone {
  platform: 'ios' | 'android'
  /** The installed build number; null when the phone can't say. */
  build: string | null
  /** Every address opened, oldest first. */
  opened: string[]
  browserOpen: boolean
  fire: (event: string, data?: unknown) => void
}

/** Set before the app loads, by `prepare` in index.mjs. */
const phone = (window as unknown as { harnessPhone: HarnessPhone }).harnessPhone

export const isNativeApp = () => true
export const nativePlatform = () => phone.platform

const listeners = new Map<string, Set<(data: unknown) => void>>()
phone.fire = (event, data) => listeners.get(event)?.forEach((listener) => listener(data))
async function addListener(event: string, listener: (data: unknown) => void) {
  const heard = listeners.get(event) ?? new Set()
  listeners.set(event, heard.add(listener))
  return { remove: async () => void heard.delete(listener) }
}

export const Browser = {
  addListener,
  open: async ({ url }: { url: string }) => {
    phone.opened.push(url)
    phone.browserOpen = true
  },
  // As on iOS, closing nothing is an error. The plugin doesn't report a close the app asked for.
  close: async () => {
    if (!phone.browserOpen) throw new Error('No active window to close!')
    phone.browserOpen = false
  },
}

/** As in Capacitor: the phone's browser or store takes the address, and the page gets nothing back. */
window.open = (url) => {
  phone.opened.push(String(url))
  return null
}

export const App = {
  addListener,
  getLaunchUrl: async () => undefined,
  getInfo: async () => {
    if (phone.build === null) throw new Error('No app info')
    return { name: 'Decanti', id: 'harness', version: '1.0', build: phone.build }
  },
}
