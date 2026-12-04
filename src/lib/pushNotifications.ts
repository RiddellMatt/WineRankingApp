import { Capacitor, type PluginListenerHandle } from '@capacitor/core'
import { PushNotifications } from '@capacitor/push-notifications'
import { getSupabase } from './supabase'
import { isNativeApp } from './platform'
import { parseFriendsDeepLink } from './mobileDeepLinks'

type PlatformToken = 'ios' | 'android'

let startedForUser: string | null = null
let lastToken: string | null = null
let handles: PluginListenerHandle[] = []

async function registerTokenWithServer(token: string, platform: PlatformToken): Promise<void> {
  lastToken = token
  const { error } = await getSupabase().functions.invoke('register-push-token', {
    body: { token, platform },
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
  const tab = parseFriendsDeepLink(deepLink)
  if (tab) emitPushNavigation(tab)
}

async function attachPushListeners(userId: string): Promise<boolean> {
  if (!isNativeApp() || !Capacitor.isNativePlatform()) return false
  if (startedForUser === userId) return true

  await stopPushNotifications()
  startedForUser = userId

  const platform: PlatformToken = Capacitor.getPlatform() === 'ios' ? 'ios' : 'android'
  const perm = await PushNotifications.checkPermissions()
  if (perm.receive !== 'granted') {
    startedForUser = null
    return false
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
  return true
}

/**
 * Keep an already-granted registration alive. Signing in does not ask.
 * No-op on web and on the home-screen app.
 */
export async function resumeGrantedPushNotifications(userId: string): Promise<void> {
  await attachPushListeners(userId)
}

/**
 * The system dialog, only after Decanti has explained a real subject.
 * No-op on web. Does not use provisional authorization.
 */
export async function requestPushPermissionAfterExplanation(userId: string): Promise<void> {
  if (!isNativeApp() || !Capacitor.isNativePlatform()) return
  const current = await PushNotifications.checkPermissions()
  if (current.receive === 'prompt') {
    await PushNotifications.requestPermissions()
  }
  await attachPushListeners(userId)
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
