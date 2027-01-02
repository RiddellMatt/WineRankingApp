import { AI_SCAN_CONSENT_COPY } from './aiScanConsentCopy'
import { isRetryableScanError, scanErrorMessage } from './functionError'

/** A menu or shelf scan that didn't come back with wines, and what to offer next. */
export interface ScanFailure {
  /** What went wrong, in a few plain words. */
  title: string
  /** What to do about it. */
  detail: string
  /** Offer "Try another photo": a new photo could work. */
  anotherPhoto: boolean
  /** Offer "Try again" with the same photo: the photo was fine, the trip wasn't. */
  retrySame: boolean
  /** Say the attempt didn't use up a free scan. Only when that's certain. */
  scanKept: boolean
  /** The analytics reason. */
  reason: string
  /**
   * Offer "Use basic scan": the AI request failed for lack of a connection, or
   * was refused for want of Pro (#564, #775), and the on-device reader can read
   * the same photo without either.
   * Never run automatically (#334): the person chooses the lower-quality read.
   */
  basicFallback?: boolean
  /** Offer "Go Pro": the free AI scans are used up (#775). Read it through `failureOnPlan`. */
  offerPro?: boolean
  /** "Try again" leads, ahead of the basic scan: an AI scan of this photo is open again. Set by `failureOnPlan`. */
  retryLeads?: boolean
  /** One more line: where the free scans stand. Set by `failureOnPlan`. */
  note?: string
  /** What the card says and offers instead while the free AI scans are used up (#957). Read it through `failureOnPlan`. */
  whenOut?: Partial<ScanFailure>
}

export type ScanFailureMode = 'menu' | 'shelf'

/** Codes that are limits, not failed scans: another photo won't help. */
const LIMIT_CODES = new Set(['pro_required', 'quota_exceeded', 'auth_required', 'rate_limited'])

/**
 * Codes that make it certain the attempt doesn't count: the scan server sends
 * them after it has released the held scan (`reservation.release()` in
 * `scan-menu` and `scan-label`), or before it holds one.
 */
const KEPT_CODES = new Set([
  'upstream_error', 'scan_failed', 'server_error', 'bad_image', 'bad_request', 'no_data',
  'rate_limited', 'auth_required', 'not_configured',
])

/** A scan request that failed. `lost`: it was sent, and no answer of ours came back. */
export interface ScanRequestError {
  message: string
  code?: string
  lost?: boolean
}

/**
 * Whether it is certain that a failed request used no scan. Null is an error
 * before anything was sent. A lost one is known only once it is given back (#957).
 */
export function requestUsedNoScan(error: ScanRequestError | null): boolean {
  if (!error) return true
  // A connection error that wasn't lost: the app knew it couldn't connect, and sent nothing.
  if (error.code === 'network_error') return error.lost === false
  return error.code !== undefined && KEPT_CODES.has(error.code)
}

const CLOSER_SHOT = {
  menu: 'Try a closer, straighter shot of the wine list in good light.',
  shelf: 'Get a little closer so the labels fill more of the frame, in good light.',
} as const

/** On a card that can't offer another AI scan: why, or that one may still come back (#957). */
export const NONE_LEFT_NOTE = 'You have no free AI scans left.'
export const STILL_CHECKING_NOTE = "We're still checking your free scan."

/**
 * With no free AI scan left, "Try again" would be a basic scan, or the Pro sheet
 * (#1008). A menu offers the basic scan by its name. A shelf has none, and a new
 * photo of it needs Pro too.
 */
function outOfScans(mode: ScanFailureMode, detail: string): Partial<ScanFailure> {
  return {
    detail,
    note: NONE_LEFT_NOTE,
    anotherPhoto: false,
    retrySame: false,
    offerPro: true,
    basicFallback: mode === 'menu',
  }
}

/** The same when the photo is what failed: a menu can still be photographed again. */
function photoOutOfScans(mode: ScanFailureMode, detail: string): Partial<ScanFailure> {
  return mode === 'shelf' ? outOfScans(mode, detail) : { note: NONE_LEFT_NOTE }
}

/** The photo came back with no wines in it. The server doesn't count these. */
export function noWinesFailure(mode: ScanFailureMode, viaServer: boolean): ScanFailure {
  return {
    title: mode === 'shelf' ? "Couldn't read any labels" : "Couldn't spot any wines",
    detail: CLOSER_SHOT[mode],
    anotherPhoto: true,
    retrySame: false,
    scanKept: viaServer,
    reason: 'no_wines',
    ...(viaServer && { whenOut: photoOutOfScans(mode, CLOSER_SHOT[mode]) }),
  }
}

/**
 * The phone has no connection. `requestSent` is whether the scan request had
 * already left the phone: if it had, the server may have held and kept a scan
 * before the connection dropped, so the card can't promise it wasn't used.
 */
export function offlineFailure(mode: ScanFailureMode, hasPhoto: boolean, requestSent: boolean): ScanFailure {
  // A menu can be read on this phone instead; a whole shelf can't.
  const basicFallback = mode === 'menu' && hasPhoto
  return {
    title: "You're offline",
    detail: basicFallback
      ? "AI menu scans need a connection. Try again once you're connected, or use a basic scan on this phone."
      : `${mode === 'shelf' ? 'Shelf' : 'Menu'} scans need a connection. Try again once you're connected.`,
    anotherPhoto: true,
    retrySame: hasPhoto,
    scanKept: !requestSent,
    reason: 'offline',
    basicFallback,
    whenOut: outOfScans(mode, NEEDS_CONNECTION[mode]),
  }
}

/** With no connection and no free AI scan left. */
const NEEDS_CONNECTION = {
  menu: 'AI menu scans need a connection. A basic scan reads the menu on this phone instead.',
  shelf: 'Shelf scans need a connection.',
} as const

/** Our server failed, or something on the way to it did: not the photo's fault (#1011). */
function serverFailure(mode: ScanFailureMode, error: ScanRequestError): ScanFailure {
  return {
    title: "The scan didn't go through",
    detail: scanErrorMessage(error.message, error.code),
    // The AI gave no answer the server could use: the same photo may keep failing, as a very long list can.
    anotherPhoto: error.code === 'scan_failed' || error.code === 'upstream_error',
    retrySame: isRetryableScanError(error.code),
    scanKept: requestUsedNoScan(error),
    reason: error.code ?? 'error',
    whenOut: outOfScans(mode, 'Something went wrong on our side.'),
  }
}

/** The server looked at the file and refused it. */
function badImageFailure(mode: ScanFailureMode, detail: string): ScanFailure {
  return {
    title: "That photo can't be scanned",
    detail,
    anotherPhoto: true,
    retrySame: false,
    scanKept: true,
    reason: 'bad_image',
    whenOut: photoOutOfScans(mode, detail),
  }
}

/** The phone couldn't get the photo ready, so nothing was sent. */
function notSentFailure(mode: ScanFailureMode): ScanFailure {
  const failure = deviceFailure()
  return { ...failure, reason: 'error', whenOut: photoOutOfScans(mode, failure.detail) }
}

/** The server has no scan to offer a shelf. The phone can't read one either. */
export function shelfUnavailableFailure(): ScanFailure {
  return {
    ...limitFailure("Shelf scan isn't available", "Something went wrong on our side. Try again later, or scan one bottle's label instead.", 'not_configured'),
    scanKept: true,
  }
}

/**
 * A scan request that failed. `online` is the phone's view of the connection
 * when it failed; offline wins over whatever the error says. `pro` is whether
 * the app shows this person as Pro.
 */
export function scanRequestFailure(
  mode: ScanFailureMode,
  error: ScanRequestError | null,
  online: boolean,
  pro = false,
): ScanFailure {
  if (!online) return offlineFailure(mode, true, !requestUsedNoScan(error))
  const code = error?.code
  // The app shows Pro but the server refused for want of it: it has missed the
  // purchase (#564). Offering Pro would be wrong. Matt's wording, 2026-12-27 (#603).
  if (code === 'pro_required' && pro) {
    return {
      title: "Pro isn't linked yet",
      detail: 'AI scans start once your account has it. Tap Try again, or see More > Subscription.',
      anotherPhoto: false,
      retrySame: true,
      scanKept: false,
      reason: 'pro_required',
      basicFallback: mode === 'menu',
      // Not Pro after all.
      whenOut: { ...outOfScans(mode, limitDetail(mode, code, '')), title: limitTitle(code), note: undefined },
    }
  }
  if (code && LIMIT_CODES.has(code)) {
    return {
      title: limitTitle(code),
      detail: limitDetail(mode, code, error.message),
      anotherPhoto: false,
      retrySame: false,
      scanKept: requestUsedNoScan(error),
      reason: code,
      ...(code === 'pro_required' && { basicFallback: mode === 'menu', offerPro: true }),
    }
  }
  if (code === 'network_error') {
    return {
      title: "Couldn't connect",
      detail:
        mode === 'menu'
          ? 'Check your connection, then try again, or use a basic scan on this phone.'
          : 'Check your connection, then try again.',
      anotherPhoto: true,
      retrySame: true,
      scanKept: requestUsedNoScan(error),
      reason: code,
      basicFallback: mode === 'menu',
      whenOut: outOfScans(mode, NEEDS_CONNECTION[mode]),
    }
  }
  if (!error) return notSentFailure(mode)
  if (code === 'bad_image') return badImageFailure(mode, error.message || 'Pick a clear photo of the wine list and try again.')
  return serverFailure(mode, error)
}

function limitDetail(mode: ScanFailureMode, code: string, serverMessage: string): string {
  // The server's sign-in messages ("Invalid session.") aren't written for people.
  if (code === 'auth_required') {
    return mode === 'shelf' ? 'Sign in to scan a shelf.' : 'Sign in to use AI menu scan.'
  }
  if (serverMessage.trim()) return serverMessage
  if (code === 'pro_required') return 'Decanti Pro includes more AI menu and shelf scans.'
  if (code === 'quota_exceeded') return 'Your AI scans reset at the start of next month.'
  return 'Try again later.'
}

function limitTitle(code: string): string {
  switch (code) {
    case 'pro_required':
      return 'No free AI scans left'
    case 'quota_exceeded':
      return 'No AI scans left this month'
    case 'auth_required':
      return 'Sign in to scan'
    default:
      return 'Scans are paused for now'
  }
}

/** A limit or unavailable feature: the card says so, with no photo buttons. */
export function limitFailure(title: string, detail: string, reason: string): ScanFailure {
  return { title, detail, anotherPhoto: false, retrySame: false, scanKept: false, reason }
}

/** A shelf photo when this phone already counts no free scans left: only AI scan can read a shelf. */
export function shelfNeedsProFailure(): ScanFailure {
  return { ...limitFailure('No free AI scans left', 'Pro includes shelf scans.', 'pro_required'), offerPro: true }
}

/** A card that said none are left, once one is again: given back, or a guest saved the account. */
const SCANS_AGAIN = {
  title: 'Ready to scan again',
  detail: 'Your photo is still here. Tap Try again to scan it with AI.',
}

/**
 * The failure as the card offers it right now: someone who has gone Pro since,
 * or has free scans again (one given back, or a guest who saved the account), is
 * offered the same photo again instead of Pro. An app failure is the other way
 * round: it offers the same photo again, unless no free scan is left to read it
 * with. `freeLeft` is null while the count isn't known. `pending`: a scan that
 * couldn't be shown may still be given back.
 */
export function failureOnPlan(failure: ScanFailure, pro: boolean, freeLeft: number | null, pending = false): ScanFailure {
  if (!pro && freeLeft === 0) {
    if (!failure.whenOut && !(failure.offerPro && pending)) return failure
    return { ...failure, ...failure.whenOut, ...(pending && { note: STILL_CHECKING_NOTE }) }
  }
  if (!failure.offerPro || (!pro && freeLeft === null)) return failure
  return { ...failure, ...(!pro && SCANS_AGAIN), offerPro: false, retrySame: true, retryLeads: true }
}

/** The reason on the card below; the card then offers to turn AI scan on. */
export const AI_SCAN_OFF = 'ai_scan_off'

/** A shelf photo while AI scan is off (#616): only AI scan can read a shelf, so nothing was sent. */
export function aiScanOffFailure(): ScanFailure {
  return limitFailure(AI_SCAN_CONSENT_COPY.shelfOffTitle, AI_SCAN_CONSENT_COPY.shelfOffDetail, AI_SCAN_OFF)
}

/**
 * The server read the photo, then the app failed on its answer (#936): not the
 * photo's fault, and not the connection's. `scanKept`: the scan was given back (#957).
 */
export function appFailure(mode: ScanFailureMode, scanKept = false): ScanFailure {
  return {
    title: "Couldn't show your wines",
    detail: 'Your photo was fine. Something went wrong in the app. Try again in a moment.',
    anotherPhoto: false,
    retrySame: true,
    scanKept,
    reason: 'app_error',
    whenOut: outOfScans(mode, 'Your photo was fine. Something went wrong in the app.'),
  }
}

/** A label card says what a menu's does, with no "Go Pro" of its own. */
function forLabel(failure: ScanFailure): ScanFailure {
  return { ...failure, ...(failure.whenOut && { whenOut: { ...failure.whenOut, offerPro: false } }) }
}

/** The same for a label scan. */
export function labelAppFailure(scanKept = false): ScanFailure {
  return { ...forLabel(appFailure('menu', scanKept)), title: "Couldn't fill in the details" }
}

/**
 * A label scan the server answered with an error, or a gateway did, or that
 * never left the phone (null). The connection, a sign-in and used-up scans are
 * handled in WineForm.
 */
export function labelRequestFailure(error: ScanRequestError | null): ScanFailure {
  if (error?.code === 'no_data') {
    return {
      title: "Couldn't read that label",
      detail: 'Try a straighter, closer photo in good light.',
      anotherPhoto: true,
      retrySame: false,
      scanKept: true,
      reason: 'no_data',
      whenOut: { note: NONE_LEFT_NOTE },
    }
  }
  return forLabel(scanRequestFailure('menu', error, true))
}

const LABEL_BASIC = 'A basic scan reads the label on this phone instead.'

/** "Try again" on a label card, when it turns out that no free AI scan is left: never a basic scan unasked (#957). */
export function labelNoneLeftFailure(): ScanFailure {
  return {
    ...SCANS_AGAIN,
    anotherPhoto: false,
    retrySame: true,
    retryLeads: true,
    scanKept: false,
    reason: 'pro_required',
    basicFallback: true,
    whenOut: { title: 'No free AI scans left', detail: LABEL_BASIC, retrySame: false },
  }
}

/** The on-device reader itself failed (not a connection problem). */
export function deviceFailure(): ScanFailure {
  return {
    title: "Couldn't read that photo",
    detail: 'Something went wrong on this phone. It may not be the photo, so you can pick the same one again.',
    anotherPhoto: true,
    retrySame: false,
    scanKept: true,
    reason: 'device_error',
  }
}

/**
 * A label scan whose AI request couldn't reach the server: the phone is
 * offline (`online` false) or the request failed on the network. Offers the
 * same photo again and a basic scan on this phone. Other label failures are
 * `labelRequestFailure`. `scanKept`: no scan was used (#957).
 */
export function labelNetworkFailure(online: boolean, scanKept = false): ScanFailure {
  return {
    title: online ? "Couldn't connect" : "You're offline",
    detail: `AI label scans need a connection. ${LABEL_BASIC}`,
    anotherPhoto: false,
    retrySame: true,
    scanKept,
    reason: online ? 'network_error' : 'offline',
    basicFallback: true,
    whenOut: { retrySame: false, note: NONE_LEFT_NOTE },
  }
}

/**
 * True when a failed label scan is about the connection, not the photo, a
 * limit or the server: the phone is offline, or the request never reached the
 * server. Offline wins over whatever the error says, as for menu scans.
 */
export function isLabelNetworkError(code: string | undefined, online: boolean): boolean {
  return !online || code === 'network_error'
}

/**
 * MATT TO CONFIRM (#334): does a basic scan started from "Use basic scan" use
 * up one of a signed-in person's free AI scans?
 *
 * false (built this way): no. A basic scan runs on the phone, is free for
 * everyone (guests included), and never reaches the server, so the free count
 * stays as it is. A failed AI request that fell back isn't counted by the app
 * either (see `freeScansAfter`).
 *
 * true: the free count shown on this phone drops by one after a fallback scan.
 * The server keeps the real count and knows nothing about on-device scans, so
 * flipping this also needs the server to record them, or the next refresh puts
 * the scan back.
 */
export const BASIC_FALLBACK_USES_FREE_SCAN: boolean = false

/**
 * The free-scan count to show after a basic fallback scan finished, or null to
 * leave it as it is. Follows `BASIC_FALLBACK_USES_FREE_SCAN`.
 */
export function freeScansAfterBasicFallback(left: number, pro: boolean): number | null {
  if (!BASIC_FALLBACK_USES_FREE_SCAN || pro) return null
  return Math.max(0, left - 1)
}

/**
 * What happened to an AI scan request, as far as the free-scan count goes:
 * the server answered with wines (or none), or the request failed.
 */
export type AiScanOutcome =
  | { kind: 'answered'; remaining: number }
  | { kind: 'failed'; code?: string }

/**
 * The free-scan count to show after an AI scan, or null to leave it as it is.
 * Only the server's own answer changes it: its `remaining` (which already
 * leaves out a scan that found no wines) or a pro_required refusal. A failed
 * request never lowers it. Pro accounts don't use the free count.
 */
export function freeScansAfter(outcome: AiScanOutcome, pro: boolean): number | null {
  if (pro) return null
  if (outcome.kind === 'answered') return outcome.remaining
  if (outcome.code === 'pro_required') return 0
  return null
}

/** The basic read on this phone (after a network failure) found nothing or threw: a new photo is the next step. */
export function basicReadFailure(detail: string): ScanFailure {
  return {
    title: "Couldn't read that label",
    detail,
    anotherPhoto: true,
    retrySame: false,
    scanKept: false,
    reason: 'basic_read_failed',
  }
}
