/**
 * Asks an installed build that is too old to update (#454). The oldest build
 * that still works is in a file on our site (public/app-version.json), one
 * number per platform; mobile/MINIMUM_VERSION.md says how to raise it. Anything
 * unclear leaves the app as it is: it never locks anyone out by mistake, and
 * never lets a blocked build back in because a later check failed.
 */
import { App } from '@capacitor/app'
import { useSyncExternalStore } from 'react'
import { SITE_URL } from '../brand'
import { isNativeApp, nativePlatform } from './platform'
import { SCREENSHOT_MODE } from './screenshotMode'

export const APP_VERSION_URL = `${SITE_URL}app-version.json`
export const CHECK_TIMEOUT_MS = 5000
/** Neither phone says when a link failed to open, so a phone still showing us after this long counts as one. */
export const STORE_OPEN_WAIT_MS = 3000

/** `unknown`: the file or the installed build can't be read, so nothing changes. */
export type UpdateVerdict = 'blocked' | 'ok' | 'unknown'

const isBuildNumber = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 0

/** Reads the file's text against the installed build number (CFBundleVersion or versionCode). */
export function updateVerdict(fileText: string, platform: 'ios' | 'android', installedBuild: unknown): UpdateVerdict {
  if (typeof installedBuild !== 'string' || !/^\d+$/.test(installedBuild)) return 'unknown'
  const installed = Number(installedBuild)
  if (!isBuildNumber(installed)) return 'unknown'
  let entry: { minBuild?: unknown; testBuild?: unknown } | null | undefined
  try {
    entry = JSON.parse(fileText)?.[platform]
  } catch {
    return 'unknown'
  }
  if (!isBuildNumber(entry?.minBuild)) return 'unknown'
  // `testBuild` is one exact build to block, for trying the screen on a phone. A bad one matches nothing.
  return installed < entry.minBuild || installed === entry.testBuild ? 'blocked' : 'ok'
}

interface UpdateCheckOptions {
  platform: 'ios' | 'android'
  readBuild: () => Promise<unknown>
  request?: typeof fetch
  timeoutMs?: number
}

export function createUpdateCheck({ platform, readBuild, request = (...args) => fetch(...args), timeoutMs = CHECK_TIMEOUT_MS }: UpdateCheckOptions) {
  let required = false
  let current: AbortController | null = null
  const listeners = new Set<() => void>()
  return {
    required: () => required,
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
    /** Never rejects. A newer check replaces one still waiting. */
    async check(): Promise<void> {
      current?.abort()
      const controller = new AbortController()
      current = controller
      const timer = setTimeout(() => controller.abort(), timeoutMs)
      try {
        const build = await readBuild()
        const response = await request(APP_VERSION_URL, { cache: 'no-store', credentials: 'omit', signal: controller.signal })
        if (response.status !== 200) return
        const verdict = updateVerdict(await response.text(), platform, build)
        if (controller.signal.aborted || verdict === 'unknown' || (verdict === 'blocked') === required) return
        required = verdict === 'blocked'
        for (const listener of listeners) listener()
      } catch {
        // Offline, no answer in time, or no build number: leave things as they are.
      } finally {
        clearTimeout(timer)
      }
    },
  }
}

let active: ReturnType<typeof createUpdateCheck> | null = null

/**
 * Checks now, on return to the app and when the connection comes back. Returns
 * false on the web, which always has the latest code, and in screenshot builds.
 */
export function startUpdateCheck(): boolean {
  if (!isNativeApp() || SCREENSHOT_MODE) return false
  if (active) return true
  const started = createUpdateCheck({
    platform: nativePlatform() === 'ios' ? 'ios' : 'android',
    readBuild: async () => (await App.getInfo()).build,
  })
  active = started
  void started.check()
  window.addEventListener('online', () => void started.check())
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void started.check()
  })
  return true
}

const subscribe = (listener: () => void) => active?.subscribe(listener) ?? (() => {})

/** Whether this build has to be updated before it can be used. */
export function useUpdateRequired(): boolean {
  return useSyncExternalStore(subscribe, () => active?.required() ?? false)
}

/**
 * Keeps everything on the page outside `keep` from being tapped, focused or
 * read out, including what the app adds later, until the returned function runs.
 */
export function holdRestOfPage(keep: Element): () => void {
  const held = new Set<Element>()
  const hidden = new Set<Element>()
  const hold = () => {
    for (const element of document.body.children) {
      if (element === keep || element.hasAttribute('inert')) continue
      element.setAttribute('inert', '')
      held.add(element)
      // For VoiceOver on iOS before 15.5, which has no `inert`.
      if (element.hasAttribute('aria-hidden')) continue
      element.setAttribute('aria-hidden', 'true')
      hidden.add(element)
    }
  }
  // Escape and other keys would still reach the sheets' own window listeners.
  const stopKey = (event: KeyboardEvent) => event.stopPropagation()
  const observer = new MutationObserver(hold)
  // iOS before 15.5 has no `inert`: this at least closes the keyboard.
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
  hold()
  observer.observe(document.body, { childList: true })
  window.addEventListener('keydown', stopKey, true)
  return () => {
    observer.disconnect()
    window.removeEventListener('keydown', stopKey, true)
    for (const element of held) element.removeAttribute('inert')
    for (const element of hidden) element.removeAttribute('aria-hidden')
  }
}

/** Calls `onFail` if the phone is still showing Decanti after a moment. Returns a function that stops waiting. */
export function watchStoreOpening(onFail: () => void, waitMs = STORE_OPEN_WAIT_MS): () => void {
  const stop = () => {
    clearTimeout(timer)
    document.removeEventListener('visibilitychange', onVisibility)
    window.removeEventListener('blur', stop)
  }
  const onVisibility = () => {
    if (document.visibilityState === 'hidden') stop()
  }
  const timer = setTimeout(() => {
    stop()
    onFail()
  }, waitMs)
  document.addEventListener('visibilitychange', onVisibility)
  // Side by side with the store on a tablet or a split screen, Decanti stays visible but loses focus.
  window.addEventListener('blur', stop)
  return stop
}
