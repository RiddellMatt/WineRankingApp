import { AI_SCAN_CONSENT_COPY } from '../lib/aiScanConsentCopy'
import { AI_SCAN_OFF, type ScanFailure } from '../lib/scanFailure'
import { IconCamera } from './icons/UiIcons'

import type { Ref } from 'react'

interface Props {
  ref?: Ref<HTMLDivElement>
  failure: ScanFailure
  /** Show "didn't use up a free scan" (free accounts only). */
  showScanKept: boolean
  onAnotherPhoto: () => void
  onRetrySame?: () => void
  /** Read the same photo on this phone instead (offline, network, app and refused-for-want-of-Pro failures only). */
  onBasicScan?: () => void
  /** The free AI scans are used up: opens the Pro sheet (#775). */
  onGoPro?: () => void
  /** AI scan is off and only it can read this: opens the consent sheet (#616). */
  onTurnOnAi?: () => void
  /** Keep "Try another photo" next to the basic scan (the label form, where another photo can still help). */
  anotherPhotoWithBasic?: boolean
}

/** A failed menu, shelf or label scan: what went wrong, and the next step. */
export function ScanFailedCard({ ref, failure, showScanKept, onAnotherPhoto, onRetrySame, onBasicScan, onGoPro, onTurnOnAi, anotherPhotoWithBasic }: Props) {
  const retry = failure.retrySame && onRetrySame
  // With no connection, no free scans left or Pro not linked yet, the basic scan is the step that works now, so it
  // leads. Once an AI scan is open again, "Try again" does.
  const retryLeads = retry && failure.retryLeads
  const basic = failure.basicFallback && onBasicScan
  const goPro = failure.offerPro && onGoPro
  const turnOn = failure.reason === AI_SCAN_OFF && onTurnOnAi
  const showAnother = basic ? anotherPhotoWithBasic : failure.anotherPhoto
  const retryButton = retry && (
    <button type="button" className={`btn ghost small${retryLeads ? ' scan-failed-main' : ''}`} onClick={onRetrySame}>
      Try again
    </button>
  )
  return (
    <div
      ref={ref}
      className={`scan-failed-card${failure.reason === 'offline' ? ' offline' : ''}`} role="alert">
      <p className="scan-failed-title">{failure.title}</p>
      <p className="scan-failed-detail">{failure.detail}</p>
      {failure.note && <p className="scan-failed-kept">{failure.note}</p>}
      {showScanKept && failure.scanKept && (
        <p className="scan-failed-kept">This didn't use up a free scan.</p>
      )}
      {(showAnother || retry || basic || goPro || turnOn) && (
        <div className="scan-failed-actions">
          {turnOn && (
            <button type="button" className="btn ghost small scan-failed-main" onClick={onTurnOnAi}>
              {AI_SCAN_CONSENT_COPY.shelfOffButton}
            </button>
          )}
          {retryLeads && retryButton}
          {basic && (
            <button type="button" className={`btn ghost small${retryLeads ? '' : ' scan-failed-main'}`} onClick={onBasicScan}>
              Use basic scan
            </button>
          )}
          {goPro && (
            <button type="button" className={`btn ghost small${basic ? '' : ' scan-failed-main'}`} onClick={onGoPro}>
              Go Pro
            </button>
          )}
          {/* On the menu, without a connection another photo fails the same way, so it steps aside. */}
          {showAnother && (
            <button type="button" className="btn ghost small scan-failed-main" onClick={onAnotherPhoto}>
              <IconCamera size={16} /> Try another photo
            </button>
          )}
          {!retryLeads && retryButton}
        </div>
      )}
    </div>
  )
}
