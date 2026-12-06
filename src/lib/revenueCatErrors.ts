/** Shorter, actionable copy for common RevenueCat setup mistakes (App Store and Google Play). */
export function friendlyRevenueCatError(error: unknown): string {
  const raw = String((error as Error)?.message ?? error ?? 'Purchase failed.')
  const lower = raw.toLowerCase()

  if (
    lower.includes('no app store products') ||
    lower.includes('offerings-empty') ||
    lower.includes('why-are-offerings-empty')
  ) {
    return (
      'RevenueCat offerings are not loading store products. Check: (1) Product catalog → the yearly and monthly ' +
      'products exist for this store, not Test Store only. (2) Offerings → default is Current and has both a Yearly and a ' +
      'Monthly package. (3) iOS: the app has a valid In-App Purchase key and Codemagic uses the appl_… key. ' +
      'Android: RevenueCat has the Play service account credentials and Codemagic uses the goog_… key. ' +
      '(4) The subscriptions are approved in App Store Connect, or active in Google Play Console, and the build was installed from TestFlight or a Play testing track.'
    )
  }

  if (lower.includes('no subscription offering') || lower.includes('offering is available')) {
    return (
      'No current RevenueCat offering. Mark your default offering as Current and attach the yearly and monthly store products.'
    )
  }

  if (lower.includes('no subscription package') || lower.includes('check revenuecat offerings')) {
    return 'The current offering is missing a yearly or monthly package. Add both in RevenueCat → Offerings → default.'
  }

  if (lower.includes('not configured on this build')) {
    return 'In-app purchases are not in this build. Install the latest build after Codemagic has VITE_REVENUECAT_IOS_API_KEY (iOS) or VITE_REVENUECAT_ANDROID_API_KEY (Android) set.'
  }

  if (lower.includes('pro is not active') || lower.includes('restore purchases')) {
    return (
      'Purchase finished but Pro did not unlock. In RevenueCat, confirm entitlement id matches the app (pro or set ' +
      'VITE_REVENUECAT_ENTITLEMENT_ID) and the product grants that entitlement.'
    )
  }

  if (raw.length > 280) {
    const firstLine = raw.split('\n')[0]?.trim()
    return firstLine && firstLine.length < 280 ? firstLine : 'Subscription failed. Check RevenueCat offerings and the store product setup.'
  }

  return raw
}
