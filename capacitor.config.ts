/// <reference types="@capawesome/capacitor-tab-bar" />
import type { CapacitorConfig } from '@capacitor/cli'

const config: CapacitorConfig = {
  appId: 'com.northline.decanti',
  appName: 'Decanti',
  webDir: 'dist',
  ios: {
    // CSS env(safe-area-inset-*) handles insets; automatic double-applies and jumps on launch.
    contentInset: 'never',
    scheme: 'Decanti',
    // No backgroundColor: it can hold only one colour, and the web view's
    // follows light and dark mode (DecantiBridgeViewController.swift).
  },
  android: {
    // No http:// content inside the app (SECURITY_AUDIT.md #9).
    allowMixedContent: false,
  },
  server: {
    androidScheme: 'https',
    // No allowNavigation: sign-in opens in the system browser or Apple's sheet,
    // so no outside site ever needs to load in the app's WebView, where it
    // would reach the native bridge (RELEASE_EVALUATION.md #6).
  },
  plugins: {
    SplashScreen: {
      launchShowDuration: 1200,
      launchAutoHide: false,
      launchFadeOutDuration: 480,
      // No backgroundColor: it would paint one colour over the light and dark
      // launch screens (LaunchScreen.storyboard, Android's splash_background).
      showSpinner: false,
    },
    StatusBar: {
      // Follow the phone until the app sets the theme's style (src/lib/themes.ts).
      style: 'DEFAULT',
    },
    Keyboard: {
      resize: 'body',
      resizeOnFullScreen: true,
    },
    PushNotifications: {
      presentationOptions: ['badge', 'sound', 'alert'],
    },
    TabBar: {
      selectedColor: '#c41e3a',
    },
  },
}

export default config
