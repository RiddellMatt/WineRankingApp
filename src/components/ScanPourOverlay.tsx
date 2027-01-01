import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { lockAppScroll } from '../lib/lockAppScroll'
import { WINE_FACTS } from '../lib/wineFacts'
import { ScanPourGlass } from './ScanPourGlass'

export type ScanPourVariant = 'menu' | 'label'

/** After this long the wait says it is still going: true, and all that is known. */
const LONG_WAIT_MS = 10_000
const WINE_FACT_MS = 8_000
const RING_R = 54
const RING_C = 2 * Math.PI * RING_R

interface Props {
  open: boolean
  variant: ScanPourVariant
  /** What is happening now, and only what the caller knows to be true. A label scan shows wine facts instead. */
  message?: string
  /** Said in place of `message` once the wait is long. */
  longMessage?: string
  /** The photo being read (object URL), shown whole and clear. */
  previewUrl?: string | null
  /** Shows a Cancel button that stops the scan. */
  onCancel?: () => void
}

/** Full-screen loading overlay while AI reads a label or menu photo. Solid: nothing of the page behind shows (#804). */
export function ScanPourOverlay({ open, variant, message: now, longMessage, previewUrl, onCancel }: Props) {
  const [factIndex, setFactIndex] = useState(0)
  const [long, setLong] = useState(false)
  const facts = variant === 'label' && now === undefined
  const message = facts
    ? (WINE_FACTS[factIndex % WINE_FACTS.length] ?? WINE_FACTS[0])
    : ((long && longMessage) || now || 'Reading the menu…')

  useEffect(() => {
    if (!open) return
    return lockAppScroll()
  }, [open])

  useEffect(() => {
    if (!open || !facts) return
    setFactIndex(Math.floor(Math.random() * WINE_FACTS.length))
    const id = window.setInterval(() => setFactIndex((i) => (i + 1) % WINE_FACTS.length), WINE_FACT_MS)
    return () => window.clearInterval(id)
  }, [open, facts])

  useEffect(() => {
    if (!open) return
    const id = window.setTimeout(() => setLong(true), LONG_WAIT_MS)
    return () => {
      window.clearTimeout(id)
      setLong(false)
    }
  }, [open])

  if (!open) return null

  return createPortal(
    <div
      className="scan-pour-overlay"
      // Dark in both themes, so the photo is the brightest thing on it.
      data-theme="classic"
      role="status"
      aria-live="polite"
      aria-busy="true"
      aria-label={message}
    >
      <div className={`scan-pour-overlay-card${previewUrl ? ' has-photo' : ''}`}>
        {previewUrl && (
          <div className="scan-pour-preview" aria-hidden="true">
            <img src={previewUrl} alt="" />
            <div className="scan-pour-sweep-beam" />
          </div>
        )}
        <div className="scan-pour-ring-wrap" aria-hidden="true">
          <svg className="scan-pour-ring" viewBox="0 0 120 120" width={120} height={120}>
            <circle className="scan-pour-ring-track" cx={60} cy={60} r={RING_R} />
            <circle className="scan-pour-ring-progress" cx={60} cy={60} r={RING_R} strokeDasharray={RING_C} />
          </svg>
          <div className="scan-pour-glass-tilt">
            <ScanPourGlass />
          </div>
        </div>
        <p className="scan-pour-message" key={message}>
          {message}
        </p>
        {onCancel && (
          <button type="button" className="btn ghost scan-pour-cancel" onClick={onCancel}>
            Cancel
          </button>
        )}
      </div>
    </div>,
    document.body,
  )
}
