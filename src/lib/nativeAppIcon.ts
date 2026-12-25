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
 *
 * iOS notes (same plugin, AppIconPlugin.swift):
 * - `change` and `reset` always call `setAlternateIconName`, even for the icon
 *   already in use, and iOS 16.2 then shows "You have changed the icon" (#640).
 * - `getName()` is `{ value: 'AppIconNavy' }` for red. For white, Swift's nil goes
 *   out as JSON null: `{ value: null }`. If Capacitor couldn't turn a reply into
 *   JSON it would send `{}`, so a missing value counts as white too.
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

/**
 * Whether launch should switch the iOS icon, given the plugin's whole reply. Only
 * when it reports white (null or no value) or our red icon, and that isn't the
 * wanted one. No reply, or a name we don't know, leaves the icon alone.
 */
export function shouldChangeIosIconAtLaunch(variant: NativeIconVariant, reply: unknown): boolean {
  if (typeof reply !== 'object' || reply === null) return false
  const name = (reply as { value?: unknown }).value ?? null
  if (name !== null && name !== IOS_ALTERNATE_RED) return false
  return name !== (variant === 'red' ? IOS_ALTERNATE_RED : null)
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
 * App launch: change the icon only when the installed one differs from the stored
 * choice, and leave it alone if the query fails.
 * Returns whether a native change or reset was called.
 */
export async function syncNativeIconAtLaunch(
  platform: string,
  variant: NativeIconVariant,
  plugin: AppIconPluginLike,
): Promise<boolean> {
  if (platform !== 'ios' && platform !== 'android') return false
  let reply: { value: string | null } | undefined
  try {
    reply = await plugin.getName()
  } catch {
    return false
  }
  const differs =
    platform === 'ios'
      ? shouldChangeIosIconAtLaunch(variant, reply)
      : shouldChangeAndroidIconAtLaunch(variant, reply?.value)
  if (!differs) return false
  await applyNativeIcon(platform, variant, plugin)
  return true
}
