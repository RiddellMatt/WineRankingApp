import { Capacitor, registerPlugin } from '@capacitor/core'
import { STORAGE_PREFIX } from '../brand'
import { isNativeApp } from './platform'

/** The theme on screen. */
export type AppTheme = 'classic' | 'light'
/** What the person chose: a theme, or 'system' to follow the phone's light/dark setting. */
export type ThemePreference = AppTheme | 'system'

export const THEME_STORAGE_KEY = `${STORAGE_PREFIX}.theme`
export const THEME_CHANGE_EVENT = 'decanti:theme-change'

const brandBase = `${import.meta.env.BASE_URL}brand`

export const THEME_OPTIONS: {
  id: AppTheme
  label: string
  description: string
  swatches: [string, string, string]
  previewSrc: string
  logoSrc?: string
  /** Header lockup cropped to the wordmark, without the square canvas padding. */
  wordmarkSrc?: string
}[] = [
  {
    id: 'classic',
    label: 'Red',
    description: 'Deep burgundy with gold accents',
    swatches: ['#12080c', '#c41e3a', '#e8b04b'],
    previewSrc: `${brandBase}/logo-red.png`,
    logoSrc: `${brandBase}/logo-red.png`,
    wordmarkSrc: `${brandBase}/wordmark-red.png`,
  },
  {
    id: 'light',
    label: 'White',
    description: 'White canvas with terracotta',
    swatches: ['#ffffff', '#a35447', '#231f20'],
    previewSrc: `${brandBase}/logo-light.png`,
    logoSrc: `${brandBase}/logo-light.png`,
    wordmarkSrc: `${brandBase}/wordmark-light.png`,
  },
]

export const THEME_META: Record<AppTheme, string> = {
  classic: '#12080c',
  light: '#ffffff',
}

export function isAppTheme(value: string | null | undefined): value is AppTheme {
  return value === 'classic' || value === 'light'
}

export function isThemePreference(value: string | null | undefined): value is ThemePreference {
  return value === 'system' || isAppTheme(value)
}

const DARK_QUERY = '(prefers-color-scheme: dark)'

function systemTheme(): AppTheme {
  try {
    return window.matchMedia(DARK_QUERY).matches ? 'classic' : 'light'
  } catch {
    return 'classic'
  }
}

/** The saved choice. New installs follow the system. */
export function loadThemePreference(): ThemePreference {
  try {
    const stored = localStorage.getItem(THEME_STORAGE_KEY)
    if (stored === 'navy') return 'classic'
    if (isThemePreference(stored)) return stored
  } catch {
    // ignore
  }
  return 'system'
}

export function resolveTheme(preference: ThemePreference): AppTheme {
  return preference === 'system' ? systemTheme() : preference
}

/** The theme to show now, with 'system' resolved. */
export function loadStoredTheme(): AppTheme {
  return resolveTheme(loadThemePreference())
}

/** Paint the theme in the document without writing storage or native chrome. */
export function previewTheme(preference: ThemePreference): void {
  const theme = resolveTheme(preference)
  document.documentElement.dataset.theme = theme

  const meta = document.querySelector('meta[name="theme-color"]')
  meta?.setAttribute('content', THEME_META[theme])

  window.dispatchEvent(new CustomEvent(THEME_CHANGE_EVENT, { detail: theme }))
}

/** Preview the theme and keep the choice across launches. */
export function applyTheme(preference: ThemePreference): void {
  previewTheme(preference)

  try {
    localStorage.setItem(THEME_STORAGE_KEY, preference)
  } catch {
    // ignore
  }

  if (isNativeApp()) {
    void updateNativeChrome(resolveTheme(preference), preference)
  }
}

interface DecantiAppearancePlugin {
  /** `background`: the theme's page colour, shown behind the page and the tab bar. */
  setStyle(options: { style: 'light' | 'dark' | 'system'; background: string }): Promise<void>
}

/** App-local plugin in ios/App/App/DecantiBridgeViewController.swift. */
const APPEARANCE_PLUGIN = 'DecantiAppearance'
const NativeAppearance = registerPlugin<DecantiAppearancePlugin>(APPEARANCE_PLUGIN)

async function updateNativeChrome(theme: AppTheme, preference: ThemePreference): Promise<void> {
  try {
    const { StatusBar, Style } = await import('@capacitor/status-bar')
    const color = THEME_META[theme]
    await StatusBar.setStyle({ style: theme === 'light' ? Style.Light : Style.Dark })
    await StatusBar.setBackgroundColor({ color })
  } catch {
    // unavailable in web preview
  }
  // The native tab bar, alerts and keyboard follow iOS light or dark mode, not
  // the web theme. Pin them to an explicit choice. Automatic stays unpinned:
  // pinning also changes prefers-color-scheme in the web view, so it could no
  // longer follow the phone.
  if (Capacitor.isPluginAvailable(APPEARANCE_PLUGIN)) {
    try {
      await NativeAppearance.setStyle({
        style: preference === 'system' ? 'system' : theme === 'light' ? 'light' : 'dark',
        background: THEME_META[theme],
      })
    } catch {
      // older build without the plugin
    }
  }
  try {
    const { setNativeTabBarTheme } = await import('./nativeTabBar')
    await setNativeTabBarTheme(theme)
  } catch {
    // tab bar not shown
  }
}

let watchingSystem = false

/** Repaint when the phone switches light/dark, while the saved choice is 'system'. */
function watchSystemTheme(): void {
  if (watchingSystem) return
  try {
    const query = window.matchMedia(DARK_QUERY)
    query.addEventListener('change', () => {
      if (loadThemePreference() !== 'system') return
      previewTheme('system')
      if (isNativeApp()) void updateNativeChrome(systemTheme(), 'system')
    })
    watchingSystem = true
  } catch {
    // matchMedia unavailable
  }
}

export function initTheme(): AppTheme {
  const preference = loadThemePreference()
  previewTheme(preference)
  if (isNativeApp()) void updateNativeChrome(resolveTheme(preference), preference)
  watchSystemTheme()
  return resolveTheme(preference)
}
