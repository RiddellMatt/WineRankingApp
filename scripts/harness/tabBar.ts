/**
 * A stand-in for src/lib/nativeTabBar.ts, only in a harness build asked for with
 * `openApp({ tabBar: 'ios', nativeTabs: true })`. The app then treats the bar as
 * the phone's own: it highlights the tapped tab by itself, before the app hears
 * of the tap, and only `selectNativeTab` moves the highlight back (#657).
 * `drawTabBar` in index.mjs draws `window.harnessNativeTabs`.
 */
export type NativeTabId = 'cellar' | 'friends' | 'scan' | 'insights' | 'more'

interface Bar {
  tabs: { id: NativeTabId; label: string }[]
  selected: NativeTabId
  shown: boolean
  /** The person taps a tab. */
  tap: (id: NativeTabId) => void
  redraw?: () => void
}

let onSelect: ((id: NativeTabId) => void) | null = null
const bar: Bar = {
  tabs: [],
  selected: 'cellar',
  shown: false,
  tap: (id) => {
    bar.selected = id
    bar.redraw?.()
    onSelect?.(id)
  },
}
;(globalThis as { harnessNativeTabs?: Bar }).harnessNativeTabs = bar

export const isNativeIosTabBar = () => true
export const setNativeTabBarSelectHandler = (handler: typeof onSelect) => {
  onSelect = handler
}
export const syncNativeTabBar = async ({ signedIn, selected }: { signedIn: boolean; pro: boolean; selected: NativeTabId }) => {
  bar.tabs = [
    { id: 'cellar', label: 'Cellar' },
    ...(signedIn ? [{ id: 'friends' as const, label: 'Social' }] : []),
    { id: 'scan', label: 'Add' },
    { id: 'insights', label: 'Stats' },
    { id: 'more', label: 'More' },
  ]
  bar.selected = selected
  bar.shown = true
  bar.redraw?.()
}
export const hideNativeTabBar = async () => {
  bar.shown = false
  bar.redraw?.()
}
export const selectNativeTab = async (id: NativeTabId) => {
  bar.selected = id
  bar.redraw?.()
}
export const setNativeTabBarTheme = async () => {}
