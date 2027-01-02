/**
 * A stand-in for the phone around the app, only in a harness build asked for
 * with `openApp({ phone: 'ios' })` or `'android'`: src/lib/platform.ts and the
 * two Capacitor plugins a browser sign-in needs. The browser opens nothing: it
 * notes the address, and index.mjs reports it closed or delivers the redirect.
 * It also answers for Google's consent (`privacyOptions`), but never shows an ad:
 * with `ads` the app asks for them as on a phone, and the requests are only noted.
 * Files another app shared are the ones in `files`, and only those (#940).
 * Everything else on the phone keeps its web version, and Apple's own
 * sheet is missing, as on Android and older iOS builds, unless asked for with
 * `appleSheet` (then each one waits in `appleSheets` for a check to answer it).
 */
import { Capacitor, registerPlugin } from '@capacitor/core'
import { AdMob as WebAdMob } from '@capacitor-community/admob/dist/esm/index.js'
import { Filesystem as WebFilesystem } from '@capacitor/filesystem/dist/esm/index.js'

export * from '@capacitor-community/admob/dist/esm/index.js'
export * from '@capacitor/filesystem/dist/esm/index.js'

interface HarnessPhone {
  platform: 'ios' | 'android'
  /** The installed build number; null when the phone can't say. */
  build: string | null
  /** Every address opened, oldest first. */
  opened: string[]
  browserOpen: boolean
  fire: (event: string, data?: unknown) => void
  /** What Google's SDK says about the way back to the privacy choices. */
  privacyOptions: 'UNKNOWN' | 'NOT_REQUIRED' | 'REQUIRED'
  /** Holds the launch's consent check back until it resolves. */
  consentAnswer?: Promise<void>
  /** How often its form was asked for, and the way to end the one that is up. */
  privacyForms: number
  endPrivacyForm?: (error?: string) => void
  /** A fresh install that runs ads, inside or outside the EEA. Null: ads never start. */
  ads: 'eea' | 'other' | null
  /** What the app asked of AdMob that a person could see: forms, prompts and banners. */
  adCalls: string[]
  /** What each of Apple's sheets was asked for, oldest first. Null: a build without the sheet. */
  appleSheets: unknown[] | null
  /** The copies iOS made of files shared to the app: address to base64 (`shareFile` in index.mjs). */
  files?: Record<string, string>
  /** The address a cold start was for. As in Capacitor, both ways to hear of it give it. */
  launchUrl?: string
  /** Ends the one that is up: with what the plugin returns, or closed by the person. */
  endAppleSheet?: (answer?: object) => void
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
  // Kept until someone listens, then gone (`retainUntilConsumed` in Capacitor's App plugin).
  if (event === 'appUrlOpen' && phone.launchUrl && heard.size === 1) listener({ url: phone.launchUrl })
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
  getLaunchUrl: async () => (phone.launchUrl ? { url: phone.launchUrl } : undefined),
  getInfo: async () => {
    if (phone.build === null) throw new Error('No app info')
    return { name: 'Decanti', id: 'harness', version: '1.0', build: phone.build }
  },
}

/** The shared copies, as the plugin on iOS gives them: base64, and an error for one that is gone. */
const copies: Record<string, (options: { path: string; directory?: string }) => Promise<unknown>> = {
  stat: async ({ path }) => ({ size: atob(copyAt(path)).length }),
  readFile: async ({ path }) => ({ data: copyAt(path) }),
  deleteFile: async ({ path }) => {
    copyAt(path)
    delete phone.files?.[path]
  },
  readdir: async ({ path, directory }) => {
    if (path !== 'Inbox' || directory !== 'DOCUMENTS') throw new Error('No such folder')
    return { files: Object.keys(phone.files ?? {}).map((uri) => ({ type: 'file', uri })) }
  },
}
function copyAt(path: string): string {
  const data = phone.files?.[path]
  if (data === undefined) throw new Error(`No file at ${path}`)
  return data
}
export const Filesystem = new Proxy(WebFilesystem, {
  get: (real, name) => (options: { path: string }) =>
    name in copies && (options.path.startsWith('file:') || name === 'readdir') ? copies[name as string](options) : Reflect.get(real, name)(options),
})

const consentState = () => ({ status: phone.privacyOptions === 'REQUIRED' ? 'OBTAINED' : phone.privacyOptions, isConsentFormAvailable: false, canRequestAds: phone.privacyOptions !== 'UNKNOWN', privacyOptionsRequirementStatus: phone.privacyOptions })
const consent: Record<string, () => Promise<unknown>> = {
  requestConsentInfo: async () => {
    await phone.consentAnswer
    return consentState()
  },
  getConsentState: async () => consentState(),
  showPrivacyOptionsForm: () => {
    phone.privacyForms++
    return new Promise<void>((resolve, reject) => {
      phone.endPrivacyForm = (error) => (error === undefined ? resolve() : reject(new Error(error)))
    })
  },
}

/** The first run of ads: neither question answered yet. */
let answered = phone.ads === 'other'
let tracking = 'notDetermined'
const adState = () => ({
  status: phone.ads === 'other' ? 'NOT_REQUIRED' : answered ? 'OBTAINED' : 'REQUIRED',
  isConsentFormAvailable: phone.ads === 'eea',
  canRequestAds: answered,
  privacyOptionsRequirementStatus: phone.ads === 'eea' ? 'REQUIRED' : 'NOT_REQUIRED',
  gdprApplies: phone.ads === 'eea' ? 1 : 0,
  purposeConsents: phone.ads === 'eea' && answered ? '1111111111' : '',
})
const seen = (name: string, then = () => {}) => async () => {
  phone.adCalls.push(name)
  then()
}
const ads: typeof consent = {
  ...consent,
  requestConsentInfo: async () => {
    await new Promise((resolve) => setTimeout(resolve, 400))
    return adState()
  },
  getConsentState: async () => adState(),
  showConsentForm: seen('showConsentForm', () => { answered = true }),
  trackingAuthorizationStatus: async () => ({ status: tracking }),
  requestTrackingAuthorization: seen('requestTrackingAuthorization', () => { tracking = 'authorized' }),
  initialize: async () => undefined,
  showBanner: seen('showBanner'),
  removeBanner: async () => undefined,
}
if (phone.ads) {
  const really = Capacitor.isPluginAvailable
  Capacitor.isPluginAvailable = (name) => name === 'AdMob' || really(name)
}
const standIn = phone.ads ? ads : consent
export const AdMob = new Proxy(WebAdMob, { get: (real, name) => standIn[name as string] ?? Reflect.get(real, name) })

// Before appleSignIn.ts registers it: the first one stays.
if (phone.appleSheets) {
  registerPlugin('DecantiAppleSignIn', {
    web: {
      authorize: (options: unknown) => new Promise((resolve, reject) => {
        phone.appleSheets?.push(options)
        phone.endAppleSheet = (answer) => (answer ? resolve(answer) : reject(Object.assign(new Error('Cancelled'), { code: 'CANCELED' })))
      }),
    },
  })
}
