import { App } from '@capacitor/app'
import { parseScreenshotLink, SCREENSHOT_EVENT, SCREENSHOT_MODE } from '../lib/screenshotMode'
import { getSupabase } from '../lib/supabase'
import { hideNativeSplashOnce, initLaunchEpoch, onLaunchComplete } from '../lib/nativeSplash'
import { isNativeApp, nativePlatform } from '../lib/platform'
import { loadStoredTheme, THEME_META } from '../lib/themes'
import { completeOAuthFromUrl, listenForOAuthBrowserDismiss } from '../lib/mobileOAuth'
import { emitMobileDeepLinkEvent, parseMobileDeepLink } from '../lib/mobileDeepLinks'
import { captureReferralFromUrl } from '../lib/referrals'
import { completePasswordResetFromUrl } from '../lib/passwordRecovery'
import { StatusBar, Style } from '@capacitor/status-bar'
import { applyDynamicType } from '../lib/dynamicType'
import { clearLeftoverCopies, findCopies, isFileAddress, receiveSharedFile } from '../lib/sharedFile'

async function handleDeepLink(url: string): Promise<void> {
  if (SCREENSHOT_MODE) {
    const screen = parseScreenshotLink(url)
    if (screen) {
      window.dispatchEvent(new CustomEvent(SCREENSHOT_EVENT, { detail: screen }))
      return
    }
  }
  captureReferralFromUrl(url)
  if (await completeOAuthFromUrl(url)) return
  if (await completePasswordResetFromUrl(url, true)) return
  const kind = parseMobileDeepLink(url)
  emitMobileDeepLinkEvent(kind, url)
}

/** Copies of shared files an earlier launch left behind (#940). */
async function clearOldCopies(): Promise<void> {
  const { id } = await App.getInfo()
  const found = await findCopies(id)
  // By then the file that opened the app, if one did, has come.
  onLaunchComplete(() => void clearLeftoverCopies(found))
}

async function refreshSession(): Promise<void> {
  try {
    const {
      data: { session },
    } = await getSupabase().auth.getSession()
    // Refresh only when the token is close to expiring. Rotating the refresh
    // token on every resume races the client's own auto-refresh.
    const expiresAtMs = (session?.expires_at ?? 0) * 1000
    if (session && expiresAtMs - Date.now() < 5 * 60 * 1000) {
      await getSupabase().auth.refreshSession()
    }
  } catch {
    // Non-fatal when returning to foreground.
  }
}

export async function initNativeShell(): Promise<void> {
  if (!isNativeApp()) return

  initLaunchEpoch()
  // Safety net if auth never resolves (App hides splash when loading finishes).
  // Set before anything below can throw or hang.
  window.setTimeout(() => {
    void hideNativeSplashOnce()
  }, 12000)

  document.documentElement.classList.add('native-app')
  document.body.classList.add('native-app')
  if (nativePlatform() === 'ios') {
    document.documentElement.classList.add('native-ios')
    document.body.classList.add('native-ios')
    applyDynamicType()
  }

  try {
    const theme = loadStoredTheme()
    const color = THEME_META[theme]
    await StatusBar.setStyle({ style: theme === 'light' ? Style.Light : Style.Dark })
    await StatusBar.setBackgroundColor({ color })
  } catch {
    // Status bar plugin is unavailable in some web previews.
  }

  const launch = await App.getLaunchUrl()
  // A shared file comes through `appUrlOpen`, which keeps it until someone listens. This address
  // stays the same until the app closes, so after a reload it would open the file again (#940).
  if (launch?.url && !isFileAddress(launch.url)) {
    await handleDeepLink(launch.url)
  }

  listenForOAuthBrowserDismiss()

  await App.addListener('appUrlOpen', ({ url }) => {
    if (isFileAddress(url)) void receiveSharedFile(url)
    else void handleDeepLink(url)
  })
  if (nativePlatform() === 'ios') void clearOldCopies().catch(() => {})

  await App.addListener('appStateChange', ({ isActive }) => {
    if (!isActive) return
    void refreshSession()
    // The phone's text size may have changed while the app was in the background.
    if (nativePlatform() === 'ios') applyDynamicType()
  })
}
