import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import { createPortal } from 'react-dom'
import { AI_SCAN_CONSENT_COPY as COPY } from '../lib/aiScanConsentCopy'
import { lockAppScroll } from '../lib/lockAppScroll'
import { scrollEdgeOf } from '../lib/scrollEdge'
import { useSheetDismiss } from '../lib/useSheetDismiss'
import { useTabTap } from '../lib/tabTap'
import { CloseButton } from './CloseButton'
import { LegalDocLink } from './LegalDocLink'

export type AiScanAnswer = 'allow' | 'decline'

interface Props {
  kind: 'menu' | 'shelf' | 'label'
  /** Once the sheet has gone. Null: closed without an answer, so nothing is sent or kept. */
  onAnswer: (answer: AiScanAnswer | null) => void
}

/** Asked before the first scan photo goes to Google (#616). */
export function AiScanConsentSheet({ kind, onAnswer }: Props) {
  const answer = useRef<AiScanAnswer | null>(null)
  const titleRef = useRef<HTMLHeadingElement>(null)
  const sheet = useSheetDismiss<HTMLDivElement>({ onClose: () => onAnswer(answer.current) })

  useEffect(() => lockAppScroll(), [])

  // A tab tap closes it without an answer (DESIGN.md, Navigation): there is
  // nothing typed to lose. An answer already tapped is on its way, so it is left to land.
  useTabTap({
    close: () => onAnswer(null),
    slideClose: () => void sheet.close(true),
    busy: () => answer.current !== null,
  })

  // At large text the words scroll above the buttons: a fade says there is more to read.
  const bodyRef = useRef<HTMLDivElement>(null)
  const [moreBelow, setMoreBelow] = useState(false)
  useLayoutEffect(() => {
    const body = bodyRef.current
    if (!body) return
    const measure = () => setMoreBelow(scrollEdgeOf(body).moreBelow)
    measure()
    body.addEventListener('scroll', measure, { passive: true })
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure)
    observer?.observe(body)
    return () => {
      body.removeEventListener('scroll', measure)
      observer?.disconnect()
    }
  }, [])

  // A screen reader starts at the title, not on a button.
  useEffect(() => {
    const before = document.activeElement
    titleRef.current?.focus({ preventScroll: true })
    return () => {
      // Only back to a button: focusing a field would open the keyboard.
      if (before instanceof HTMLButtonElement && before.isConnected) before.focus({ preventScroll: true })
    }
  }, [])

  function choose(next: AiScanAnswer) {
    if (sheet.closing) return
    answer.current = next
    void sheet.close(true)
  }

  // Escape closes this sheet only, not the wine form behind it, which listens on
  // the window too. Caught on the way down, wherever focus is.
  const closeRef = useRef(sheet.close)
  closeRef.current = sheet.close
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.stopPropagation()
      void closeRef.current()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [])

  function onKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (event.key !== 'Tab') return
    // Focus stays in the sheet.
    const stops = [...event.currentTarget.querySelectorAll<HTMLElement>('button, a[href]')]
    const at = stops.indexOf(document.activeElement as HTMLElement)
    const leaving = event.shiftKey ? at <= 0 : at === stops.length - 1
    if (!leaving) return
    event.preventDefault()
    stops[event.shiftKey ? stops.length - 1 : 0]?.focus()
  }

  // On the body: the wine form behind it is a sheet of its own.
  return createPortal(
    <div
      className={`share-sheet-backdrop${sheet.closingClass}`}
      role="presentation"
      onClick={(event) => event.target === event.currentTarget && void sheet.close()}
    >
      <div
        ref={sheet.sheetRef}
        className="share-sheet-panel ai-consent-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="ai-consent-title"
        aria-describedby="ai-consent-body"
        onKeyDown={onKeyDown}
      >
        <span className="sheet-grabber" aria-hidden="true" {...sheet.dragHandleProps} />
        <h2 id="ai-consent-title" className="ai-consent-title" ref={titleRef} tabIndex={-1} {...sheet.dragHandleProps}>
          {COPY.title}
        </h2>
        <div className="share-sheet-body ai-consent-body" ref={bodyRef}>
          <p id="ai-consent-body">{COPY.body}</p>
          <p className="ai-consent-policy">
            <LegalDocLink file="privacy.html">{COPY.privacyLink}</LegalDocLink>
          </p>
        </div>
        <div className={`ai-consent-footer${moreBelow ? ' has-more-above' : ''}`}>
          <button type="button" className="btn primary" onClick={() => choose('allow')}>
            {COPY.allow}
          </button>
          <button type="button" className="btn ghost" aria-describedby="ai-consent-hint" onClick={() => choose('decline')}>
            {COPY.decline}
          </button>
          <p id="ai-consent-hint" className="ai-consent-hint">
            {kind === 'shelf' ? COPY.declineHintShelf : COPY.declineHint}
          </p>
        </div>
        {/* Last, so title, text and answers are read first; shown at the top. */}
        <div className="ai-consent-close">
          <CloseButton onClick={() => void sheet.close()} />
        </div>
      </div>
    </div>,
    document.body,
  )
}

/** One line under basic scan results while AI scan is off. */
export function AiScanOffLine({ className, onTurnOn }: { className: string; onTurnOn: () => void }) {
  return (
    <p className={className}>
      {COPY.offLine}{' '}
      <button type="button" className="link-btn" onClick={onTurnOn}>
        {COPY.offLink}
      </button>
    </p>
  )
}
