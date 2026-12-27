import { useEffect } from 'react'
import { startPushNotifications, stopPushNotifications, turnOffPushNotifications } from './pushNotifications'

interface Options {
  /** The account whose pushes this phone gets, or null. */
  userId: string | null
  /** The account can be used now. */
  online: boolean
  /** Loading ended and there is no account: signed out, or none was saved on the phone. */
  signedOut: boolean
}

/** Push follows the account: on while one is open, off on the phone once nobody is signed in (#646). */
export function usePushNotifications({ userId, online, signedOut }: Options): void {
  useEffect(() => {
    // Already on for this account, it stays on while the account is away.
    if (!userId || !online) return
    const start = () => void startPushNotifications(userId)
    start()
    // A registration the server didn't save is tried again when the connection or the app comes back.
    const onVisible = () => {
      if (document.visibilityState === 'visible') start()
    }
    window.addEventListener('online', start)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      window.removeEventListener('online', start)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [userId, online])
  useEffect(() => () => void stopPushNotifications(), [userId])
  useEffect(() => {
    if (signedOut) void turnOffPushNotifications()
  }, [signedOut])
}
