import { Capacitor, type PluginListenerHandle } from '@capacitor/core'
import { PushNotifications } from '@capacitor/push-notifications'
import { getSupabase } from './supabase'
import { track } from './analytics'
import { isNativeApp } from './platform'
import {
  ACCOUNT_EVENT,
  MOBILE_ACCOUNT_REDIRECT,
  MOBILE_SCAN_LINK,
  parseFriendsDeepLink,
  requestScan,
} from './mobileDeepLinks'
import { STORAGE_PREFIX } from '../brand'

type PlatformToken = 'ios' | 'android'

let startedForUser: string | null = null
let lastToken: string | null = null
let handles: PluginListenerHandle[] = []

/**
 * A random secret for this install, kept across sign-outs (it is not in
 * LOCAL_ACCOUNT_KEYS). The server lets an account take over a push token that
 * another account registered only when it presents the same secret, so
 * knowing someone's token is not enough to receive their pushes.
 */
const PUSH_INSTALL_KEY = `${STORAGE_PREFIX}.push-install.v1`

function pushInstallSecret(): string | undefined {
  try {
    let secret = localStorage.getItem(PUSH_INSTALL_KEY)
    if (!secret) {
      secret = crypto.randomUUID()
      localStorage.setItem(PUSH_INSTALL_KEY, secret)
    }
    return secret
  } catch {
    return undefined
  }
}

function deviceTimeZone(): string | undefined {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || undefined
  } catch {
    return undefined
  }
}

async function registerTokenWithServer(token: string, platform: PlatformToken): Promise<void> {
  lastToken = token
  const { error } = await getSupabase().functions.invoke('register-push-token', {
    body: { token, platform, installSecret: pushInstallSecret(), timeZone: deviceTimeZone() },
  })
  if (error) {
    console.warn('register-push-token failed', error)
  }
}

async function removeTokenFromServer(token: string | null): Promise<void> {
  if (!token) return
  await getSupabase().functions.invoke('register-push-token', {
    body: { token, remove: true },
  })
}

export const PUSH_NAV_EVENT = 'decanti:push-navigate'

function emitPushNavigation(tab: 'feed' | 'manage'): void {
  window.dispatchEvent(new CustomEvent(PUSH_NAV_EVENT, { detail: { tab } }))
}

function handleNotificationAction(data: Record<string, unknown> | undefined): void {
  const deepLink = typeof data?.deepLink === 'string' ? data.deepLink : ''
  if (deepLink.startsWith(MOBILE_SCAN_LINK)) {
    requestScan()
    return
  }
  if (deepLink.startsWith(MOBILE_ACCOUNT_REDIRECT)) {
    window.dispatchEvent(new CustomEvent(ACCOUNT_EVENT))
    return
  }
  const tab = parseFriendsDeepLink(deepLink)
  if (tab) emitPushNavigation(tab)
}

/** The push's `kind` (set by the server), or a guess from its link for older pushes. */
export function pushKind(data: Record<string, unknown> | undefined): string {
  if (typeof data?.kind === 'string' && data.kind) return data.kind.slice(0, 40)
  const deepLink = typeof data?.deepLink === 'string' ? data.deepLink : ''
  if (deepLink.startsWith(MOBILE_ACCOUNT_REDIRECT)) return 'account'
  return deepLink ? 'friends' : 'unknown'
}

/**
 * Register for iOS (APNs) and Android (FCM) push. No-op on web/PWA.
 */
export async function startPushNotifications(userId: string): Promise<void> {
  if (!isNativeApp() || !Capacitor.isNativePlatform()) return
  if (startedForUser === userId) return

  await stopPushNotifications()
  startedForUser = userId

  const platform: PlatformToken = Capacitor.getPlatform() === 'ios' ? 'ios' : 'android'

  let perm = await PushNotifications.checkPermissions()
  if (perm.receive === 'prompt') {
    perm = await PushNotifications.requestPermissions()
  }
  if (perm.receive !== 'granted') {
    startedForUser = null
    return
  }

  handles.push(
    await PushNotifications.addListener('registration', (ev) => {
      void registerTokenWithServer(ev.value, platform)
    }),
  )

  handles.push(
    await PushNotifications.addListener('registrationError', (err) => {
      console.warn('Push registration error', err)
    }),
  )

  handles.push(
    await PushNotifications.addListener('pushNotificationActionPerformed', (action) => {
      const data = action.notification.data as Record<string, unknown> | undefined
      track({ name: 'push_opened', props: { kind: pushKind(data) } })
      handleNotificationAction(action.notification.data as Record<string, unknown>)
    }),
  )

  handles.push(
    await PushNotifications.addListener('pushNotificationReceived', (n) => {
      if (Capacitor.getPlatform() === 'android') {
        handleNotificationAction(n.data as Record<string, unknown>)
      }
    }),
  )

  await PushNotifications.register()
}

export async function stopPushNotifications(): Promise<void> {
  const token = lastToken
  lastToken = null
  startedForUser = null
  for (const h of handles) {
    await h.remove()
  }
  handles = []
  if (token) {
    await removeTokenFromServer(token)
  }
}
