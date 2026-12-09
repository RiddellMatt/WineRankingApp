import { isNativeApp } from './platform'

/**
 * Light vibration feedback on key moments. A no-op on the web, and a failed
 * call never surfaces: haptics are a nicety, never a reason to break a flow.
 */
type HapticsModule = typeof import('@capacitor/haptics')

let modulePromise: Promise<HapticsModule | null> | null = null

function load(): Promise<HapticsModule | null> {
  if (!isNativeApp()) return Promise.resolve(null)
  modulePromise ??= import('@capacitor/haptics').catch(() => null)
  return modulePromise
}

function run(fn: (m: HapticsModule) => Promise<void>): void {
  void load()
    .then((m) => (m ? fn(m) : undefined))
    .catch(() => {})
}

/** A wine was saved. */
export function hapticTap(): void {
  run((m) => m.Haptics.impact({ style: m.ImpactStyle.Light }))
}

/** A celebratory moment: a new bottle's rank reveal, a new top wine. */
export function hapticSuccess(): void {
  run((m) => m.Haptics.notification({ type: m.NotificationType.Success }))
}

/** The score slider crossed a whole number. */
export function hapticTick(): void {
  run((m) => m.Haptics.selectionChanged())
}
