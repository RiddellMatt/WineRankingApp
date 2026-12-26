import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
// Fonts ship inside the app: no request to Google, and they work offline.
import '@fontsource-variable/inter/wght.css'
import '@fontsource-variable/plus-jakarta-sans/wght.css'
// Only the "Continue with Google" button uses this one.
import '@fontsource/google-sans/latin-500.css'
import './index.css'
import App from './App.tsx'
import { AppLaunchOverlay } from './components/AppLaunchOverlay.tsx'
import { AuthProvider } from './context/AuthContext.tsx'
import { migrateLegacyStorageKeys } from './lib/storageMigrate.ts'
import { captureReferralFromLocation } from './lib/referrals.ts'
import { initAppIcon } from './lib/appIcon.ts'
import { initTheme } from './lib/themes.ts'
import { installKeyboardInset } from './lib/keyboardInset.ts'
import { initNativeShell } from './mobile/initNativeShell.ts'
import { updateAdConsent } from './lib/adConsent.ts'
import { initAnalytics } from './lib/analytics.ts'
import { AppErrorBoundary } from './components/AppErrorBoundary.tsx'
import { FeedbackHost } from './components/FeedbackHost.tsx'
import { UpdateGate } from './components/UpdateGate.tsx'
import { startUpdateCheck } from './lib/minVersion.ts'

migrateLegacyStorageKeys()
captureReferralFromLocation()
initTheme()
void initAppIcon()
void initNativeShell()
installKeyboardInset()
initAnalytics()
// Everyone, every launch, whatever their plan; it shows nothing (#558).
void updateAdConsent()

const render = () => createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AppErrorBoundary>
      <AuthProvider>
        <App />
        <AppLaunchOverlay />
        <FeedbackHost />
      </AuthProvider>
    </AppErrorBoundary>
  </StrictMode>,
)
// Screenshot builds first put their sample cellar in place, unless this launch is
// a new person's (src/screenshot/startCellar.ts). Inline, so other builds leave it out.
if (import.meta.env.VITE_SCREENSHOT_MODE === '1') {
  void import('./screenshot/startCellar.ts').then((m) => m.prepareStart()).catch((err) => console.warn('screenshot start failed', err)).then(render)
} else render()

// Its own root, beside the app's: it still shows when an old build crashes, and
// everything else on the page can be held back behind it.
if (startUpdateCheck()) {
  const host = document.createElement('div')
  document.body.append(host)
  createRoot(host).render(<UpdateGate />)
}
