import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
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
import { initAnalytics } from './lib/analytics.ts'
import { AppErrorBoundary } from './components/AppErrorBoundary.tsx'
import { FeedbackHost } from './components/FeedbackHost.tsx'

migrateLegacyStorageKeys()
captureReferralFromLocation()
initTheme()
void initAppIcon()
void initNativeShell()
installKeyboardInset()
initAnalytics()

createRoot(document.getElementById('root')!).render(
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
