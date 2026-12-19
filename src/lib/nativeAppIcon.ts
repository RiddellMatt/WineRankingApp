/**
 * Native launcher-icon calls, kept free of browser and Vite globals so the
 * decision logic can be unit tested (scripts/app-icon.test.ts).
 *
 * Android notes (@capacitor-community/app-icon 7, AppIconBase.java):
 * - `change({ name, disable })` enables `.<name>`, then disables each alias in
 *   `disable` in order, then always disables `.MainActivity`. So `disable` must
 *   not contain `name`, or the new icon is switched off again straight away.
 * - `getName()` reads the launcher intent's component: `'white'` on a fresh
 *   install (the manifest's `.white` alias is enabled by default), `'navy'`
 *   after switching to red, and `null` for `.MainActivity` or a disabled one.
 * - Disabling a component the running activity belongs to makes Android finish
 *   the activity. On a fresh install `.MainActivity` is still enabled, so any
 *   `change` call closes the app once (issue #343). At launch we therefore only
 *   call `change` when the installed icon really differs from the stored choice.
 */

export type NativeIconVariant = 'white' | 'red'
export type AndroidIconName = 'white' | 'navy'

/** Must match iOS alternate app icon set name in Assets.xcassets (burgundy “red” theme). */
export const IOS_ALTERNATE_RED = 'AppIconNavy'

export interface AppIconPluginLike {
  change(options: { name: string; disable?: string[] }): Promise<void>
  reset(options: { disable?: string[] }): Promise<void>
  getName(): Promise<{ value: string | null }>
}

export function androidIconName(variant: NativeIconVariant): AndroidIconName {
  return variant === 'red' ? 'navy' : 'white'
}

export function androidChangeOptions(variant: NativeIconVariant): { name: AndroidIconName; disable: AndroidIconName[] } {
  return variant === 'red' ? { name: 'navy', disable: ['white'] } : { name: 'white', disable: ['navy'] }
}

/**
 * Whether launch should switch the Android launcher icon. Only when the plugin
 * reports one of our two aliases and it isn't the wanted one. Anything else
 * (null, undefined, an unknown name) leaves the icon alone: a missed sync only
 * means the icon waits for the next pick in Settings, while a needless change
 * closes the app.
 */
export function shouldChangeAndroidIconAtLaunch(variant: NativeIconVariant, current: unknown): boolean {
  if (current !== 'white' && current !== 'navy') return false
  return current !== androidIconName(variant)
}

/** The user picked an icon in Settings: always apply it. */
export async function applyNativeIcon(
  platform: string,
  variant: NativeIconVariant,
  plugin: AppIconPluginLike,
): Promise<void> {
  if (platform === 'ios') {
    if (variant === 'red') {
      await plugin.change({ name: IOS_ALTERNATE_RED })
    } else {
      await plugin.reset({})
    }
    return
  }
  if (platform === 'android') {
    await plugin.change(androidChangeOptions(variant))
  }
}

/**
 * App launch: iOS applies the stored icon as before; Android only changes it
 * when the installed icon differs, and skips if the query fails.
 * Returns whether a native change or reset was called.
 */
export async function syncNativeIconAtLaunch(
  platform: string,
  variant: NativeIconVariant,
  plugin: AppIconPluginLike,
): Promise<boolean> {
  if (platform === 'ios') {
    await applyNativeIcon(platform, variant, plugin)
    return true
  }
  if (platform !== 'android') return false
  let current: unknown
  try {
    current = (await plugin.getName())?.value
  } catch {
    return false
  }
  if (!shouldChangeAndroidIconAtLaunch(variant, current)) return false
  await plugin.change(androidChangeOptions(variant))
  return true
}
