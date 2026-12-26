import { Capacitor, type PluginListenerHandle } from '@capacitor/core'
import { PushNotifications } from '@capacitor/push-notifications'
import { cantReachAccount } from './accountAway'
import { getSupabase, hasSavedSession } from './supabase'
import { track } from './analytics'
import { isNativeApp } from './platform'
import { withTimeLimit } from './timeLimit'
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
/** Goes up with every start and stop, so that one still waiting for the phone can tell it is over. */
let turn = 0
/** How long signing out waits for the server to forget this phone (#646). */
const SIGN_OUT_WAIT_MS = 2000
/** A sign-out is waiting for that. */
let removing = false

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

async function removeTokenFromServer(token: string, signal: AbortSignal): Promise<void> {
  const { error } = await getSupabase().functions.invoke('register-push-token', {
    body: { token, remove: true },
    signal,
  })
  if (error) throw error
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

  const stopped = stopPushNotifications()
  const mine = ++turn
  const over = () => mine !== turn
  startedForUser = userId
  await stopped
  if (over()) return

  const platform: PlatformToken = Capacitor.getPlatform() === 'ios' ? 'ios' : 'android'

  let perm = await PushNotifications.checkPermissions()
  if (perm.receive === 'prompt' && !over()) {
    perm = await PushNotifications.requestPermissions()
  }
  if (over()) return
  if (perm.receive !== 'granted') {
    startedForUser = null
    return
  }

  const added = await Promise.all([
    PushNotifications.addListener('registration', (ev) => {
      // Signed out since: the token must not go back to the server.
      if (!over()) void registerTokenWithServer(ev.value, platform)
    }),
    PushNotifications.addListener('registrationError', (err) => {
      console.warn('Push registration error', err)
    }),
    PushNotifications.addListener('pushNotificationActionPerformed', (action) => {
      const data = action.notification.data as Record<string, unknown> | undefined
      track({ name: 'push_opened', props: { kind: pushKind(data) } })
      handleNotificationAction(action.notification.data as Record<string, unknown>)
    }),
    PushNotifications.addListener('pushNotificationReceived', (n) => {
      if (Capacitor.getPlatform() === 'android') {
        handleNotificationAction(n.data as Record<string, unknown>)
      }
    }),
  ])
  if (over()) {
    for (const h of added) await h.remove()
    return
  }
  handles = added

  await PushNotifications.register()
}

/** Stops listening. The phone itself stays registered: only `turnOffPushNotifications` ends that. */
export async function stopPushNotifications(): Promise<void> {
  turn++
  lastToken = null
  startedForUser = null
  const old = handles
  handles = []
  for (const h of old) await h.remove()
}

/**
 * Signs out with `signOut`, after telling the server to forget this phone while
 * the account's token still works (#646). It waits 2 seconds at most, not at all
 * without a connection, and never fails because of it: the phone is turned off
 * as well, once nobody is signed in (`turnOffPushNotifications`).
 */
export async function signOutOfPush(signOut: () => Promise<void>): Promise<void> {
  // A second tap during the wait: the first one signs out.
  if (removing) return
  const token = lastToken
  const userId = startedForUser
  // From here a token that arrives late is not registered again.
  turn++
  lastToken = null
  if (token && !cantReachAccount()) {
    removing = true
    try {
      await withTimeLimit(SIGN_OUT_WAIT_MS, (signal) => removeTokenFromServer(token, signal))
    } catch (err) {
      console.warn('Push token not removed on sign-out', err)
    } finally {
      removing = false
    }
  }
  try {
    await signOut()
  } catch (err) {
    // Still signed in: the phone keeps its notifications.
    if (userId && startedForUser === userId) {
      await stopPushNotifications()
      void startPushNotifications(userId)
    }
    throw err
  }
}

/**
 * Nobody is signed in: the phone itself stops taking pushes, connection or not
 * (#646). Called after a sign-out and at a launch that found no saved account,
 * which also covers a sign-out on an older build, and an Android phone that had
 * no connection the first time. Signing in registers again.
 */
export async function turnOffPushNotifications(): Promise<void> {
  if (!isNativeApp() || !Capacitor.isNativePlatform()) return
  try {
    // On Android the plugin closes the app if the build has no Firebase set-up, so only where a token once came.
    if (Capacitor.getPlatform() === 'android' && !localStorage.getItem(PUSH_INSTALL_KEY)) return
    const mine = turn
    // Looked at afresh: an account that is only slow to load must not lose its notifications.
    if ((await hasSavedSession()) || mine !== turn) return
    await PushNotifications.unregister()
  } catch (err) {
    console.warn('Push not turned off', err)
  }
}
