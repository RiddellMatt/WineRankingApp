import { Capacitor } from '@capacitor/core'
import { TabBar, type Tab } from '@capawesome/capacitor-tab-bar'
import { refreshBannerMargin } from './bannerAds'
import type { AppTheme } from './themes'

export type NativeTabId = 'cellar' | 'friends' | 'scan' | 'insights' | 'more'

/**
 * Selected tab tint per theme. Red: `--accent`. White: `--accent-hover`, the
 * deeper terracotta, because plain `--accent` falls to 4.2:1 on the bar's
 * selected pill and this keeps it above 4.5:1.
 */
const NATIVE_TAB_SELECTED: Record<AppTheme, string> = {
  classic: '#c41e3a',
  light: '#8f483d',
}

function currentTheme(): AppTheme {
  return document.documentElement.dataset.theme === 'light' ? 'light' : 'classic'
}

let visible = false
/** Counts hides, so a sync still on its way can't bring the bar back after one. */
let hides = 0
let listenerReady = false
let onSelectHandler: ((id: NativeTabId) => void) | null = null

export function isNativeIosTabBar(): boolean {
  return Capacitor.getPlatform() === 'ios'
}

export function setNativeTabBarSelectHandler(handler: ((id: NativeTabId) => void) | null): void {
  onSelectHandler = handler
}

function buildTabs(signedIn: boolean, pro: boolean): Tab[] {
  const tabs: Tab[] = [{ id: 'cellar', title: 'Cellar', systemImage: 'list.bullet' }]
  if (signedIn) {
    tabs.push({
      id: 'friends',
      title: 'Social',
      systemImage: 'bubble.left.and.bubble.right.fill',
    })
  }
  tabs.push(
    { id: 'scan', title: 'Add', systemImage: 'plus.circle.fill' },
    {
      id: 'insights',
      title: 'Stats',
      systemImage: pro ? 'chart.bar.fill' : 'lock.fill',
    },
    { id: 'more', title: 'More', systemImage: 'ellipsis' },
  )
  return tabs
}

function pickSelected(tabs: Tab[], selected: NativeTabId): string {
  return tabs.some((t) => t.id === selected) ? selected : 'cellar'
}

async function ensureListener(): Promise<void> {
  if (!isNativeIosTabBar() || listenerReady) return
  await TabBar.addListener('tabSelected', (event) => {
    onSelectHandler?.(event.id as NativeTabId)
  })
  listenerReady = true
}

export async function hideNativeTabBar(): Promise<void> {
  if (!isNativeIosTabBar()) return
  document.documentElement.classList.remove('native-ios-tab-bar')
  visible = false
  hides++
  try {
    await TabBar.hide()
  } catch {
    // Web / unimplemented.
  }
}

/** Show or refresh the system UITabBar (Liquid Glass on iOS 26+). Call after splash hide. */
export async function syncNativeTabBar(options: {
  signedIn: boolean
  pro: boolean
  selected: NativeTabId
}): Promise<void> {
  if (!isNativeIosTabBar()) return

  const hidesBefore = hides
  await ensureListener()
  if (hides !== hidesBefore) return
  document.documentElement.classList.add('native-ios-tab-bar')

  const tabs = buildTabs(options.signedIn, options.pro)
  const selectedTabId = pickSelected(tabs, options.selected)

  try {
    await TabBar.setColors({ selectedColor: NATIVE_TAB_SELECTED[currentTheme()] })
    await TabBar.setTabs({ tabs, selectedTabId })
    if (hides !== hidesBefore) return
    if (!visible) {
      await TabBar.show()
      // A hide sent meanwhile reached the phone after the show.
      if (hides !== hidesBefore) return
      visible = true
    }
    window.setTimeout(() => {
      void refreshBannerMargin(true)
    }, 500)
  } catch (err) {
    console.warn('Native tab bar unavailable', err)
    document.documentElement.classList.remove('native-ios-tab-bar')
  }
}

/** Keep native selection in sync when the web app changes tabs programmatically. */
export async function selectNativeTab(id: NativeTabId): Promise<void> {
  if (!isNativeIosTabBar() || !visible) return
  try {
    await TabBar.selectTabById({ id })
  } catch {
    // Ignore sync errors.
  }
}

/** Retint the selected tab when the theme changes. */
export async function setNativeTabBarTheme(theme: AppTheme): Promise<void> {
  if (!isNativeIosTabBar() || !visible) return
  try {
    await TabBar.setColors({ selectedColor: NATIVE_TAB_SELECTED[theme] })
  } catch {
    // Web / unimplemented.
  }
}
