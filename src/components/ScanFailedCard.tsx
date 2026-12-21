import type { ScanFailure } from '../lib/scanFailure'
import { IconCamera } from './icons/UiIcons'

import type { Ref } from 'react'

interface Props {
  ref?: Ref<HTMLDivElement>
  failure: ScanFailure
  /** Show "didn't use up a free scan" (free accounts only). */
  showScanKept: boolean
  onAnotherPhoto: () => void
  onRetrySame?: () => void
  /** Read the same photo on this phone instead (offline or network failures only). */
  onBasicScan?: () => void
}

/** A failed menu, shelf or label scan: what went wrong, and the next step. */
export function ScanFailedCard({ ref, failure, showScanKept, onAnotherPhoto, onRetrySame, onBasicScan }: Props) {
  const retry = failure.retrySame && onRetrySame
  // With no connection, the basic scan is the step that works now, so it leads.
  const basic = failure.basicFallback && onBasicScan
  return (
    <div ref={ref} className="scan-failed-card" role="alert">
      <p className="scan-failed-title">{failure.title}</p>
      <p className="scan-failed-detail">{failure.detail}</p>
      {showScanKept && failure.scanKept && (
        <p className="scan-failed-kept">This didn't use up a free scan.</p>
      )}
      {(failure.anotherPhoto || retry || basic) && (
        <div className="scan-failed-actions">
          {basic && (
            <button type="button" className="btn ghost small scan-failed-main" onClick={onBasicScan}>
              Use basic scan
            </button>
          )}
          {/* Without a connection another photo fails the same way, so it steps aside. */}
          {failure.anotherPhoto && !basic && (
            <button type="button" className="btn ghost small scan-failed-main" onClick={onAnotherPhoto}>
              <IconCamera size={16} /> Try another photo
            </button>
          )}
          {retry && (
            <button type="button" className="btn ghost small" onClick={onRetrySame}>
              Try again
            </button>
          )}
        </div>
      )}
    </div>
  )
}
